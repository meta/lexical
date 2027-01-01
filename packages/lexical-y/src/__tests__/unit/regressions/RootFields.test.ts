/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The root's direction, alignment and indent are stored on the root type
// (D155): they reach every client, a reload and a headless read, as its
// NodeState does (D142).

import {createYDoc, YBinding} from '@lexical/y';
import {readYState, seedYState} from '@lexical/y/headless';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  COLLABORATION_TAG,
  createEditor,
  createState,
  type RootNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {ROOT_FIELDS} from '../../../internal/Schema';
import {expectConverged, flush, freshReader, setup} from '../../utils/harness';

const rethrow = (error: Error) => {
  throw error;
};
const GCS = [false, true] as const;
const title = createState('root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $fields = () => {
  const root = $getRoot();
  return [root.getDirection(), root.getFormatType(), root.getIndent()];
};
const NONE = [null, '', 0];
const stored = (doc: Y.Doc) =>
  Object.fromEntries(
    Object.entries(doc.get('lexical-y').getAttrs() as object).filter(
      ([k]) => k.startsWith('p:') || k.startsWith('s:'),
    ),
  );
const FIELDS: readonly [string, (r: RootNode) => unknown, unknown[]][] = [
  ['direction', r => r.setDirection('rtl'), ['rtl', '', 0]],
  ['format', r => r.setFormat('center'), [null, 'center', 0]],
  ['indent', r => r.setIndent(2), [null, '', 2]],
];

for (const gc of GCS) {
  describe(`gc ${gc}`, () => {
    for (const [name, $set, want] of FIELDS) {
      test(`${name}: a collaborator, a late joiner, undo, redo and a reset`, async () => {
        const t = await setup($one, {gc});
        t.a.update(() => $set($getRoot()));
        await t.sync();
        expect(t.b.read($fields)).toEqual(want);
        expect((await freshReader(t.a)).read($fields)).toEqual(want);
        await expectConverged(t.peers);
        t.a.undo();
        await t.sync();
        expect([t.a.read($fields), t.b.read($fields)]).toEqual([NONE, NONE]);
        t.a.binding.redo();
        await t.sync();
        expect([t.a.read($fields), t.b.read($fields)]).toEqual([want, want]);
        t.b.update(() =>
          $getRoot().setDirection(null).setFormat('').setIndent(0),
        );
        await t.sync();
        expect(t.a.read($fields)).toEqual(NONE);
        expect(stored(t.a.doc)).toEqual({});
        await expectConverged(t.peers);
      });
    }

    test('two people: other fields both stay, one field keeps one value, undo of each keeps the other', async () => {
      const t = await setup($one, {gc});
      t.offline();
      t.a.update(() => $getRoot().setDirection('rtl').setIndent(1));
      t.b.update(() => $getRoot().setFormat('center').setIndent(2));
      await t.sync();
      const both = t.a.read($fields);
      expect(both.slice(0, 2)).toEqual(['rtl', 'center']);
      expect([1, 2]).toContain(both[2]);
      expect(t.b.read($fields)).toEqual(both);
      await expectConverged(t.peers);
      t.a.undo();
      await t.sync();
      expect(t.b.read($fields).slice(0, 2)).toEqual([null, 'center']);
      expect(t.a.read($fields)).toEqual(t.b.read($fields));
      await expectConverged(t.peers);
    });

    test('text and a field in one update are one undo step', async () => {
      const t = await setup($one, {gc});
      t.a.update(() => {
        $getRoot().setDirection('rtl');
        $getRoot().getAllTextNodes()[0].setTextContent('two');
      });
      await t.sync();
      t.a.undo();
      await t.sync();
      expect(t.b.read($fields)).toEqual(NONE);
      expect(t.b.read(() => $getRoot().getTextContent())).toBe('one');
      await expectConverged(t.peers);
    });
  });
}

const $rtl = (words: string) => () => {
  $getRoot()
    .setDirection('rtl')
    .setFormat('center')
    .append($createParagraphNode().append($createTextNode(words)));
  $setState($getRoot(), title, 'T');
};

describe('a root that is not pristine', () => {
  const pending = (doc: ReturnType<typeof createYDoc>, root: Y.Node) => {
    const editor = createEditor({onError: rethrow});
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      root,
      schemaVersion: 1,
    });
    binding.start();
    editor.update(
      () => {
        $getRoot().clear();
        $rtl('one')();
      },
      {discrete: true},
    );
    return {binding, editor};
  };
  for (const kind of ['nested', 'emptied']) {
    test(`${kind}: another client's fields before its seed leave the content once`, () => {
      const base = createYDoc(null);
      if (kind === 'nested') {
        base.get('app').setAttr('editor', new Y.Node('editor-root'));
      } else {
        base.get('lexical-y').insert(0, 'old');
        base.get('lexical-y').delete(0, 3);
      }
      const rootOf = (d: Y.Doc): Y.Node =>
        kind === 'nested'
          ? (d.get('app').getAttr('editor') as Y.Node)
          : (d.get('lexical-y') as Y.Node);
      const bytes = Y.encodeStateAsUpdate(base);
      const docA = createYDoc(bytes);
      const a = pending(docA, rootOf(docA));
      a.binding.initialize();
      expect(rootOf(docA).getAttr('p:direction')).toBe('rtl');

      const docB = createYDoc(bytes);
      const b = pending(docB, rootOf(docB));
      const early = createYDoc(bytes);
      rootOf(early).setAttr('p:direction', 'ltr');
      rootOf(early).setAttr('p:direction', 'rtl');
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(early));
      b.binding.initialize();
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
      for (const {binding, editor} of [a, b]) {
        expect(editor.read(() => $getRoot().getTextContent())).toBe('one');
        expect(editor.read($fields)).toEqual(['rtl', 'center', 0]);
        binding.dispose();
      }
    });
  }
});

