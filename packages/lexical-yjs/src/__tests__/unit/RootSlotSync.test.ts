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

import {Network} from './utils/listItemBlocksPeers';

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

  test('recovers a paragraph only after the last slot is removed', () => {
    const network = new Network(version);
    onTestFinished(() => network.dispose());
    const writer = network.add('writer');

    writer.update(() => {
      const root = $getRoot();
      root.append($createParagraphNode());
      $setSlot(root, 'banner', $createParagraphNode());
    });
    writer.update(() => {
      $getRoot().getFirstChildOrThrow().remove();
    });
    expect(writer.sharedRoot.length).toBe(0);

    writer.update(() => {
      $removeSlot($getRoot(), 'banner');
    });
    writer.editor.read('latest', () => {
      expect($isParagraphNode($getRoot().getFirstChild())).toBe(true);
    });
    expect(writer.sharedRoot.length).toBe(1);
  });
});
