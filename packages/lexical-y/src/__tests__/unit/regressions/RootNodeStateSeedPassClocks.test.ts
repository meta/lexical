/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the fifth round of an independent
// review: the seed's root NodeState id checked at admission on a nested
// root, and root NodeState that client 1 (the id the seed's first pass
// writes under) wrote before the seed, which must not shift its clocks.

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
import {NODES} from '../../utils/harness';

const title = createState('r5_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $title = () => $getState($getRoot(), title);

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
      $setState($getRoot(), title, 'default title');
    },
    {discrete: true},
  );
  return {binding, editor};
}

describe("the seed's root NodeState id, checked at admission on a nested root", () => {
  for (const gc of [false, true]) {
    test(`an id taken as the seed is admitted is not reused (gc ${gc})`, () => {
      const base = createYDoc(null, {gc});
      base.clientID = 2;
      base.get('app').setAttr('root', new Y.Node('nested'));
      const rootOf = (d: Y.Doc) => d.get('app').getAttr('root') as Y.Node;
      const baseBytes = Y.encodeStateAsUpdate(base);

      // Find the derived rootState clientID for this nested root
      const probeDoc = createYDoc(baseBytes, {gc: false});
      probeDoc.clientID = 49;
      const p = pending(probeDoc, rootOf(probeDoc));
      p.binding.initialize();
      const occupied = (rootOf(probeDoc)._map.get('s:r5_title') as Y.Item).id
        .client;
      p.binding.dispose();

      // Another client occupies that clientID on an unrelated root in beforeTransaction
      const remote = createYDoc(null, {gc});
      remote.clientID = occupied;
      remote.get('app-info').setAttr('value', 'unrelated');
      const occupyUpdate = Y.encodeStateAsUpdate(remote);

      const doc = createYDoc(baseBytes, {gc});
      doc.clientID = 50;
      const a = pending(doc, rootOf(doc));
      const apply = () => {
        doc.off('beforeTransaction', apply);
        Y.applyUpdate(doc, occupyUpdate, 'remote');
      };
      doc.on('beforeTransaction', apply);
      a.binding.initialize();

      expect(a.binding.status).toBe('active');
      expect(doc.get('app-info').getAttr('value')).toBe('unrelated');
      expect(rootOf(doc).getAttr('s:r5_title')).toBe('default title');
      expect(a.editor.getEditorState().read($title)).toBe('default title');
      a.binding.dispose();
    });
  }
});

describe('root NodeState written by client 1 (the seed pass id) before the seed', () => {
  for (const gc of [false, true]) {
    test(`the content stays one copy on a nested root (gc ${gc})`, () => {
      const base = createYDoc(null, {gc});
      base.clientID = 2;
      base.get('app').setAttr('root', new Y.Node('nested'));
      const rootOf = (d: Y.Doc) => d.get('app').getAttr('root') as Y.Node;
      const baseBytes = Y.encodeStateAsUpdate(base);

      const docA = createYDoc(baseBytes, {gc});
      docA.clientID = 1; // Client 1 edits s:title after seeding
      const a = pending(docA, rootOf(docA));
      a.binding.initialize();
      const seedClientID = [...docA.store.clients.keys()].find(id =>
        docA.store.clients
          .get(id)!
          .some(s => s instanceof Y.Item && s.parentSub === 'lexical-y:4'),
      )!;
      a.editor.update(() => $setState($getRoot(), title, 'edited-by-1'), {
        discrete: true,
      });

      // Deliver A's rootState + client 1's s:title edit (WITHOUT seedClientID)
      const known = new Map<number, number>();
      docA.store.clients.forEach((structs, id) => {
        if (id === 2 || id === seedClientID) {
          const last = structs[structs.length - 1];
          known.set(id, last.id.clock + last.length);
        }
      });
      const early = Y.diffUpdate(
        Y.encodeStateAsUpdate(docA),
        Y.encodeStateVector(known),
      );

      const docB = createYDoc(baseBytes, {gc});
      docB.clientID = 6;
      Y.applyUpdate(docB, early, 'net');
      expect(rootOf(docB).getAttr('s:r5_title')).toBe('edited-by-1');
      expect(rootOf(docB).getAttr('lexical-y:4')).toBeUndefined();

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
