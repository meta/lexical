/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) delivered before its seed: the root NodeState's
// items alone (as a relay that splits updates by client can deliver them),
// then the seed, with different, equal, missing and since overwritten
// values; seeds on bases that differ only in root NodeState; escaped and
// unusual keys through a reader that knows none of them (D10); and a seed
// on a pristine room that holds root NodeState.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  arraySetValue,
  createEditor,
  createState,
  stringValue,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {readYState, seedYState} from '../../../headless';
import {expectConverged, freshReader, NODES, setup} from '../../utils/harness';

const GCS = [false, true] as const;
const title = createState('root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const lang = createState('root_lang', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const tags = createState('root_tags', {parse: arraySetValue(stringValue())});
const $title = () => $getState($getRoot(), title);
const $lang = () => $getState($getRoot(), lang);
const $tags = () => [...$getState($getRoot(), tags)];
const $root = () => ({lang: $lang(), tags: $tags(), title: $title()});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const tick = () => new Promise(r => setTimeout(r, 0));

function client(id: number, gc: boolean) {
  const doc = createYDoc(null, {gc});
  doc.clientID = id;
  const warnings: string[] = [];
  const editor = createEditor({
    namespace: 'rev',
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: e => {
      warnings.push(String(e && (e as Error).message));
    },
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    schemaVersion: 1,
    selfCheck: true,
  });
  binding.start();
  const read = <T>(fn: () => T): T => editor.getEditorState().read(fn);
  return {binding, doc, editor, read, warnings};
}

/** The structs of `doc` that are root `s:` attributes only, as an update. */
function rootStateOnly(doc: Y.Doc): Uint8Array {
  const known = new Map<number, number>();
  doc.store.clients.forEach((structs, clientID) => {
    const onlyState = structs.every(
      s =>
        s instanceof Y.Item &&
        typeof s.parentSub === 'string' &&
        s.parentSub.startsWith('s:'),
    );
    if (!onlyState) {
      const last = structs[structs.length - 1];
      known.set(clientID, last.id.clock + last.length);
    }
  });
  return Y.diffUpdate(Y.encodeStateAsUpdate(doc), Y.encodeStateVector(known));
}

function freshRead<T>(doc: Y.Doc, fn: () => T): T {
  return readYState(
    Y.encodeStateAsUpdate(doc),
    {nodes: NODES, onWarn: null, schemaVersion: 1},
    fn,
  );
}

type Root = {title?: string; lang?: string; tags?: string[]};
const $setRoot = (root: Root) => {
  if (root.title !== undefined) $setState($getRoot(), title, root.title);
  if (root.lang !== undefined) $setState($getRoot(), lang, root.lang);
  if (root.tags !== undefined) $setState($getRoot(), tags, root.tags);
};

async function seedClient(id: number, gc: boolean, root: Root) {
  const c = client(id, gc);
  c.editor.update(
    () => {
      $getRoot().clear();
      $one();
      $setRoot(root);
    },
    {discrete: true},
  );
  return c;
}

describe('root NodeState items arrive alone before the seed', () => {
  const cases: [string, Root, Root, boolean][] = [
    [
      'different values',
      {lang: 'en', tags: ['x'], title: 'T'},
      {tags: ['y'], title: 'U'},
      false,
    ],
    ['equal values', {title: 'T'}, {title: 'T'}, false],
    ['B has none', {lang: 'en', title: 'T'}, {}, false],
    [
      'equal values, A overwrote its seed value since',
      {title: 'T'},
      {title: 'T'},
      true,
    ],
    ['subset, A overwrote since', {lang: 'en', title: 'T'}, {title: 'T'}, true],
  ];
  for (const gc of GCS) {
    for (const [label, ra, rb, overwrite] of cases) {
      test(`${label}, gc ${gc}`, async () => {
        const a = await seedClient(5, gc, ra);
        a.binding.initialize();
        await tick();
        if (overwrite) {
          a.editor.update(() => $setState($getRoot(), title, 'X'), {
            discrete: true,
          });
          await tick();
        }
        const b = await seedClient(6, gc, rb);
        const early = rootStateOnly(a.doc);
        Y.applyUpdate(b.doc, early, 'net');
        b.binding.initialize();
        await tick();
        // Right after initialize: B's editor is what B's document holds.
        expect(b.read($root)).toEqual(freshRead(b.doc, $root));
        expect(b.read(() => $getRoot().getTextContent())).toBe('one');
        Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), 'net');
        Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc), 'net');
        await tick();
        for (const c of [a, b]) {
          expect(c.read(() => $getRoot().getTextContent())).toBe('one');
          expect(c.read($root)).toEqual(freshRead(c.doc, $root));
          expect(c.warnings.filter(w => w.includes('self-check'))).toEqual([]);
        }
        expect(a.read($root)).toEqual(b.read($root));
        if (overwrite) {
          expect(a.read($title)).toBe('X');
        }
        if (!gc) {
          // With gc on, a value A overwrote is collected in A's document
          // and arrives already deleted in B's, which encode the collected
          // item differently: the same values and the same reads.
          expect(Y.encodeStateAsUpdate(a.doc)).toEqual(
            Y.encodeStateAsUpdate(b.doc),
          );
        }
      });
    }
  }
});

