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
  $isRangeSelection,
  $isTextNode,
  isDOMTextNode,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

// Replays the events desktop Safari (macOS, Japanese Romaji) sends at the
// start of a link, recorded on a real system IME: the keydown comes after
// compositionstart, so the composition start has no keydown to go by. These
// are synthetic event replays, not a substitute for a system IME test.
vi.mock('lexical/src/environment', async importOriginal => ({
  ...(await importOriginal<typeof import('lexical/src/environment')>()),
  IS_ANDROID: false,
  IS_ANDROID_CHROME: false,
  IS_APPLE: true,
  IS_APPLE_WEBKIT: true,
  IS_CHROME: false,
  IS_FIREFOX: false,
  IS_IOS: false,
  IS_SAFARI: true,
}));

function $shape(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return JSON.stringify(node.getTextContent());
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
    name: 'safari-link-edge-composition-test',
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
  const keyDown = (key: string) =>
    root.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key,
        keyCode: 229,
      }),
    );
  const composition = (type: string, data = '') =>
    root.dispatchEvent(new CompositionEvent(type, {bubbles: true, data}));
  const dispatchInput = (
    type: 'input' | 'beforeinput',
    inputType: string,
    data: string | null,
  ) => {
    const event = new InputEvent(type, {
      bubbles: true,
      cancelable: type === 'beforeinput',
      data,
      inputType,
      isComposing: inputType === 'insertCompositionText',
    });
    // Chromium normalizes Safari-only input types to the empty string.
    Object.defineProperty(event, 'inputType', {value: inputType});
    root.dispatchEvent(event);
  };
  const setDOMText = (text: string, caret: number) => {
    const domSelection = document.getSelection();
    assert(domSelection);
    const textDOM = domSelection.anchorNode;
    assert(isDOMTextNode(textDOM) && root.contains(textDOM));
    textDOM.data = text;
    domSelection.setBaseAndExtent(textDOM, caret, textDOM, caret);
  };
  // Safari sends the keydown after the composition update.
  const update = async (data: string, domText: string, key: string) => {
    composition('compositionupdate', data);
    dispatchInput('beforeinput', 'insertCompositionText', data);
    setDOMText(domText, data.length);
    dispatchInput('input', 'insertCompositionText', data);
    await flush();
    keyDown(key);
  };
  // Safari commits through insertFromComposition before compositionend.
  const commit = async (data: string, domText: string) => {
    dispatchInput('beforeinput', 'deleteCompositionText', null);
    setDOMText(domText, 0);
    dispatchInput('input', 'deleteCompositionText', null);
    dispatchInput('beforeinput', 'insertFromComposition', data);
    await flush();
    composition('compositionend', data);
    await flush();
  };
  const shape = () =>
    editor.read(() => $getRoot().getChildren().map($shape).join(','));
  const selection = () =>
    editor.read(() => {
      const s = $getSelection();
      assert($isRangeSelection(s));
      const point = (p: typeof s.anchor) =>
        `${JSON.stringify(p.getNode().getTextContent())}@${p.offset}`;
      return `${point(s.anchor)}-${point(s.focus)}`;
    });
  const compositionParent = () =>
    editor.read(() => {
      const current = $getSelection();
      assert($isRangeSelection(current));
      expect(editor._compositionKey).toBe(current.anchor.key);
      return current.anchor.getNode().getParentOrThrow().getType();
    });
  return {
    commit,
    composition,
    compositionParent,
    editor,
    flush,
    selection,
    shape,
    update,
  };
}

describe('Safari composition at the start of a link', () => {
  test('a composition started at the start of a link is outside it', async () => {
    const t = mount(() => {
      const text = $createTextNode('ab');
      $getRoot().append(
        $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append(text),
          $createTextNode('cd'),
        ),
      );
      text.select(0, 0);
    });
    t.composition('compositionstart');
    await t.flush();
    expect(t.compositionParent()).toBe('paragraph');
    expect(t.shape()).toBe('paragraph("",link("ab"),"cd")');
    await t.update('n', 'n\u00a0', 'n');
    await t.update('に', 'に\u00a0', 'i');
    await t.commit('に', '\u00a0');
    expect(t.shape()).toBe('paragraph("に",link("ab"),"cd")');
    expect(t.selection()).toBe('"に"@1-"に"@1');
    expect(t.editor.isComposing()).toBe(false);
  });
});
