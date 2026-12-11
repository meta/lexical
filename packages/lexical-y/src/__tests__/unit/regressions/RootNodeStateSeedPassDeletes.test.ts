/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the seventh round of an independent
// review: a deleted root NodeState item followed by an item of another type
// of its client; a peer holding only the later item holds the delete as
// pending (a full state carries it), and the seed's id must match.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {NODES} from '../../utils/harness';

const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const rootOf = (d: Y.Doc) => d.get('app').getAttr('root') as Y.Node;

function pending(doc: ReturnType<typeof createYDoc>) {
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
    selfCheck: true,
  });
  binding.start();
  editor.update(() => $one(), {discrete: true});
  return {binding, editor};
}

describe('a deleted root NodeState item before an item of another type, then the seed', () => {
  for (const gc of [false, true]) {
    for (const writerId of [1, 901]) {
      test(`the content stays one copy: client ${writerId} (gc ${gc})`, () => {
        const base = createYDoc(null, {gc});
        base.clientID = 51;
        base.get('app').setAttr('root', new Y.Node('nested'));
        const baseBytes = Y.encodeStateAsUpdate(base);

        const writer = createYDoc(baseBytes, {gc: false});
        writer.clientID = writerId;
        const sv0 = Y.encodeStateVector(writer);
        rootOf(writer).setAttr('s:r7_title', 'clock0' as never);
        rootOf(writer).deleteAttr('s:r7_title');
        const uMetaDel = Y.encodeStateAsUpdate(writer, sv0);
        const sv1 = Y.encodeStateVector(writer);
        writer.get('app-info').setAttr('after', 2 as never);
        const uAfter = Y.encodeStateAsUpdate(writer, sv1);

        // Peer A has base + uAfter (no root s: item)
        const docA = createYDoc(baseBytes, {gc});
        docA.clientID = 53;
        Y.applyUpdate(docA, uAfter, 'net');
        const a = pending(docA);
        a.binding.initialize();

        // Peer B has base + uMetaDel + uAfter (deleted s: item interleaved before uAfter)
        const docB = createYDoc(baseBytes, {gc});
        docB.clientID = 54;
        Y.applyUpdate(docB, uMetaDel, 'net');
        Y.applyUpdate(docB, uAfter, 'net');
        const b = pending(docB);
        b.binding.initialize();

        // Merge A and B: content must appear once, not twice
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
  }
});
