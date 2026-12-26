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

// Replays the events Firefox on Linux sends with fcitx5 and ibus (Chinese
// Pinyin) after a link, recorded on a real system IME. fcitx5 keeps the DOM
// caret at the start of the preedit; ibus may send no keydown before
// compositionstart. These are synthetic event replays, not a substitute for a
// system IME test.
vi.mock('lexical/src/environment', async importOriginal => ({
  ...(await importOriginal<typeof import('lexical/src/environment')>()),
  IS_ANDROID: false,
  IS_ANDROID_CHROME: false,
  IS_APPLE: false,
  IS_APPLE_WEBKIT: false,
  IS_CHROME: false,
  IS_FIREFOX: true,
  IS_IOS: false,
  IS_SAFARI: false,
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
    name: 'firefox-link-edge-composition-test',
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
  const keyDown = () =>
    root.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Process',
        keyCode: 229,
      }),
    );
  const composition = (type: string, data = '') =>
    root.dispatchEvent(new CompositionEvent(type, {bubbles: true, data}));
  const input = (data: string, isComposing: boolean) =>
    root.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        data,
        inputType: 'insertCompositionText',
        isComposing,
      }),
    );
  // The DOM text of the composition node once the IME has written the
  // preedit, and the DOM caret in it.
  const setDOMText = (text: string, caret: number) => {
    const domSelection = document.getSelection();
    assert(domSelection);
    const textDOM = domSelection.anchorNode;
    assert(isDOMTextNode(textDOM) && root.contains(textDOM));
    textDOM.data = text;
    domSelection.setBaseAndExtent(textDOM, caret, textDOM, caret);
  };
  const update = async (
    data: string,
    domText: string,
    caret: number,
    keydown = true,
  ) => {
    if (keydown) {
      keyDown();
    }
    composition('compositionupdate', data);
    setDOMText(domText, caret);
    input(data, true);
    await flush();
  };
  // Firefox finishes the composition in the input event after compositionend.
  const commit = async (data: string, domText: string, caret: number) => {
    composition('compositionupdate', data);
    setDOMText(domText, caret);
    composition('compositionend', data);
    input(data, false);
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
    input,
    keyDown,
    selection,
    setDOMText,
    shape,
    update,
  };
}

function $linkThen(after?: string) {
  const text = $createTextNode('ab');
  const paragraph = $createParagraphNode().append(
    $createLinkNode('https://lexical.dev').append(text),
  );
  $getRoot().append(paragraph);
  if (after === undefined) {
    text.select(2, 2);
  } else {
    const next = $createTextNode(after);
    paragraph.append(next);
    next.select(0, 0);
  }
}

describe('Firefox composition after a link', () => {
  test.each([
    ['at the end of a link', undefined],
    ['before the text after a link', 'cd'],
  ])(
    'fcitx5: a preedit with the caret at its start is not inserted again (%s)',
    async (_, after = '') => {
      const t = mount(() => $linkThen(after || undefined));
      t.keyDown();
      t.composition('compositionstart');
      await t.flush();
      expect(t.compositionParent()).toBe('paragraph');
      // fcitx5 keeps the DOM caret at the start of the preedit.
      for (const preedit of ['n', 'ni', 'ni h', 'ni ha', 'ni hao']) {
        await t.update(preedit, preedit + after, 0);
        expect(t.shape()).toBe(`paragraph(link("ab"),"${preedit + after}")`);
      }
      await t.commit('你好', '你好' + after, 2);
      expect(t.shape()).toBe(`paragraph(link("ab"),"你好${after}")`);
      expect(t.selection()).toBe(`"你好${after}"@2-"你好${after}"@2`);
      expect(t.editor.isComposing()).toBe(false);
    },
  );

  test.each([
    ['holds', 'ncd'],
    ['does not hold yet', 'cd'],
  ])(
    'a preedit at the start of the text after a link: the DOM %s it',
    async (_, domText) => {
      const t = mount(() => $linkThen('cd'));
      t.composition('compositionstart');
      await t.flush();
      // Without a keydown nothing is prepared: the composition is in "cd".
      expect(t.compositionParent()).toBe('paragraph');
      expect(t.shape()).toBe('paragraph(link("ab"),"cd")');
      // When the input arrives before the DOM holds the text (as WebKit
      // orders it), the editor inserts it; otherwise it reads the DOM.
      await t.update('n', domText, 0, false);
      expect(t.shape()).toBe('paragraph(link("ab"),"ncd")');
    },
  );

  test('a beforeinput insertText is inserted although the DOM starts with it', async () => {
    const t = mount(() => $linkThen());
    t.keyDown();
    t.composition('compositionstart');
    await t.flush();
    await t.update('n', 'n', 0);
    expect(t.shape()).toBe('paragraph(link("ab"),"n")');
    // beforeinput comes before the browser writes the DOM, so a DOM text
    // that already starts with the data says nothing about it.
    const event = new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      data: 'n',
      inputType: 'insertText',
    });
    t.editor.getRootElement()?.dispatchEvent(event);
    await t.flush();
    expect(event.defaultPrevented).toBe(true);
    expect(t.shape()).toBe('paragraph(link("ab"),"nn")');
  });

  test('ibus: a composition started without keydown at the end of a link is outside it', async () => {
    const t = mount(() => $linkThen());
    t.composition('compositionstart');
    await t.flush();
    expect(t.compositionParent()).toBe('paragraph');
    expect(t.shape()).toBe('paragraph(link("ab")," ")');
    for (const preedit of ['年', '你', '你和', '你哈', '你好']) {
      await t.update(preedit, preedit, preedit.length, false);
    }
    await t.commit('你好', '你好', 2);
    expect(t.shape()).toBe('paragraph(link("ab"),"你好")');
    expect(t.selection()).toBe('"你好"@2-"你好"@2');
  });

  test('an input event without a DOM selection range does not throw', async () => {
    const t = mount(() => $linkThen());
    document.getSelection()?.removeAllRanges();
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.message);
    window.addEventListener('error', onError);
    onTestFinished(() => window.removeEventListener('error', onError));
    // An input event with no beforeinput before it (a dangling insertText).
    t.editor.getRootElement()?.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        data: 'x',
        inputType: 'insertText',
      }),
    );
    await t.flush();
    expect(errors).toEqual([]);
    expect(t.shape()).toBe('paragraph(link("ab"),"x")');
  });
});
