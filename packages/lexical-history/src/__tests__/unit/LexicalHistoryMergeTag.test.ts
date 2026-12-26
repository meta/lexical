/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  configExtension,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  UNDO_COMMAND,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

function createEditor() {
  const editor = buildEditorFromExtensions({
    dependencies: [
      // Keep every update within the merge window without relying on wall time.
      configExtension(HistoryExtension, {
        delay: 1000,
        disabled: false,
        now: () => 0,
      }),
    ],
    name: 'test',
  });
  editor.update(
    () => {
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode('a'));
      $getRoot().append(paragraph);
      paragraph.selectEnd();
    },
    {discrete: true},
  );
  return editor;
}

function type(editor: LexicalEditor, text: string) {
  editor.update(
    () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      selection.insertText(text);
    },
    {discrete: true},
  );
}

function readText(editor: LexicalEditor) {
  return editor.read(() =>
    $getRoot()
      .getAllTextNodes()
      .map(node => node.getTextContent())
      .join(''),
  );
}

function getHistoryState(editor: LexicalEditor) {
  return getExtensionDependencyFromEditor(
    editor,
    HistoryExtension,
  ).output.historyState.peek();
}

describe('HISTORY_MERGE_TAG between keystrokes', () => {
  test('does not split the typing it lands in into separate entries', () => {
    using editor = createEditor();
    type(editor, 'b');
    const depth = getHistoryState(editor).undoStack.length;

    // A decoration applied asynchronously between two keystrokes, like a
    // syntax highlighter recolouring the text that was just typed.
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].setStyle('color: red');
      },
      {discrete: true, tag: HISTORY_MERGE_TAG},
    );
    type(editor, 'c');

    expect(readText(editor)).toBe('abc');
    expect(getHistoryState(editor).undoStack).toHaveLength(depth);
    editor.update(() => editor.dispatchCommand(UNDO_COMMAND, undefined), {
      discrete: true,
    });
    expect(readText(editor)).toBe('a');
  });
});