describe('derived id: two seeds on bases that differ only in root s: items', () => {
  for (const gc of GCS) {
    test(`same values, B saw A's root state, C did not, gc ${gc}`, async () => {
      const a = await seedClient(5, gc, {title: 'T'});
      a.binding.initialize();
      await tick();
      a.editor.update(() => $setState($getRoot(), title, 'X'), {
        discrete: true,
      });
      const b = await seedClient(6, gc, {title: 'T'});
      Y.applyUpdate(b.doc, rootStateOnly(a.doc), 'net');
      b.binding.initialize();
      const c = await seedClient(7, gc, {title: 'T'});
      c.binding.initialize();
      await tick();
      const all = [a, b, c];
      for (let round = 0; round < 2; round++) {
        for (const x of all) {
          for (const y of all) {
            if (x !== y) {
              Y.applyUpdate(y.doc, Y.encodeStateAsUpdate(x.doc), 'net');
            }
          }
        }
        await tick();
      }
      const want = a.read($root);
      for (const x of all) {
        expect(x.read($root)).toEqual(want);
        expect(x.read($root)).toEqual(freshRead(x.doc, $root));
        expect(x.read(() => $getRoot().getTextContent())).toBe('one');
      }
      expect(want.title).toBe('X');
    });
  }
});

describe('escaped keys (U+001E)', () => {
  const odd = [
    'a\u001fb',
    '\u001ehead',
    '\u001e"quoted"',
    'lone\ud800',
    'x\u001e',
    '',
    'constructor',
    'toString',
    'hasOwnProperty',
    '__proto__x',
  ];
  const configs = odd.map(k =>
    createState(k, {parse: v => (v === undefined ? null : v)}),
  );
  const setKey = createState('s\u001fset', {
    parse: arraySetValue(stringValue()),
  });
  const $all = () => [
    ...configs.map(c => $getState($getRoot(), c)),
    [...$getState($getRoot(), setKey)].sort(),
  ];
  for (const gc of GCS) {
    test(`round trip, unknown on a reader that edits another key, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => {
        configs.forEach((c, i) => $setState($getRoot(), c, `v${i}`));
        $setState($getRoot(), setKey, ['m1', 'm\u001f2']);
      });
      await t.sync();
      // `constructor` is a key Lexical never takes from JSON (an unsafe
      // key, as for block NodeState): the author keeps it, every reader
      // reads the default (null here), not the Object function.
      const shown = [
        ...odd.map((k, i) => (k === 'constructor' ? null : `v${i}`)),
        ['m1', 'm\u001f2'].sort(),
      ];
      expect(t.a.read($all)).toEqual([
        ...odd.map((_, i) => `v${i}`),
        ['m1', 'm\u001f2'].sort(),
      ]);
      const want = shown;
      expect(t.b.read($all)).toEqual(want);
      const fresh = await freshReader(t.a);
      expect(fresh.read($all)).toEqual(want);
      // A reader that knows none of these keys (D10) edits another key.
      const doc = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc});
      const bare = createEditor({
        namespace: 'bare',
        nodes: NODES,
        onError: e => {
          throw e;
        },
        onWarn: () => {},
      });
      const bb = new YBinding(bare, doc, {
        onStatus: null,
        schemaVersion: 1,
        selfCheck: true,
      });
      bb.start();
      bb.initialize();
      await tick();
      const before = Object.fromEntries(
        Object.entries(doc.get('lexical-y').getAttrs() as object).filter(
          ([k]) => k.startsWith('s:'),
        ),
      );
      bare.update(() => $setState($getRoot(), title, 'bare'), {
        discrete: true,
      });
      bare.update(() => $getRoot().getAllTextNodes()[0].spliceText(0, 0, 'z'), {
        discrete: true,
      });
      await tick();
      const after = Object.fromEntries(
        Object.entries(doc.get('lexical-y').getAttrs() as object).filter(
          ([k]) => k.startsWith('s:') && k !== 's:root_title',
        ),
      );
      expect(after).toEqual(before);
      expect(freshRead(doc, $all)).toEqual(want);
    });

    test(`a raw writer's escaped name next to the plain one, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.b.doc.transact(() => {
        t.b.doc.get('lexical-y').setAttr('s:root_title', 'plain');
        t.b.doc.get('lexical-y').setAttr('s:\u001e"root_title"', 'esc');
        t.b.doc.get('lexical-y').setAttr('s:__proto__', {polluted: 1});
        t.b.doc.get('lexical-y').setAttr('s:\u001e"__proto__"', {polluted: 2});
        t.b.doc.get('lexical-y').setAttr('s:\u001enot json', 'nj');
      });
      await t.sync();
      expect(({} as {polluted?: unknown}).polluted).toBeUndefined();
      const shown = t.a.read($title);
      expect(t.b.read($title)).toBe(shown);
      t.a.update(() => $setState($getRoot(), title, 'new'));
      await t.sync();
      expect(t.b.read($title)).toBe('new');
      expect(freshRead(t.a.doc, $title)).toBe('new');
      await expectConverged(t.peers);
    });
  }
});

describe('headless seed with root state on a pristine room holding s: items', () => {
  test('seedYState output equals initialize output on an empty room', async () => {
    const headless = {nodes: NODES, onWarn: null, schemaVersion: 1};
    const s1 = seedYState(headless, () => {
      $one();
      $setRoot({lang: 'en', title: 'T'});
    });
    const a = await seedClient(5, true, {lang: 'en', title: 'T'});
    a.binding.initialize();
    await tick();
    const d = createYDoc(s1, {gc: true});
    Y.applyUpdate(d, Y.encodeStateAsUpdate(a.doc));
    expect(Y.encodeStateAsUpdate(d)).toEqual(
      Y.encodeStateAsUpdate(createYDoc(s1, {gc: true})),
    );
  });
});
