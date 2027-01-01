/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * Real typing in one editor no longer makes another editor skip a change to
 * its DOM text (here made by hand, as an autocorrection would) right after,
 * and the typed text is still inserted once in the editor typed in. Only
 * WebKit sends textInput here (before beforeinput); Chromium and Firefox send
 * none once the editor cancels beforeinput, so only WebKit skipped the change
 * before.
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  defineExtension,
  isDOMTextNode,
  type LexicalEditor,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

function setUpEditor(text: string): LexicalEditor {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode(text)));
      },
      dependencies: [RichTextExtension],
      name: '@lexical/test/text-entry-root-element',
    }),
  );
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  return editor;
}

function firstText(editor: LexicalEditor): Text {
  const key = editor.read(() => {
    const node = $getRoot().getFirstDescendant();
    assert($isTextNode(node));
    return node.getKey();
  });
  const text = editor.getElementByKey(key)!.firstChild;
  assert(isDOMTextNode(text));
  return text;
}

test('typing in one editor leaves an autocorrection in another to be read', async () => {
  const a = setUpEditor('teh');
  const b = setUpEditor('');
  b.update(() => $getRoot().selectEnd(), {discrete: true});
  const bRoot = b.getRootElement()!;
  // Change A's text as soon as the typed text reaches B's DOM: within 100 ms
  // of the text entry, whatever the test runner's latency.
  const observer = new MutationObserver(() => {
    observer.disconnect();
    firstText(a).data = 'the';
  });
  observer.observe(bRoot, {
    characterData: true,
    childList: true,
    subtree: true,
  });
  bRoot.focus();
  await userEvent.keyboard('x');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(a.read(() => $getRoot().getTextContent())).toBe('the');
  expect(b.read(() => $getRoot().getTextContent())).toBe('x');
});
