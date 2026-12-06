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
  $create,
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  DecoratorNode,
} from 'lexical';
import {assert, expect, onTestFinished, test} from 'vitest';

class InlineDecoratorNode extends DecoratorNode<null> {
  $config() {
    return this.config('test_scroll_target_inline_decorator', {
      extends: DecoratorNode,
    });
  }
  createDOM(): HTMLElement {
    const dom = document.createElement('span');
    dom.style.cssText = 'display: inline-block; width: 20px; height: 20px';
    return dom;
  }
  updateDOM(): boolean {
    return false;
  }
  isInline(): boolean {
    return true;
  }
  decorate(): null {
    return null;
  }
}

// The editor is taller than the scroller that holds it, and the scroller sits
// below the top of the window. The line Lexical adds after an inline decorator
// that ends a paragraph is hidden by the page's stylesheet. On WebKit the
// managed line break is an <img> kept inline before that <br>, so the caret is
// measured on the <img> and the page never moved there; Chromium and Firefox
// exercise the fix.
test('a caret right after a decorator whose line break is hidden does not scroll the page', async () => {
  const style = document.createElement('style');
  style.textContent = 'br[data-lexical-managed-linebreak] { display: none; }';
  const spacer = document.createElement('div');
  spacer.style.height = '89px';
  const scroller = document.createElement('div');
  scroller.style.cssText =
    'height: 300px; overflow-y: auto; font: 16px monospace; line-height: 20px';
  const root = document.createElement('div');
  root.contentEditable = 'true';
  scroller.appendChild(root);
  document.head.appendChild(style);
  document.body.append(spacer, scroller);

  let targetKey = '';
  const editor = buildEditorFromExtensions({
    $initialEditorState: () => {
      const $line = (i: number) =>
        $createParagraphNode().append($createTextNode(`line ${i}`));
      const target = $createParagraphNode().append(
        $createTextNode('target'),
        $create(InlineDecoratorNode),
      );
      targetKey = target.getKey();
      $getRoot().append(
        ...Array.from({length: 60}, (_, i) => $line(i)),
        target,
        ...Array.from({length: 60}, (_, i) => $line(i + 60)),
      );
    },
    dependencies: [RichTextExtension],
    name: '[scroll-target-without-box]',
    nodes: [InlineDecoratorNode],
  });
  onTestFinished(() => {
    editor.dispose();
    spacer.remove();
    scroller.remove();
    style.remove();
  });
  editor.setRootElement(root);
  root.focus({preventScroll: true});

  const br = root.querySelector('br[data-lexical-managed-linebreak]');
  expect(br).not.toBe(null);
  expect(br!.getClientRects()).toHaveLength(0);

  const targetDOM = editor.getElementByKey(targetKey)!;
  scroller.scrollTop =
    targetDOM.offsetTop - root.offsetTop - scroller.clientHeight / 2;
  const scrollTop = scroller.scrollTop;
  expect(root.getBoundingClientRect().top).toBeLessThan(0);
  expect(scroller.getBoundingClientRect().top).toBeGreaterThan(0);

  editor.update(
    () => {
      const target = $getNodeByKey(targetKey);
      assert($isElementNode(target));
      target.select(2, 2);
    },
    {discrete: true},
  );
  await new Promise(resolve => requestAnimationFrame(resolve));

  expect(scroller.scrollTop).toBe(scrollTop);
});
