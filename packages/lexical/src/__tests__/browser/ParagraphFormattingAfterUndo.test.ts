/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  HISTORY_PUSH_TAG,
  UNDO_COMMAND,
} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

test.each([false, true])(
  'retyping an emptied paragraph after undo keeps its formatting (reload: %s)',
  async reload => {
    const editor = buildEditorFromExtensions({
      $initialEditorState: null,
      dependencies: [RichTextExtension, HistoryExtension],
      name: 'paragraph-formatting-after-undo',
    });
    const root = document.createElement('div');
    root.contentEditable = 'true';
    document.body.appendChild(root);
    onTestFinished(() => {
      editor.dispose();
      root.remove();
    });
    editor.setRootElement(root);
    editor.update(
      () => {
        const text = $createTextNode('bold')
          .setFormat('bold')
          .setStyle('color: red');
        // Keep another paragraph so deleting the first one's text doesn't
        // clear the entire document.
        $getRoot().append(
          $createParagraphNode().append(text),
          $createParagraphNode().append($createTextNode('other')),
        );
      },
      {discrete: true},
    );
    const $firstText = () => $getRoot().getAllTextNodes()[0];
    editor.update(() => $firstText().setTextContent('bold!'), {
      discrete: true,
      tag: HISTORY_PUSH_TAG,
    });
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(editor.read(() => $firstText().getTextContent())).toBe('bold');
    if (reload) {
      editor.setEditorState(
        editor.parseEditorState(editor.getEditorState().toJSON()),
      );
    }

    root.focus();
    editor.update(() => $firstText().select(0, 4), {
      discrete: true,
    });
    await userEvent.keyboard('{Backspace}x');
    await expect
      .poll(() => editor.read('latest', () => $firstText().getTextContent()))
      .toBe('x');
    editor.read('latest', () => {
      const text = $firstText();
      expect([text.hasFormat('bold'), text.getStyle()]).toEqual([
        true,
        'color: red',
      ]);
    });
  },
);
