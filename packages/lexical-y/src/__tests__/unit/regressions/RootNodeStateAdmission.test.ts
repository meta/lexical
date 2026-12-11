/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the third round of an independent
// review: an overwrite of root NodeState pending (its origin missing) when
// a nested root is seeded, root NodeState that arrives as the seed's write
// is admitted, a value with its own unparse that a change of another key
// must not inspect, a seed of -0, a raw value under an escaped member name,
// and the read back after an app's edit in a read kept out of undo.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createEditor,
  createState,
  numberValue,
  stringValue,
  TextNode,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {readYState, seedYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const ROOT = 'lexical-y';
const title = createState('review_r3_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $content = () => $getRoot().getTextContent();
const $title = () => $getState($getRoot(), title);
const bind = (doc: ReturnType<typeof createYDoc>, root?: Y.Node) =>
  pending(doc, root);
function pending(doc: ReturnType<typeof createYDoc>, root?: Y.Node) {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root,
    schemaVersion: 1,
  });
  binding.start();
  editor.update(
    () => {
      $one();
      $setState($getRoot(), title, 'initial');
    },
    {discrete: true},
  );
  return {binding, editor};
}

for (const gc of [false, true]) {
  // A limit (D141; y.md, Limits): an overwrite of root NodeState that is
  // still pending (its earlier value not arrived) when a root that is not
  // pristine is seeded stays in the seed's hash, as any pending update does
  // since before D141 (the pending struct carries no parent info, so
  // nothing marks it as root NodeState), and the content shows twice.
  // Recorded with #10087; no fix is planned (telling it apart needs the
  // missing origin). The control below: a pending update of another type
  // keeps the seed's id.
  test.fails(
    `receive an overwrite of metadata, but not its origin, before a nested seed (gc ${gc})`,
    () => {
      const base = createYDoc(null, {gc});
      base.clientID = 65;
      base.get('app').setAttr('editor', new Y.Node('editor-root'));
      const rootOf = (d: Y.Doc) => d.get('app').getAttr('editor') as Y.Node;
      const bytes = Y.encodeStateAsUpdate(base);
      const a = createYDoc(bytes, {gc});
      const b = createYDoc(bytes, {gc});
      a.clientID = 70;
      b.clientID = 71;
      const aa = pending(a, rootOf(a));
      aa.binding.initialize();
      const clocks = Y.encodeStateVector(a);
      aa.editor.update(() => $setState($getRoot(), title, 'other'), {
        discrete: true,
      });
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a, clocks));
      expect(rootOf(b).getAttr('s:review_r3_title')).toBeUndefined();
      expect(b.store.pendingStructs).not.toBeNull();
      const bb = pending(b, rootOf(b));
      bb.binding.initialize();
      const fromA = Y.encodeStateAsUpdate(a);
      const fromB = Y.encodeStateAsUpdate(b);
      Y.applyUpdate(b, fromA);
      Y.applyUpdate(a, fromB);
      expect(aa.editor.getEditorState().read($content)).toBe('one');
      expect(bb.editor.getEditorState().read($content)).toBe('one');
    },
  );

  test(`initialize does not override metadata delivered before its guarded write (gc ${gc})`, () => {
    const remote = createYDoc(null, {gc});
    remote.clientID = 2;
    remote.get(ROOT).setAttr('s:review_r3_title', 'room title');
    const metadata = Y.encodeStateAsUpdate(remote);
    const doc = createYDoc(null, {gc});
    doc.clientID = 3;
    const a = pending(doc);
    const apply = () => {
      doc.off('beforeTransaction', apply);
      Y.applyUpdate(doc, metadata, 'remote');
      expect(doc.get(ROOT).getAttr('s:review_r3_title')).toBe('room title');
    };
    doc.on('beforeTransaction', apply);
    a.binding.initialize();
    expect(a.editor.getEditorState().read($content)).toBe('one');
    expect(a.editor.getEditorState().read($title)).toBe('room title');
  });

  test(`comparing an untouched opaque value does not inspect fields outside its StateConfig (gc ${gc})`, async () => {
    class Opaque {
      constructor(readonly value: string) {
        Object.defineProperty(this, 'lazy', {
          enumerable: true,
          get: () => {
            throw new Error('only unparse knows how to read this opaque value');
          },
        });
      }
    }
    const opaque = createState('review_r3_opaque', {
      isEqual: (a: Opaque | null, b: Opaque | null) => a?.value === b?.value,
      parse: (v: unknown): Opaque | null =>
        typeof v === 'string' ? new Opaque(v) : null,
      unparse: (v: Opaque | null) => v?.value ?? null,
    });
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), opaque, new Opaque('okay')));
    await t.sync();
    expect(t.b.read(() => $getState($getRoot(), opaque)?.value)).toBe('okay');
    t.a.update(() => $setState($getRoot(), title, 'unrelated'));
    await t.sync();
    expect(t.b.read($title)).toBe('unrelated');
  });
}

