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
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isNodeSelection,
  DecoratorNode,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

class InlineWidget extends DecoratorNode<null> {
  $config() {
    return this.config('inline_widget', {extends: DecoratorNode});
  }

  createDOM(): HTMLElement {
    return document.createElement('span');
  }

  updateDOM(): false {
    return false;
  }

  decorate(): null {
    return null;
  }
}

test('ArrowLeft selects the adjacent inline widget in vertical RTL text', async () => {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  root.style.writingMode = 'vertical-rl';
  document.body.append(root);
  const editor = buildEditorFromExtensions({
    dependencies: [RichTextExtension],
    name: 'vertical-rtl',
    nodes: [InlineWidget],
  });
  onTestFinished(() => {
    editor.setRootElement(null);
    root.remove();
    editor.dispose();
  });
  editor.setRootElement(root);
  root.focus();
  editor.update(
    () => {
      const first = $createTextNode('سلام');
      const paragraph = $createParagraphNode().setDirection('rtl');
      $getRoot()
        .clear()
        .append(
          paragraph.append(first, new InlineWidget(), $createTextNode('دنیا')),
        );
      first.selectEnd();
    },
    {discrete: true},
  );

  await userEvent.keyboard('{ArrowLeft}');
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    assert($isNodeSelection(selection));
    expect(selection.getNodes()).toHaveLength(1);
    expect(selection.getNodes()[0]).toBeInstanceOf(InlineWidget);
  });
});