describe('the initial content', () => {
  const config = {nodes: [], onWarn: null, schemaVersion: 1};
  test('initialize and seedYState store them, and opening writes nothing', async () => {
    const t = await setup($rtl('one'));
    expect(stored(t.a.doc)).toEqual({
      'p:direction': 'rtl',
      'p:format': 'center',
      's:root_title': 'T',
    });
    expect(t.b.read($fields)).toEqual(['rtl', 'center', 0]);
    const seed = seedYState(config, $rtl('one'));
    expect(readYState(seed, config, $fields)).toEqual(['rtl', 'center', 0]);
    const vector = Y.encodeStateVector(t.b.doc);
    await freshReader(t.b);
    expect(Y.encodeStateVector(t.b.doc)).toEqual(vector);
  });

  test('seeds of one content merge whatever their root fields, in any order', () => {
    const plain = seedYState(config, $one);
    const rtl = seedYState(config, () => {
      $one();
      $getRoot().setDirection('rtl');
    });
    // The content's items are the same: only the field's item is added.
    const added = Y.decodeStateVector(Y.encodeStateVectorFromUpdate(rtl));
    const items = Y.decodeStateVector(Y.encodeStateVectorFromUpdate(plain));
    for (const [client, clock] of items) {
      expect(added.get(client)).toBe(clock);
    }
    expect(added.size).toBe(items.size + 1);
    for (const order of [
      [plain, rtl],
      [rtl, plain],
      [rtl, rtl],
    ]) {
      const doc = new Y.Doc();
      order.forEach(u => Y.applyUpdate(doc, u));
      const state = Y.encodeStateAsUpdate(doc);
      expect(readYState(state, config, $fields)).toEqual(['rtl', '', 0]);
      expect(readYState(state, config, () => $getRoot().getTextContent())).toBe(
        'one',
      );
    }
  });

  test('a title changed after two seeds with other directions stays', () => {
    // The title's item does not depend on the direction seeded with it: a
    // copy of its own from each seed would win over the change half the time.
    for (let i = 0; i < 20; i++) {
      const seedWith = (direction: 'ltr' | 'rtl' | null) =>
        createYDoc(
          seedYState(config, () => {
            $rtl(`one ${i}`)();
            $getRoot().setDirection(direction);
          }),
        );
      const a = seedWith('rtl');
      const b = seedWith(i % 2 === 0 ? 'ltr' : null);
      a.get('lexical-y').setAttr('s:root_title', 'changed');
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
      Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
      for (const doc of [a, b]) {
        expect(doc.get('lexical-y').getAttr('s:root_title')).toBe('changed');
      }
    }
  });

  test('fields that arrive before the seed leave the root empty, and are kept', async () => {
    const seed = await setup($rtl('one'));
    const early = createYDoc(null);
    early.get('lexical-y').setAttr('p:direction', 'ltr');
    const editor = createEditor({onError: rethrow});
    const doc = createYDoc(null);
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
    });
    binding.start();
    editor.update(
      () => {
        $getRoot().clear();
        $rtl('one')();
      },
      {discrete: true},
    );
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(early));
    binding.initialize();
    expect(doc.get('lexical-y').getAttr('p:direction')).toBe('ltr');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed.a.doc));
    expect(editor.read(() => $getRoot().getTextContent())).toBe('one');
    binding.dispose();
  });
});

test('every field the root exports is stored', () => {
  // A field Lexical adds to the root fails here, instead of staying on the
  // editor that sets it: decide whether ROOT_FIELDS (D155) takes it.
  const editor = createEditor({onError: rethrow});
  let exported: string[] = [];
  editor.update(
    () => {
      const root = $getRoot();
      root.setDirection('rtl').setFormat('center').setIndent(1);
      root.setTextFormat(1).setTextStyle('color: red').setStyle('color: red');
      $setState(root, title, 'T');
      // As text: a key the root leaves out (textFormat) is undefined.
      exported = Object.keys(JSON.parse(JSON.stringify(root.exportJSON())));
    },
    {discrete: true},
  );
  const structural = ['type', 'version', 'children', '$'];
  expect(exported.filter(key => !structural.includes(key)).sort()).toEqual(
    [...ROOT_FIELDS].sort(),
  );
});