// A seed of -0: core omits a value its StateConfig compares as the
// default (numberValue tells -0 from 0, so it is kept), and -0 is stored as
// 0, which a fresh reader reads; a seed of 0 stores nothing.
test('a seed of -0 stores 0; a seed of 0 stores nothing (numberValue)', () => {
  const count = createState('review_r3_count', {parse: numberValue()});
  const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
  const seed = (n: number) =>
    seedYState(config, () => {
      $one();
      $setState($getRoot(), count, n);
    });
  const negative = seed(-0);
  expect(
    Object.is(createYDoc(negative).get(ROOT).getAttr('s:review_r3_count'), 0),
  ).toBe(true);
  expect(
    Object.is(
      readYState(negative, config, () => $getState($getRoot(), count)),
      0,
    ),
  ).toBe(true);
  expect(
    createYDoc(seed(0)).get(ROOT).getAttr('s:review_r3_count'),
  ).toBeUndefined();
});

for (const gc of [false, true]) {
  // A raw writer's value that is not `true` under an escaped member name
  // is not a member: an edit of the set keeps it (D10).
  test(`editing an escaped set keeps a raw non-member value under a member name (gc ${gc})`, async () => {
    const set = createState('\u001ereview_r3_set', {
      parse: arraySetValue(stringValue()),
    });
    const t = await setup($one, {gc});
    const raw = 's:\u001e' + JSON.stringify([set.key, 'x']);
    t.b.doc.transact(() => t.b.doc.get(ROOT).setAttr(raw, 42 as never));
    await t.sync();
    t.a.update(() => $setState($getRoot(), set, ['a']));
    await t.sync();
    t.a.update(() => $setState($getRoot(), set, ['b']));
    await t.sync();
    expect(t.a.doc.get(ROOT).getAttr(raw)).toBe(42);
    expect(t.b.read(() => [...$getState($getRoot(), set)])).toEqual(['b']);
  });

  // The read back of a value an app's code set in a remote read's update
  // (D111) is written out of the undo history, as that edit is: an undo
  // undoes the author's own edit, and the stored value stays.
  test(`the read back after an app's edit in a read is not an undo step (gc ${gc})`, async () => {
    const hooks = new WeakMap<object, () => void>();
    class Hook extends TextNode {
      $config() {
        return this.config('review_r3_hook', {extends: TextNode});
      }
      selectionTransform() {
        const fn = hooks.get($getEditor());
        if (fn !== undefined && $hasUpdateTag(COLLABORATION_TAG)) {
          hooks.delete($getEditor());
          fn();
        }
      }
    }
    const widths = createState('review_r3_widths', {
      parse: (v: unknown): number[] =>
        Array.isArray(v) ? v.map(x => (typeof x === 'number' ? x : 0)) : [],
    });
    const t = await setup(
      () =>
        $getRoot().append(
          $createParagraphNode().append(new Hook('one')),
          $createParagraphNode().append($createTextNode('other')),
        ),
      {gc, nodes: [...NODES, Hook]},
    );
    t.a.update(() => {
      $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
      $getRoot().getAllTextNodes()[0].select(1, 1);
    });
    await t.sync();
    hooks.set(t.a.editor, () =>
      // eslint-disable-next-line no-sparse-arrays
      $setState($getRoot(), widths, [1, , 3] as number[]),
    );
    t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '?'));
    await t.sync();
    expect(hooks.has(t.a.editor)).toBe(false);
    expect(t.a.doc.get(ROOT).getAttr('s:review_r3_widths')).toEqual([1, 0, 3]);
    t.a.undo();
    await t.sync();
    expect(
      t.a.read(() => $getRoot().getAllTextNodes()[0].getTextContent()),
    ).toBe('one');
    expect(t.a.doc.get(ROOT).getAttr('s:review_r3_widths')).toEqual([1, 0, 3]);
    expect(t.b.read(() => $getState($getRoot(), widths))).toEqual([1, 0, 3]);
  });
}

