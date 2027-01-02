/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $computeTableMapSkipCellCheck,
  $createTableNodeWithDimensions,
  $createTableSelectionFrom,
  $isTableNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  configExtension,
  defineExtension,
  PASTE_COMMAND,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';

test.each([
  ['text/plain', 'pasted'],
  ['text/html', '<p><strong>pasted</strong></p>'],
])(
  'document-level %s paste respects read-only table selections',
  (type, data) => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(TableExtension, {hasHorizontalScroll: false}),
        ],
        name: 'read-only-table-paste',
        onError: error => {
          throw error;
        },
      }),
    );
    const root = document.createElement('div');
    root.tabIndex = -1;
    document.body.append(root);
    onTestFinished(() => root.remove());
    editor.setRootElement(root);
    editor.update(
      () => {
        const table = $createTableNodeWithDimensions(1, 2, false);
        $getRoot().clear().append(table);
        const [map] = $computeTableMapSkipCellCheck(table, null, null);
        for (const [i, {cell}] of map[0].entries()) {
          cell
            .clear()
            .append(
              $createParagraphNode().append($createTextNode(`original ${i}`)),
            );
        }
        $setSelection(
          $createTableSelectionFrom(table, map[0][0].cell, map[0][1].cell),
        );
      },
      {discrete: true},
    );

    let pasteCommands = 0;
    editor.registerCommand(
      PASTE_COMMAND,
      () => {
        pasteCommands++;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    const paste = () => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(type, data);
      const event = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      // With the native selection cleared, browsers send paste to the body.
      document.body.dispatchEvent(event);
      editor.read(() => {});
      return event;
    };

    editor.setEditable(false);
    root.focus();
    expect(document.activeElement).toBe(root);
    const before = editor.getEditorState().toJSON();
    const readOnlyPaste = paste();
    expect(editor.getEditorState().toJSON()).toEqual(before);
    expect(readOnlyPaste.defaultPrevented).toBe(false);
    expect(pasteCommands).toBe(0);

    // The same listener must resume handling paste when editing is enabled.
    editor.setEditable(true);
    root.focus();
    expect(paste().defaultPrevented).toBe(true);
    expect(pasteCommands).toBe(1);
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ),
    ).toEqual(['pasted', 'original 1']);

    editor.setEditable(false);
    editor.update(
      () => {
        const table = $getRoot().getFirstChildOrThrow();
        assert($isTableNode(table));
        const [map] = $computeTableMapSkipCellCheck(table, null, null);
        $setSelection(
          $createTableSelectionFrom(table, map[0][0].cell, map[0][1].cell),
        );
      },
      {discrete: true},
    );
    root.focus();
    const after = editor.getEditorState().toJSON();
    expect(paste().defaultPrevented).toBe(false);
    expect(pasteCommands).toBe(1);
    expect(editor.getEditorState().toJSON()).toEqual(after);
  },
);
