/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  isDOMTextNode,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

// Firefox for Android: the Android Chrome link edge handling (compose at the
// link end, move the composed text out when it ends) does not apply, so it
// behaves as before. Synthetic event replays of the Android Chrome keyboard
// sequence, not a substitute for a device test.
vi.mock('lexical/src/environment', async importOriginal => ({
  ...(await importOriginal<typeof import('lexical/src/environment')>()),
  IS_ANDROID: true,
  IS_ANDROID_CHROME: false,
  IS_APPLE: false,
  IS_APPLE_WEBKIT: false,
  IS_CHROME: false,
  IS_FIREFOX: true,
  IS_IOS: false,
  IS_SAFARI: false,
}));

const HELLO = ['abh', 'abhe', 'abhel', 'abhell', 'abhello'];

function $shape(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return (
      JSON.stringify(node.getTextContent()) +
      (node.hasFormat('bold') ? '/b' : '')
    );
  }
  assert($isElementNode(node));
  return `${node.getType()}(${node.getChildren().map($shape).join(',')})`;
}

function mount(initialize: () => void) {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  const editor = buildEditorFromExtensions({
    dependencies: [RichTextExtension, LinkExtension],
    name: 'firefox-android-link-edge-composition-test',
  });
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  root.focus();
  editor.update(
    () => {
      $getRoot().clear();
      initialize();
    },
    {discrete: true},
  );
  const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const composition = (type: string, data = '') =>
    root.dispatchEvent(new CompositionEvent(type, {bubbles: true, data}));
  const dispatchInput = (type: 'input' | 'beforeinput', data: string) =>
    root.dispatchEvent(
      new InputEvent(type, {
        bubbles: true,
        cancelable: type === 'beforeinput',
        data,
        inputType: 'insertCompositionText',
        isComposing: true,
      }),
    );
  // The keyboard rewrites the whole composing word: the DOM text of the
  // composition node becomes the composition data, caret at its end.
  const compose = async (
    word: string,
    steps: string[],
    options: {beforeEnd?: () => void; end?: string} = {},
  ) => {
    composition('compositionstart');
    await flush();
    composition('compositionupdate', word);
    for (const data of steps) {
      composition('compositionupdate', data);
      dispatchInput('beforeinput', data);
      const domSelection = document.getSelection();
      assert(domSelection);
      const textDOM = domSelection.anchorNode;
      assert(isDOMTextNode(textDOM) && root.contains(textDOM));
      textDOM.data = data;
      domSelection.setBaseAndExtent(textDOM, data.length, textDOM, data.length);
      dispatchInput('input', data);
      await flush();
    }
    if (options.beforeEnd) {
      options.beforeEnd();
      await flush();
    }
    const end = options.end ?? steps[steps.length - 1];
    composition('compositionend', end);
    // Firefox finishes the composition in the input event that follows.
    root.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        data: end,
        inputType: 'insertCompositionText',
      }),
    );
    await flush();
  };
  const shape = () =>
    editor.read(() => $getRoot().getChildren().map($shape).join(','));
  const selection = () =>
    editor.read(() => {
      const s = $getSelection();
      if (s === null || $isNodeSelection(s)) {
        return s && 'node';
      }
      assert($isRangeSelection(s));
      const point = (p: typeof s.anchor) =>
        `${JSON.stringify(p.getNode().getTextContent())}@${p.offset}`;
      return `${point(s.anchor)}-${point(s.focus)}`;
    });
  return {
    compose,
    composition,
    editor,
    flush,
    root,
    selection,
    shape,
  };
}

function $linkEnd(after?: string) {
  const text = $createTextNode('ab');
  const paragraph = $createParagraphNode().append(
    $createLinkNode('https://lexical.dev').append(text),
  );
  $getRoot().append(
    paragraph,
    $createParagraphNode().append($createTextNode('zzzz')),
  );
  if (after !== undefined) {
    paragraph.append($createTextNode(after));
  }
  text.select(2, 2);
}

describe('Firefox for Android composition after a link', () => {
  test('a recomposed word at the end of a link stays in the link', async () => {
    const t = mount(() => $linkEnd());
    let edge: unknown;
    await t.compose('ab', HELLO, {
      beforeEnd: () => {
        // `?? null`: the same assertion holds on main, which has no such field.
        edge = t.editor._inputState.compositionEdge ?? null;
      },
    });
    expect(edge).toBe(null);
    expect(t.shape()).toBe('paragraph(link("abhello")),paragraph("zzzz")');
    expect(t.selection()).toBe('"abhello"@7-"abhello"@7');
  });

  test('an element caret after the link is not moved into it', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode();
      $getRoot().append(
        paragraph.append(
          $createLinkNode('https://lexical.dev').append($createTextNode('ab')),
        ),
      );
      paragraph.select(1, 1);
    });
    t.composition('compositionstart');
    await t.flush();
    t.editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      const node = selection.anchor.getNode();
      expect(node.getParent()?.getType()).toBe('paragraph');
      expect(node.getTextContent()).not.toBe('ab');
    });
    expect(t.editor._inputState.compositionEdge ?? null).toBe(null);
  });
});