for (const gc of [false, true]) {
  // Control for the limit above, and the id a release before D141 gives:
  // pending material that is not root NodeState stays in the seed's hash,
  // so two clients on the same integrated state, one holding a pending
  // update of another shared type, take different ids (as before D141); a
  // root NodeState write integrated past a gap in its client's clocks (no
  // pending struct: @y/y integrates it) does not change the id.
  test(`a pending update of another type stays in the seed's id; root NodeState past a gap does not change it (gc ${gc})`, () => {
    const base = createYDoc(null, {gc});
    base.clientID = 65;
    base.get('app').setAttr('editor', new Y.Node('editor-root'));
    const bytes = Y.encodeStateAsUpdate(base);
    const rootOf = (d: Y.Doc) => d.get('app').getAttr('editor') as Y.Node;
    // An update whose dependency (client 900's first struct) is missing.
    const other = createYDoc(bytes, {gc: false});
    other.clientID = 900;
    other.get('other').setAttr('k', 1 as never);
    const sv = Y.encodeStateVector(other);
    other.get('other').setAttr('k', 2 as never);
    const pendingOther = Y.encodeStateAsUpdate(other, sv);
    // A root NodeState write (a first write of the key) whose client's
    // earlier struct is missing.
    const meta = createYDoc(bytes, {gc: false});
    meta.clientID = 901;
    meta.get('other').setAttr('x', 1 as never);
    const msv = Y.encodeStateVector(meta);
    rootOf(meta).setAttr('s:review_r3_title', 'meta' as never);
    const pendingMeta = Y.encodeStateAsUpdate(meta, msv);
    const seedId = (update: Uint8Array | null, held = false) => {
      const doc = createYDoc(bytes, {gc});
      doc.clientID = 71;
      if (update !== null) {
        Y.applyUpdate(doc, update);
        expect(doc.store.pendingStructs !== null).toBe(held);
      }
      const before = new Set(doc.store.clients.keys());
      const c = bind(doc, rootOf(doc));
      c.binding.initialize();
      const ids = [...doc.store.clients.keys()].filter(
        k => !before.has(k) && k !== 71,
      );
      // The seed's id: the client that holds the paragraph's text.
      return ids.find(id =>
        doc.store.clients
          .get(id)!
          .some(
            st =>
              st instanceof Y.Item &&
              (st.content as {str?: string}).str === 'one',
          ),
      );
    };
    const plain = seedId(null);
    expect(plain).toBeDefined();
    expect(seedId(pendingOther, true)).not.toBe(plain);
    // The ids a release before D141 derives for these two documents
    // (measured on main: the same seed, the same pending update).
    expect(plain).toBe(8750974932036097);
    expect(seedId(pendingOther, true)).toBe(3810739085799667);
    expect(seedId(pendingMeta)).toBe(plain);
  });
}

for (const gc of [false, true]) {
  // A document whose content client 1 wrote (the id the seed's first pass
  // writes under) and that holds no root NodeState: the seed takes the id
  // a release before D141 gives it (measured on main: the same document).
  test(`client 1's content and no root NodeState: the seed's id is main's (gc ${gc})`, () => {
    const base = createYDoc(null, {gc});
    base.clientID = 1;
    base.get('app').setAttr('editor', new Y.Node('editor-root'));
    base.get('app').setAttr('note', 'by client 1' as never);
    const doc = createYDoc(Y.encodeStateAsUpdate(base), {gc});
    doc.clientID = 71;
    const root = doc.get('app').getAttr('editor') as Y.Node;
    const editor = createEditor({
      nodes: NODES,
      onError: e => {
        throw e;
      },
      onWarn: () => {},
    });
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      root,
      schemaVersion: 1,
    });
    binding.start();
    editor.update($one, {discrete: true});
    binding.initialize();
    const id = [...doc.store.clients.keys()].find(k =>
      doc.store.clients
        .get(k)!
        .some(
          st =>
            st instanceof Y.Item &&
            (st.content as {str?: string}).str === 'one',
        ),
    );
    expect(id).toBe(3080039762698971);
  });
}
