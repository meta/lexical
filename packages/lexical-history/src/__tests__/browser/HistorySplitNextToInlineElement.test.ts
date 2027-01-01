/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  configExtension,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

test('undoing Enter in front of a link keeps the text typed before it', async () => {
  let time = 0;
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  const editor = buildEditorFromExtensions({
    $initialEditorState: () => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('see '),
          $createLinkNode('https://lexical.dev').append(
            $createTextNode('docs'),
          ),
        ),
      );
    },
    dependencies: [
      RichTextExtension,
      LinkExtension,
      configExtension(HistoryExtension, {delay: 300, now: () => time}),
    ],
    name: 'test/history-next-to-link',
  });
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  root.focus();
  editor.update(
    () => {
      const text = $getRoot().getFirstDescendant();
      assert($isTextNode(text));
      text.selectEnd();
    },
    {discrete: true},
  );
  const blocks = () => Array.from(root.children, block => block.textContent);

  time += 1000;
  await userEvent.keyboard('the');
  await expect.poll(blocks).toEqual(['see thedocs']);
  time += 1000;
  await userEvent.keyboard('{Enter}');
  await expect.poll(blocks).toEqual(['see the', 'docs']);
  await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
  await expect.poll(blocks).toEqual(['see thedocs']);
});
