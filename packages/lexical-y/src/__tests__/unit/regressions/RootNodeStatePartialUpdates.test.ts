/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D142) cases from the eighth round of an independent
// review: a peer that initializes a nested root from a partial update. A
// state-vector delta of the author's later write carries the delete of an
// earlier root NodeState item, and the seed ids match; the write's own
// update event does not, a limit of the class main has for any deleted
// item (the control pins main's ids).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {NODES} from '../../utils/harness';

const rootOf = (doc: Y.Doc) => doc.get('app').getAttr('root') as Y.Node;
const $text = () => $getRoot().getTextContent();
function initialize(doc: ReturnType<typeof createYDoc>) {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root: rootOf(doc),
    schemaVersion: 1,
  });
  binding.start();
  editor.update(
    () =>
      $getRoot().append($createParagraphNode().append($createTextNode('one'))),
    {discrete: true},
  );
  binding.initialize();
  return {binding, editor};
}

for (const gc of [false, true]) {
  for (const writerId of [1, 901]) {
    for (const delivery of ['event', 'state-vector delta'] as const) {
      // A limit (D142; y.md, Limits): a peer that initializes a root that
      // is empty but not pristine from a partial update lacking an earlier
      // delete (one change's update event) takes another id than its
      // author, as on main for any deleted item (the control below). A
      // state-vector delta carries the delete, and the ids match. Recorded
      // with #10087; no fix is planned (the update holds nothing that tells
      // the missing delete apart, as for main's control).
      (delivery === 'event' ? test.fails : test)(
        `a deleted root attribute cannot duplicate the seed with ${delivery}, client ${writerId}, gc ${gc}`,
        () => {
          const base = createYDoc(null, {gc});
          base.clientID = 51;
          base.get('app').setAttr('root', new Y.Node('nested'));
          const baseBytes = Y.encodeStateAsUpdate(base);
          const writer = createYDoc(baseBytes, {gc});
          writer.clientID = writerId;
          rootOf(writer).setAttr('s:review_r8_title', 'gone');
          rootOf(writer).deleteAttr('s:review_r8_title');
          const before = Y.encodeStateVector(writer);
          let event: Uint8Array | undefined;
          writer.on('update', u => {
            event = u;
          });
          writer.get('app-info').setAttr('after', 2);
          const delta = Y.encodeStateAsUpdate(writer, before);
          expect(event).toBeDefined();
          expect(Y.decodeUpdate(event!).ds.clients.size).toBe(0);
          expect(Y.decodeUpdate(delta).ds.clients.size).toBe(1);
          const docA = createYDoc(Y.encodeStateAsUpdate(writer), {gc});
          docA.clientID = 53;
          const docB = createYDoc(baseBytes, {gc});
          docB.clientID = 54;
          Y.applyUpdate(docB, delivery === 'event' ? event! : delta);
          expect(docB.get('app-info').getAttr('after')).toBe(2);
          expect(rootOf(docA).getAttr('s:review_r8_title')).toBeUndefined();
          expect(rootOf(docB).getAttr('s:review_r8_title')).toBeUndefined();
          expect(docB.store.pendingStructs).toBeNull();
          expect(docB.store.pendingDs === null).toBe(delivery === 'event');
          const a = initialize(docA);
          const b = initialize(docB);
          const bytesA = Y.encodeStateAsUpdate(docA);
          const bytesB = Y.encodeStateAsUpdate(docB);
          Y.applyUpdate(docA, bytesB);
          Y.applyUpdate(docB, bytesA);
          expect(a.editor.getEditorState().read($text)).toBe('one');
          expect(b.editor.getEditorState().read($text)).toBe('one');
        },
      );
    }
  }
}

// Control for the limit above: the same shape with a deleted item of
// another shared type and no root NodeState. The author and a peer that
// got only the later write's update event (or a state-vector delta, which
// lacks the deleted item's struct) take different seed ids, so the content
// shows twice: the ids main derives for these documents (measured on main,
// the same documents), and this branch's.
const mainIds = {
  1: {
    author: 3059140837794201,
    delta: 6579662739149379,
    event: 6487674553050892,
  },
  901: {
    author: 6535679175921391,
    delta: 4028058374321366,
    event: 8028652586065540,
  },
} as const;
function seedIdOf(doc: ReturnType<typeof createYDoc>) {
  const before = new Set(doc.store.clients.keys());
  initialize(doc);
  return [...doc.store.clients.keys()].find(
    k =>
      !before.has(k) &&
      doc.store.clients
        .get(k)!
        .some(
          st =>
            st instanceof Y.Item &&
            (st.content as {str?: string}).str === 'one',
        ),
  );
}
for (const gc of [false, true]) {
  for (const writerId of [1, 901] as const) {
    test(`control: a deleted item of another type gives the peer another seed id, as on main (client ${writerId}, gc ${gc})`, () => {
      const base = createYDoc(null, {gc});
      base.clientID = 51;
      base.get('app').setAttr('root', new Y.Node('nested'));
      const baseBytes = Y.encodeStateAsUpdate(base);
      const writer = createYDoc(baseBytes, {gc});
      writer.clientID = writerId;
      writer.get('app-info').setAttr('gone', 'x');
      writer.get('app-info').deleteAttr('gone');
      const sv = Y.encodeStateVector(writer);
      let event: Uint8Array | undefined;
      writer.on('update', u => {
        event = u;
      });
      writer.get('app-info').setAttr('after', 2);
      const delta = Y.encodeStateAsUpdate(writer, sv);
      const peer = (update: Uint8Array) => {
        const doc = createYDoc(baseBytes, {gc});
        doc.clientID = 54;
        Y.applyUpdate(doc, update);
        return seedIdOf(doc);
      };
      const author = createYDoc(Y.encodeStateAsUpdate(writer), {gc});
      author.clientID = 53;
      const ids = mainIds[writerId];
      expect(seedIdOf(author)).toBe(ids.author);
      expect(peer(event!)).toBe(ids.event);
      expect(peer(delta)).toBe(ids.delta);
      expect(ids.event).not.toBe(ids.author);
    });
  }
}
