/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {
  $createLinkNode,
  $isLinkNode,
  $toggleLink,
  LinkNode,
} from '@lexical/link';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $nodesOfType,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';
import {commands, userEvent} from 'vitest/browser';

function setup(bold = false) {
  const root = document.createElement('div');
  root.id = 'issue-10129';
  root.contentEditable = 'true';
  root.style.font = '28px monospace';
  document.body.append(root);
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [RichTextExtension],
      name: '[inline-selection]',
      nodes: [LinkNode],
    }),
  );
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append(
            $createTextNode('before').setFormat(bold ? 'bold' : 0),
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
  return {editor, width: box.width, x, y};
}

test.each([0, 1])(
  'a drag starting %ipx inside a link anchors inside it',
  async offset => {
    const {editor, width, x, y} = setup();
    await commands.mouseDrag(
      '#issue-10129',
      [
        [x + offset, y],
        [x + width / 2, y],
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
  },
);

test('dragging back past the start of a link leaves it out of the selection', async () => {
  const {editor, width, x, y} = setup();
  await commands.mouseDrag(
    '#issue-10129',
    [
      [x + 1, y],
      [x + width / 2, y],
      [x - 40, y],
    ],
    {maxStep: 6},
  );
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    expect(selection.isBackward()).toBe(true);
    expect(selection.anchor.getNode().getTextContent()).toBe('before');
    expect(selection.anchor.offset).toBe(6);
    expect(selection.getNodes().some($isLinkNode)).toBe(false);
  });
  editor.update(() => $toggleLink('https://new.example.com'), {discrete: true});
  editor.getEditorState().read(() => {
    const links = $nodesOfType(LinkNode);
    const original = links.find(node => node.getTextContent() === 'linktext');
    expect(original?.getURL()).toBe('https://example.com');
    expect(links.map(node => node.getURL())).toContain(
      'https://new.example.com',
    );
  });
});

test('returning to the start of a link keeps the preceding text format', async () => {
  const {editor, width, x, y} = setup(true);
  await commands.mouseDrag(
    '#issue-10129',
    [
      [x, y],
      [x + width / 2, y],
      [x, y],
    ],
    {maxStep: 6},
  );
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    expect(selection.isCollapsed()).toBe(true);
    expect(selection.anchor.getNode().getTextContent()).toBe('before');
    expect(selection.anchor.offset).toBe(6);
    expect(selection.hasFormat('bold')).toBe(true);
  });
  await userEvent.keyboard('X');
  editor.getEditorState().read(() => {
    const first = $getRoot().getAllTextNodes()[0];
    expect(first.getTextContent()).toBe('beforeX');
    expect(first.hasFormat('bold')).toBe(true);
    expect($nodesOfType(LinkNode)[0].getTextContent()).toBe('linktext');
  });
});
