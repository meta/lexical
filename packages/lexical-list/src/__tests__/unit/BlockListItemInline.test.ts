/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  CheckListExtension,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  COPY_COMMAND,
  FORMAT_TEXT_COMMAND,
  IS_BOLD,
  KEY_DELETE_COMMAND,
  KEY_ENTER_COMMAND,
  type LexicalEditor,
  PASTE_COMMAND,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';

function build() {
  const editor = buildEditorFromExtensions({
    dependencies: [
      RichTextExtension,
      CheckListExtension,
      ListItemBlocksExtension,
    ],
    name: 'list-item-inline-editing',
    onError: error => {
      throw error;
    },
  });
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  return editor;
}

function $items() {
  return (
    $getRoot().getFirstChildOrThrow() as ListNode
  ).getChildren() as ListItemNode[];
}

function paste(editor: LexicalEditor, clipboardData: DataTransfer) {
  editor.dispatchCommand(
    PASTE_COMMAND,
    new ClipboardEvent('paste', {cancelable: true, clipboardData}),
  );
}

test('bold across two items formats only the range and mirrors the first run of each line', () => {
  const editor = build();
  editor.update(
    () => {
      const a = $createTextNode('abcd').setStyle('color: red;');
      const b = $createTextNode('zz');
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode()
              .append(a)
              .setFormat('right')
              .setDirection('rtl'),
            $createListItemNode().append(b),
          ),
        );
      a.select(2, 2).focus.set(b.getKey(), 1, 'text');
    },
    {discrete: true},
  );
  editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
  editor.read(() => {
    expect(
      $getRoot()
        .getAllTextNodes()
        .map(t => [t.getTextContent(), t.getFormat()]),
    ).toEqual([
      ['ab', 0],
      ['cd', IS_BOLD],
      ['z', IS_BOLD],
      ['z', 0],
    ]);
    const [first, second] = $items();
    expect([first.getFormatType(), first.getDirection()]).toEqual([
      'right',
      'rtl',
    ]);
    expect([first.getTextFormat(), second.getTextFormat()]).toEqual([
      0,
      IS_BOLD,
    ]);
    expect($getSelection()?.getTextContent()).toBe('cd\nz');
    expect(first.getTextStyle()).toBe('color: red;');
    for (const item of [first, second]) {
      const head = $getListItemHead(item)!;
      expect(head.getTextFormat()).toBe(item.getTextFormat());
      expect(head.getTextStyle()).toBe(item.getTextStyle());
    }
  });
  editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, '!');
  expect(editor.read(() => $getRoot().getTextContent())).toBe('ab!z');
});

test.each([1, 2])(
  'Delete after pressing Enter %i time(s) preserves the next checked item',
  count => {
    const editor = build();
    editor.update(
      () => {
        const first = $createListItemNode(true).append($createTextNode('abcd'));
        $getRoot()
          .clear()
          .append(
            $createListNode('check').append(
              first,
              $createListItemNode(true).append($createTextNode('zz')),
            ),
          );
        first.selectEnd();
      },
      {discrete: true},
    );
    const key = editor.read(() => $items()[1].getKey());
    editor.dispatchCommand(KEY_ENTER_COMMAND, null);
    expect(editor.read(() => $items().map(i => i.getChecked()))).toEqual([
      true,
      false,
      true,
    ]);
    if (count === 2) {
      // Enter again leaves a paragraph between the two lists.
      editor.dispatchCommand(KEY_ENTER_COMMAND, null);
      expect(editor.read(() => $getRoot().getChildrenSize())).toBe(3);
    }
    editor.dispatchCommand(
      KEY_DELETE_COMMAND,
      new KeyboardEvent('keydown', {cancelable: true, key: 'Delete'}),
    );
    editor.read(() => {
      expect($items().map(i => i.getChecked())).toEqual([true, true]);
      expect($items()[1].getKey()).toBe(key);
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect(selection.anchor.getNode().getTextContent()).toBe('zz');
      expect(selection.anchor.offset).toBe(0);
    });
  },
);

test('a pasted list replaces an empty bullet and typing continues in the last pasted item', () => {
  const editor = build();
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode(),
            $createListItemNode().append($createTextNode('zz')),
          ),
        );
      $items()[0].selectStart();
    },
    {discrete: true},
  );
  const data = new DataTransfer();
  data.setData('text/html', '<ul><li>X</li><li>Y</li></ul>');
  paste(editor, data);
  editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, '!');
  expect(editor.read(() => $items().map(i => i.getTextContent()))).toEqual([
    'X',
    'Y!',
    'zz',
  ]);
});

test.each([0, 2, 4])(
  'pasting a checked item at offset %i in a bullet preserves its list kind',
  offset => {
    const editor = build();
    editor.update(
      () => {
        const text = $createTextNode('abcd');
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(text),
            ),
          );
        text.select(offset, offset);
      },
      {discrete: true},
    );
    const data = new DataTransfer();
    data.setData(
      'text/html',
      '<ul __lexicallisttype="check"><li role="checkbox" aria-checked="true"><em>X</em></li></ul>',
    );
    paste(editor, data);
    editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, '!');
    editor.read(() => {
      const list = $getRoot().getLastChildOrThrow() as ListNode;
      expect(list.getListType()).toBe('check');
      expect((list.getFirstChildOrThrow() as ListItemNode).getChecked()).toBe(
        true,
      );
      expect(list.getTextContent()).toBe('X!' + 'abcd'.slice(offset));
      expect(list.getAllTextNodes()[0].getTextContent()).toBe('X!');
      expect(list.getAllTextNodes()[0].hasFormat('italic')).toBe(true);
    });
  },
);

test('copying one complete checked item keeps its list in HTML and Lexical, unlike a fragment', async () => {
  const editor = build();
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('check').append(
            $createListItemNode(true).append($createTextNode('abcd')),
            $createListItemNode(false),
          ),
        );
    },
    {discrete: true},
  );
  async function copy(start: number) {
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(start, 4);
      },
      {discrete: true},
    );
    const clipboardData = new DataTransfer();
    editor.dispatchCommand(
      COPY_COMMAND,
      new ClipboardEvent('copy', {cancelable: true, clipboardData}),
    );
    await Promise.resolve();
    return clipboardData;
  }
  const partial = await copy(2);
  expect(partial.getData('text/html')).not.toContain('<li');
  expect(partial.getData('text/plain')).toBe('cd');
  const whole = await copy(0);
  expect(whole.getData('text/html')).toContain('aria-checked="true"');
  expect(
    JSON.parse(whole.getData('application/x-lexical-editor')).nodes,
  ).toMatchObject([
    {
      children: [{checked: true, type: 'listitem'}],
      listType: 'check',
      type: 'list',
    },
  ]);
  editor.update(
    () => {
      $items()[1].selectStart();
    },
    {discrete: true},
  );
  paste(editor, whole);
  expect(
    editor.read(() => $items().map(i => [i.getTextContent(), i.getChecked()])),
  ).toEqual([
    ['abcd', true],
    ['abcd', true],
  ]);
  // At the start of a nonempty item the paste joins its text, but does
  // not replace its position in the list with the copied item's value.
  editor.update(
    () => {
      $items()[1].selectStart();
    },
    {discrete: true},
  );
  paste(editor, whole);
  expect(
    editor.read(() => $items().map(i => [i.getTextContent(), i.getValue()])),
  ).toEqual([
    ['abcd', 1],
    ['abcdabcd', 2],
  ]);
});
