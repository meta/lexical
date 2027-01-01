/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSlot,
  $isParagraphNode,
  $removeSlot,
  $setSlot,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';
import {applyUpdate, encodeStateAsUpdate} from 'yjs';

import {Network, type Peer} from './utils/listItemBlocksPeers';

function expectEditableBody(peer: Peer) {
  peer.editor.read('latest', () => {
    const root = $getRoot();
    expect($getSlot(root, 'footnotes')?.getTextContent()).toBe('Note');
    expect(root.getChildrenSize()).toBe(1);
    const child = root.getFirstChildOrThrow();
    expect($isParagraphNode(child)).toBe(true);
    expect(child.getTextContent()).toBe('');
  });
  expect(peer.sharedRoot.length).toBe(1);
}

describe.each([1, 2] as const)('root slots with @lexical/yjs v%s', version => {
  test('receiving a root slot does not write a paragraph back to the document', () => {
    const network = new Network(version);
    onTestFinished(() => network.dispose());
    const writer = network.add('writer');
    const reader = network.add('reader');

    writer.update(() => {
      $setSlot(
        $getRoot(),
        'banner',
        $createParagraphNode().append($createTextNode('Banner')),
      );
    });
    network.deliver(writer, reader);

    reader.editor.read('latest', () => {
      const root = $getRoot();
      expect($getSlot(root, 'banner')?.getTextContent()).toBe('Banner');
      expect(root.getChildrenSize()).toBe(0);
    });
    expect(reader.localYjsUpdates).toBe(0);
    expect(writer.sharedRoot.length).toBe(0);
    expect(reader.sharedRoot.length).toBe(0);

    writer.update(() => {
      $removeSlot($getRoot(), 'banner');
    });
    network.deliver(writer, reader);
    reader.editor.read('latest', () => {
      const root = $getRoot();
      expect($getSlot(root, 'banner')).toBeNull();
      expect(root.getChildrenSize()).toBe(1);
      expect($isParagraphNode(root.getFirstChild())).toBe(true);
    });
    expect(reader.localYjsUpdates).toBe(0);
  });

  test('restores the body when the last paragraph is deleted locally', () => {
    const network = new Network(version);
    onTestFinished(() => network.dispose());
    const writer = network.add('writer');
    const reader = network.add('reader');

    writer.update(() => {
      const root = $getRoot();
      root.append($createParagraphNode().append($createTextNode('Body')));
      $setSlot(
        root,
        'footnotes',
        $createParagraphNode().append($createTextNode('Note')),
      );
    });
    network.sync();
    writer.update(() => {
      $getRoot().getFirstChildOrThrow().remove();
    });
    expectEditableBody(writer);
    network.sync();
    expectEditableBody(writer);
    expectEditableBody(reader);
  });

  test('restores the body when concurrent deletions remove both paragraphs', () => {
    const network = new Network(version);
    onTestFinished(() => network.dispose());
    const a = network.add('a');
    const b = network.add('b');
    a.update(() => {
      const root = $getRoot();
      root.append(
        $createParagraphNode().append($createTextNode('First')),
        $createParagraphNode().append($createTextNode('Second')),
      );
      $setSlot(
        root,
        'footnotes',
        $createParagraphNode().append($createTextNode('Note')),
      );
    });
    network.sync();

    // Each peer still has a paragraph until it receives the other's deletion.
    a.update(() => {
      $getRoot().getFirstChildOrThrow().remove();
    });
    b.update(() => {
      $getRoot().getLastChildOrThrow().remove();
    });
    // A new reader can receive both edits before v1 commits the first.
    const reader = network.add('reader');
    reader.online = false;
    applyUpdate(reader.doc, encodeStateAsUpdate(a.doc), 'remote');
    applyUpdate(reader.doc, encodeStateAsUpdate(b.doc), 'remote');
    reader.flush();
    expectEditableBody(reader);

    // Flush the first repair before returning the merged update to its peer.
    network.deliver(a, b);
    network.deliver(b, a);
    network.sync();

    expectEditableBody(a);
    expectEditableBody(b);
  });
});
