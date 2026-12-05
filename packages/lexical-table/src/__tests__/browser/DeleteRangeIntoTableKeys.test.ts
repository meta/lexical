/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  IS_APPLE,
  type LexicalEditor,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

// Shift+ArrowUp, or a mouse drag, from below a table into it leaves a range
// with only its focus inside the table. Deleting that range by word, or with
// Ctrl+H on macOS, dispatches DELETE_WORD_COMMAND or DELETE_CHARACTER_COMMAND
// instead of KEY_BACKSPACE_COMMAND, and it used to leave an emptied part of
// the table behind.

function mount(): LexicalEditor {
  const contentEditable = document.createElement('div');
  contentEditable.contentEditable = 'true';
  document.body.appendChild(contentEditable);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        const $cell = (text: string) =>
          $createTableRowNode().append(
            $createTableCellNode().append(
              $createParagraphNode().append($createTextNode(text)),
            ),
          );
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append($createTextNode('p')),
            $createTableNode().append($cell('c'), $cell('d')),
            $createParagraphNode().append($createTextNode('ab')),
          );
      },
      dependencies: [RichTextExtension, TableExtension],
      name: 'delete-range-into-table-keys',
      theme: {tableScrollableWrapper: ''},
    }),
  );
  editor.setRootElement(contentEditable);
  onTestFinished(() => {
    editor.setRootElement(null);
    contentEditable.remove();
    editor.dispose();
  });
  contentEditable.focus();
  return editor;
}

const WORD = IS_APPLE ? 'Alt' : 'Control';

describe('deleting a Shift+ArrowUp range that reaches into a table', () => {
  test.for([
    ['Backspace', '{Backspace}'],
    ['word Backspace', `{${WORD}>}{Backspace}{/${WORD}}`],
    ['word Delete', `{${WORD}>}{Delete}{/${WORD}}`],
  ])('%s removes the whole table', async ([, keys]) => {
    const editor = mount();
    editor.update(
      () => {
        const ab = $getRoot().getAllTextNodes().at(-1);
        assert(ab !== undefined, 'expected the text ab');
        ab.select(1, 1);
      },
      {discrete: true},
    );
    await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}');
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      const table = $getRoot().getChildren().find($isTableNode);
      assert(table !== undefined, 'expected a table');
      expect(table.isParentOf(selection.focus.getNode())).toBe(true);
      expect(table.isParentOf(selection.anchor.getNode())).toBe(false);
    });

    await userEvent.keyboard(keys);
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(node => `${node.getType()}:${node.getTextContent()}`),
      ),
    ).toEqual(['paragraph:pb']);
  });
});
