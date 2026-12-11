/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the fifth round of an independent
// review: the client id the seed's root NodeState write took is checked as
// the write is admitted on every root shape (pristine, nested, over a
// tombstone), where the update alone does not tell it.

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
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {NODES} from '../../utils/harness';

const ROOT = 'lexical-y';
const TITLE = 's:review_r5_title';
const title = createState('review_r5_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const $init = () => {
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
  $setState($getRoot(), title, 'initial');
};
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
  editor.update($init, {discrete: true});
  return {binding, editor};
}

for (const gc of [false, true]) {
  test.each(['pristine', 'nested', 'tombstoned'] as const)(
    `checks the metadata id at admission for a %s root (gc ${gc})`,
    shape => {
      const base = createYDoc(null, {gc});
      base.clientID = 51;
      if (shape === 'nested') {
        base.get('app').setAttr('root', new Y.Node('nested'));
      } else if (shape === 'tombstoned') {
        base.get(ROOT).setAttr(TITLE, 'removed');
        base.get(ROOT).deleteAttr(TITLE);
      }
      const rootOf = (doc: Y.Doc) =>
        shape === 'nested'
          ? (doc.get('app').getAttr('root') as Y.Node)
          : doc.get(ROOT);
      const baseBytes = Y.encodeStateAsUpdate(base);
      const control = createYDoc(baseBytes, {gc});
      control.clientID = 52;
      pending(control, rootOf(control)).binding.initialize();
      expect(rootOf(control).getAttr(TITLE)).toBe('initial');
      const plannedId = rootOf(control)._map.get(TITLE)!.id.client;

      const remote = createYDoc(null, {gc});
      remote.clientID = plannedId;
      remote.get('app-info').setAttr('value', 'unrelated');
      const update = Y.encodeStateAsUpdate(remote);
      const doc = createYDoc(baseBytes, {gc});
      doc.clientID = 53;
      const a = pending(doc, rootOf(doc));
      const receive = () => {
        doc.off('beforeTransaction', receive);
        Y.applyUpdate(doc, update, 'remote');
        expect(doc.store.clients.has(plannedId)).toBe(true);
      };
      doc.on('beforeTransaction', receive);
      a.binding.initialize();
      expect(a.binding.status).toBe('active');
      expect(doc.get('app-info').getAttr('value')).toBe('unrelated');
      expect(rootOf(doc).getAttr(TITLE)).toBe('initial');
      expect(
        a.editor.getEditorState().read(() => $getState($getRoot(), title)),
      ).toBe('initial');
    },
  );
}
