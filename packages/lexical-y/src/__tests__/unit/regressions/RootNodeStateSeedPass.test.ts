/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the fourth round of an independent
// review: a nested root whose parent the seed's first pass client id wrote,
// root NodeState deleted or a tombstone arriving as the seed is admitted,
// and an object-valued key cleared to its default (no self-check warning).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  createEditor,
  createState,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {NODES, setup} from '../../utils/harness';

const title = createState('r4b_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));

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
    selfCheck: true,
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

describe('a nested root whose parent the seed pass client id wrote', () => {
  for (const gc of [false, true]) {
    test(`root NodeState before the seed leaves the content once (gc ${gc})`, () => {
      const base = createYDoc(null, {gc});
      base.clientID = 1;
      base.get('app').setAttr('editor', new Y.Node('editor-root'));
      const rootOf = (d: Y.Doc) => d.get('app').getAttr('editor') as Y.Node;
      const baseBytes = Y.encodeStateAsUpdate(base);

      const docA = createYDoc(baseBytes, {gc});
      docA.clientID = 70;
      const a = pending(docA, rootOf(docA));
      a.binding.initialize();

      const rootOwner = (rootOf(docA)._map.get('s:r4b_title') as Y.Item).id
        .client;
      const known = new Map<number, number>();
      docA.store.clients.forEach((structs, id) => {
        if (id !== rootOwner) {
          const last = structs[structs.length - 1];
          known.set(id, last.id.clock + last.length);
        }
      });
      const earlyMeta = Y.diffUpdate(
        Y.encodeStateAsUpdate(docA),
        Y.encodeStateVector(known),
      );

      const docB = createYDoc(baseBytes, {gc});
      docB.clientID = 71;
      Y.applyUpdate(docB, earlyMeta, 'net');
      const b = pending(docB, rootOf(docB));
      b.binding.initialize();

      const fromA = Y.encodeStateAsUpdate(docA);
      const fromB = Y.encodeStateAsUpdate(docB);
      Y.applyUpdate(docB, fromA, 'net');
      Y.applyUpdate(docA, fromB, 'net');

      expect(a.editor.read(() => $getRoot().getTextContent())).toBe('one');
      expect(b.editor.read(() => $getRoot().getTextContent())).toBe('one');
      a.binding.dispose();
      b.binding.dispose();
    });
  }
});

describe('root NodeState changed as the seed is admitted', () => {
  test('a delete of a live s: attribute as the transaction begins is seen, and the seeded title written', () => {
    const doc = createYDoc(null, {gc: false});
    doc.clientID = 2;
    doc.transact(() => doc.get('lexical-y').setAttr('s:r4b_title', 'old'));
    doc.clientID = 3;
    const a = pending(doc);
    const onBefore = () => {
      doc.off('beforeTransaction', onBefore);
      doc.get('lexical-y').deleteAttr('s:r4b_title');
    };
    doc.on('beforeTransaction', onBefore);
    a.binding.initialize();
    expect(a.editor.read(() => $getState($getRoot(), title))).toBe('initial');
    a.binding.dispose();
  });

  test('a tombstone of a higher client id arriving on a non-pristine root: the seeded title follows it', () => {
    const doc = createYDoc(null, {gc: false});
    doc.clientID = 2;
    doc.get('app').setAttr('editor', new Y.Node('editor-root'));
    const root = doc.get('app').getAttr('editor') as Y.Node;
    doc.clientID = 3;
    const a = pending(doc, root);
    const onBefore = () => {
      doc.off('beforeTransaction', onBefore);
      const remote = createYDoc(Y.encodeStateAsUpdate(doc), {gc: false});
      remote.clientID = 9000000000000000;
      const rroot = remote.get('app').getAttr('editor') as Y.Node;
      remote.transact(() => rroot.setAttr('s:r4b_title', 'old'));
      remote.transact(() => rroot.deleteAttr('s:r4b_title'));
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote), 'remote');
    };
    doc.on('beforeTransaction', onBefore);
    a.binding.initialize();
    expect(a.editor.read(() => $getState($getRoot(), title))).toBe('initial');
    a.binding.dispose();
  });
});

describe('clearing an object-valued root key to its default', () => {
  for (const gc of [false, true]) {
    test(`setting a key (default {}) to a fresh {} raises no self-check warning (gc ${gc})`, async () => {
      const statusSets = createState('r4b_statusSets', {
        parse: (v: unknown) =>
          v && typeof v === 'object' ? (v as Record<string, string>) : {},
      });
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), statusSets, {a: 'open'});
        },
        {gc},
      );
      t.a.warnings.length = 0;
      t.a.update(() => $setState($getRoot(), statusSets, {}));
      await t.sync();
      expect(t.a.warnings).toEqual([]);
    });
  }
});
