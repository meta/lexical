/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createLinkNode, LinkNode} from '@lexical/link';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  createEditor,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';
import {commands} from 'vitest/browser';

test('a drag starting at the left edge of a link anchors inside it', async () => {
  const root = document.createElement('div');
  root.id = 'issue-10129';
  root.contentEditable = 'true';
  root.style.font = '28px monospace';
  document.body.append(root);
  const editor = createEditor({nodes: [LinkNode]});
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.setRootElement(null);
    root.remove();
  });
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('before'),
          $createLinkNode('https://example.com').append(
            $createTextNode('linktext'),
          ),
          $createTextNode('after'),
        ),
      );
    },
    {discrete: true},
  );
  const link = root.querySelector('a');
  assert(link);
  const box = link.getBoundingClientRect();
  const {left, top} = root.getBoundingClientRect();
  const x = box.left - left;
  const y = box.top - top + box.height / 2;
  await commands.mouseDrag(
    '#issue-10129',
    [
      [x + 1, y],
      [x + box.width / 2, y],
    ],
    {maxStep: 6},
  );
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    expect(selection.getTextContent()).toBe('link');
    expect(selection.anchor.getNode().getTextContent()).toBe('linktext');
    expect(selection.anchor.offset).toBe(0);
  });
});
