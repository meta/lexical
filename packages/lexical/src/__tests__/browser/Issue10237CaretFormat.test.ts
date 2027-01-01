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
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  FORMAT_TEXT_COMMAND,
} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

const nextSelectionChange = () =>
  new Promise<void>(resolve => {
    document.addEventListener('selectionchange', () => setTimeout(resolve, 0), {
      once: true,
    });
  });

test.each([
  {anchor: 0, direction: 'forward', focus: 14},
  {anchor: 14, direction: 'backward', focus: 0},
])(
  'a caret returning after a $direction range was formatted takes the new format',
  async ({anchor, focus}) => {
    const root = document.createElement('div');
    root.contentEditable = 'true';
    root.style.cssText = 'width:380px;font-size:16px';
    document.body.appendChild(root);
    const editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: () => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append($createTextNode('Formatted text')),
            );
        },
        dependencies: [RichTextExtension],
        name: '[issue-10237]',
      }),
    );
    editor.setRootElement(root);
    onTestFinished(() => {
      editor.dispose();
      root.remove();
    });

    const textDOM = () => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      return walker.nextNode() as Text;
    };
    const select = async (start: number, end: number) => {
      const changed = nextSelectionChange();
      window.getSelection()!.setBaseAndExtent(textDOM(), start, textDOM(), end);
      await changed;
    };

    root.focus();
    // The editor records the format of a caret it places itself, and reuses it
    // for a selectionchange at the same point in the next 200 ms.
    editor.update(
      () => {
        $getRoot().selectEnd();
      },
      {discrete: true},
    );
    // Keep that record current however slowly the test runs, so that only the
    // range selection can expire it.
    editor._inputState.collapsedSelectionFormat.timeStamp =
      performance.now() + 60_000;
    await select(anchor, focus);
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic');
    await Promise.resolve();
    await select(14, 14);
    await userEvent.keyboard('!');

    await expect.poll(() => root.textContent).toBe('Formatted text!');
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(node => [
            node.getTextContent(),
            node.hasFormat('bold'),
            node.hasFormat('italic'),
          ]),
      ),
    ).toEqual([['Formatted text!', true, true]]);
  },
);
