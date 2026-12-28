/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The link is removed from one node of a mark in a link, with more nodes on
// each side of it than a call can take as arguments (131,072 on Node's main
// thread, where the `unit-size` project runs this file). Each side moves to a
// copy of the mark; spreading it into `append(...)` throws `RangeError:
// Maximum call stack size exceeded` there, and the link stays.

import {createHeadlessEditor} from '@lexical/headless';
import {
  $createLinkNode,
  $isLinkNode,
  $toggleLink,
  LinkNode,
} from '@lexical/link';
import {$createMarkNode, $isMarkNode, MarkNode} from '@lexical/mark';
import {
  $createLineBreakNode,
  $createNodeSelection,
  $createParagraphNode,
  $getRoot,
  $isParagraphNode,
  $setSelection,
} from 'lexical';
import {assert, expect, test} from 'vitest';

const SIBLINGS = 140_000;

test(`unlinks a node with ${SIBLINGS} siblings on each side in a mark`, () => {
  const editor = createHeadlessEditor({
    nodes: [LinkNode, MarkNode],
    onError: error => {
      throw error;
    },
  });
  editor.update(
    () => {
      const children = Array.from({length: SIBLINGS * 2 + 1}, () =>
        $createLineBreakNode(),
      );
      const mark = $createMarkNode(['comment']).splice(0, 0, children);
      const link = $createLinkNode('https://lexical.dev/').append(mark);
      $getRoot().append($createParagraphNode().append(link));
      const selection = $createNodeSelection();
      selection.add(children[SIBLINGS].getKey());
      $setSelection(selection);
    },
    {discrete: true},
  );
  editor.update(() => $toggleLink(null), {discrete: true});
  editor.read(() => {
    const paragraph = $getRoot().getFirstChild();
    assert($isParagraphNode(paragraph), 'Expected a ParagraphNode');
    const shape = paragraph.getChildren().map(child => {
      const mark = $isLinkNode(child) ? child.getFirstChild() : child;
      assert($isMarkNode(mark), 'Expected a MarkNode');
      return [$isLinkNode(child), mark.getChildrenSize()];
    });
    expect(shape).toEqual([
      [true, SIBLINGS],
      [false, 1],
      [true, SIBLINGS],
    ]);
  });
});
