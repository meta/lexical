/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {createEmptyHistoryState, registerHistory} from '@lexical/history';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

// setEditorState throws on an empty (root-only, selection-less) EditorState,
// so history must never record one as an undo or redo entry.
function createHistoryEditor() {
  const editor = createEditor({
    onError: error => {
      throw error;
    },
  });
  editor.setRootElement(document.createElement('div'));
  const historyState = createEmptyHistoryState();
  onTestFinished(registerHistory(editor, historyState, 0));
  return {editor, historyState};
}

function $replaceText(text: string) {
  $getRoot()
    .clear()
    .append($createParagraphNode().append($createTextNode(text)));
}

function readText(editor: LexicalEditor) {
  return editor.read(() => $getRoot().getTextContent());
}

describe('empty EditorState history entries', () => {
  test('an empty current state is not recorded as an undo entry', () => {
    const {editor, historyState} = createHistoryEditor();
    editor.update(() => $getRoot().markDirty(), {
      discrete: true,
      tag: HISTORY_MERGE_TAG,
    });
    expect(editor.getEditorState().isEmpty()).toBe(true);

    editor.update(() => $replaceText('Hello'), {discrete: true});
    editor.dispatchCommand(UNDO_COMMAND, undefined);

    expect(readText(editor)).toBe('Hello');
    expect(historyState.undoStack).toHaveLength(0);
  });

  test('an empty current state is not recorded as a redo entry', () => {
    const {editor, historyState} = createHistoryEditor();
    editor.update(() => $replaceText('Hi'), {discrete: true});
    editor.update(() => $replaceText('Hello'), {discrete: true});
    editor.update(() => $getRoot().clear(), {
      discrete: true,
      tag: HISTORY_MERGE_TAG,
    });
    expect(editor.getEditorState().isEmpty()).toBe(true);

    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(readText(editor)).toBe('Hi');

    editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(readText(editor)).toBe('Hi');
    expect(historyState.redoStack).toHaveLength(0);
  });
});