test('a value it cannot show stays as stored while other fields change', async () => {
  const t = await setup($one);
  const root = t.a.doc.get('lexical-y');
  t.a.doc.transact(() => {
    root.setAttr('p:direction', 'up');
    root.setAttr('p:indent', -1);
    root.setAttr('p:later', {x: 1});
  });
  await t.sync();
  expect(t.b.read($fields)).toEqual(NONE);
  t.b.update(() => $getRoot().setFormat('end'));
  await t.sync();
  expect(stored(t.a.doc)).toEqual({
    'p:direction': 'up',
    'p:format': 'end',
    'p:indent': -1,
    'p:later': {x: 1},
  });
});

describe('a client that sets its direction once', () => {
  // `held`: what the document holds; `when`: relative to the content.
  for (const held of [null, 'ltr', 'rtl'] as const) {
    for (const when of ['before', 'after'] as const) {
      test(`${when} the content arrives, document ${held}`, async () => {
        const t = await setup($one);
        t.a.update(() => $getRoot().setDirection(held));
        await t.sync();
        const editor = createEditor({onError: rethrow});
        const doc = createYDoc(null);
        const binding = new YBinding(editor, doc, {
          onStatus: null,
          schemaVersion: 1,
        });
        let writes = 0;
        doc.on('update', (_update, origin) => {
          writes += origin === 'provider' ? 0 : 1;
        });
        const $mine = () => {
          $getRoot().setDirection('rtl');
        };
        binding.start();
        if (when === 'before') {
          editor.update($mine, {discrete: true});
        }
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(t.a.doc), 'provider');
        binding.initialize();
        if (when === 'after') {
          editor.update($mine, {discrete: true});
        }
        await flush();
        // Before: the stored one is shown, and nothing is written. After: a
        // change for everyone, written where it differs.
        expect(editor.read(() => $getRoot().getDirection())).toBe(
          when === 'before' ? held : 'rtl',
        );
        expect(writes).toBe(when === 'after' && held !== 'rtl' ? 1 : 0);
        binding.dispose();
      });
    }
  }
});

describe('a binding that is read only never writes them', () => {
  const reasons: Record<string, (root: Y.Node) => unknown> = {
    'a newer layout': root => root.setAttr('lexical-y:99', true),
    'a newer schemaVersion': root => root.setAttr('lexical-y-schema:2', true),
    'an unknown requirement': root =>
      root.setAttr('lexical-y-require:later', true),
  };
  for (const [reason, close] of Object.entries(reasons)) {
    test(reason, async () => {
      const t = await setup($rtl('one'));
      const doc = createYDoc(Y.encodeStateAsUpdate(t.a.doc));
      close(doc.get('lexical-y') as Y.Node);
      const editor = createEditor({onError: rethrow, onWarn: () => {}});
      const binding = new YBinding(editor, doc, {
        onStatus: null,
        schemaVersion: 1,
      });
      binding.start();
      expect(binding.status).toBe('readonly');
      let writes = 0;
      doc.on('update', () => {
        writes++;
      });
      editor.update(
        () => {
          $getRoot().setDirection('ltr').setFormat('end').setIndent(3);
        },
        {discrete: true},
      );
      // An app that forces a value stops there too.
      const stop = editor.registerUpdateListener(({editorState}) => {
        if (editorState.read($fields)[0] !== 'ltr') {
          editor.update(() => {
            $getRoot().setDirection('ltr');
          });
        }
      });
      editor.update(() => {
        $getRoot().markDirty();
      });
      await flush();
      stop();
      expect(writes).toBe(0);
      expect(editor.read($fields)).toEqual(['rtl', 'center', 0]);
      binding.dispose();
    });
  }
});

test('a read-only binding writes none and shows the stored ones again', async () => {
  const t = await setup($rtl('one'));
  (t.a.binding as unknown as {setStatus(s: string): void}).setStatus(
    'readonly',
  );
  const before = Y.encodeStateVector(t.a.doc);
  t.a.update(() => $getRoot().setDirection('ltr').setIndent(3));
  await t.sync();
  expect(Y.encodeStateVector(t.a.doc)).toEqual(before);
  expect(t.a.read($fields)).toEqual(['rtl', 'center', 0]);
});

test('a value set with COLLABORATION_TAG is not written, as root NodeState', async () => {
  const t = await setup($one);
  t.a.update(() => {
    $getRoot().setDirection('rtl');
    $setState($getRoot(), title, 'mine');
  }, COLLABORATION_TAG);
  await t.sync();
  expect(stored(t.b.doc)).toEqual({});
  t.b.update(() => $getRoot().setIndent(1));
  await t.sync();
  // The stored values are read whole when a collaborator changes one.
  expect(t.a.read($fields)).toEqual([null, '', 1]);
  expect(t.a.read(() => $getState($getRoot(), title))).toBe('');
});
