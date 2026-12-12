/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $formatText,
  $getEffectiveTextFormat,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setCompositionKey,
  $setSelection,
  $setTextFormat,
  COMPOSITION_END_COMMAND,
  COMPOSITION_START_COMMAND,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
  SET_TEXT_FORMAT_COMMAND,
  TEXT_TYPE_TO_FORMAT,
  UNDO_COMMAND,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test} from 'vitest';
import {server} from 'vitest/browser';

// A text format command (e.g. a toolbar's Bold) while the browser composes
// does not touch the composed text: the change is kept as pending and
// applied to the caret when the composition ends. These tests replay the
// composition events of each engine; they are not a system IME test.

const BOLD = TEXT_TYPE_TO_FORMAT.bold;
const ITALIC = TEXT_TYPE_TO_FORMAT.italic;
const UNDERLINE = TEXT_TYPE_TO_FORMAT.underline;
const STRIKETHROUGH = TEXT_TYPE_TO_FORMAT.strikethrough;
const SUBSCRIPT = TEXT_TYPE_TO_FORMAT.subscript;
const SUPERSCRIPT = TEXT_TYPE_TO_FORMAT.superscript;
const UPPERCASE = TEXT_TYPE_TO_FORMAT.uppercase;
const CAPITALIZE = TEXT_TYPE_TO_FORMAT.capitalize;

const IS_FIREFOX = server.browser === 'firefox';
const IS_WEBKIT = server.browser === 'webkit';

function createEditor($initialEditorState?: () => void): LexicalEditor {
  const editor = buildEditorFromExtensions({
    $initialEditorState:
      $initialEditorState ??
      (() => {
        $getRoot().append($createParagraphNode());
      }),
    dependencies: [RichTextExtension, HistoryExtension],
    name: 'test',
  });
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  return editor;
}

function getRoot(editor: LexicalEditor): HTMLElement {
  const root = editor.getRootElement();
  assert(root !== null);
  return root;
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

async function placeCaret(root: HTMLElement, node: Node, offset: number) {
  await flush();
  root.focus();
  const domSelection = document.getSelection();
  assert(domSelection !== null);
  domSelection.collapse(node, offset);
  await flush();
}

async function focusParagraph(editor: LexicalEditor, index = 0) {
  const root = getRoot(editor);
  await placeCaret(root, root.querySelectorAll('p')[index], 0);
}

async function focusEnd(editor: LexicalEditor) {
  const root = getRoot(editor);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (walker.nextNode()) {
    assert(walker.currentNode instanceof Text);
    last = walker.currentNode;
  }
  assert(last !== null);
  await placeCaret(root, last, last.length);
}

function getActiveText(root: HTMLElement): Text | null {
  const node = document.getSelection()?.focusNode;
  return node instanceof Text && root.contains(node) ? node : null;
}

function dispatchInput(
  root: HTMLElement,
  type: 'beforeinput' | 'input',
  inputType: string,
  data: string | null,
  isComposing: boolean,
) {
  const event = new InputEvent(type, {
    bubbles: true,
    cancelable: type === 'beforeinput',
    data,
    inputType,
  });
  Object.defineProperty(event, 'isComposing', {value: isComposing});
  root.dispatchEvent(event);
}

/** compositionstart and one update per text; the composition stays open. */
async function startComposing(root: HTMLElement, texts: string[]) {
  root.dispatchEvent(
    new KeyboardEvent('keydown', {bubbles: true, key: 'Process', keyCode: 229}),
  );
  root.dispatchEvent(
    new CompositionEvent('compositionstart', {bubbles: true, data: ''}),
  );
  await flush();
  await updateComposition(root, texts);
}

/**
 * Sends the composition updates of `texts`. `composed` is the text the
 * composition already holds before the caret.
 */
async function updateComposition(
  root: HTMLElement,
  texts: string[],
  composed = '',
) {
  const domSelection = document.getSelection();
  assert(domSelection !== null);
  let start =
    Math.min(domSelection.anchorOffset, domSelection.focusOffset) -
    composed.length;
  let previousLength =
    Math.abs(domSelection.focusOffset - domSelection.anchorOffset) +
    composed.length;
  for (const text of texts) {
    root.dispatchEvent(
      new CompositionEvent('compositionupdate', {bubbles: true, data: text}),
    );
    dispatchInput(root, 'beforeinput', 'insertCompositionText', text, true);
    let textDOM = getActiveText(root);
    if (textDOM === null) {
      const block = domSelection.focusNode;
      assert(block instanceof HTMLElement);
      block.querySelector('br')?.remove();
      textDOM = document.createTextNode('');
      block.appendChild(textDOM);
      start = 0;
      previousLength = 0;
    }
    const value = textDOM.data;
    textDOM.data =
      value.slice(0, start) + text + value.slice(start + previousLength);
    domSelection.collapse(textDOM, start + text.length);
    previousLength = text.length;
    dispatchInput(root, 'input', 'insertCompositionText', text, true);
    await flush();
  }
}

/** Removes the composed text from the DOM (deleteCompositionText). */
function deleteComposedDOM(root: HTMLElement, composed: string) {
  const textDOM = getActiveText(root);
  if (textDOM !== null) {
    const index = textDOM.data.lastIndexOf(composed);
    if (index >= 0) {
      textDOM.deleteData(index, composed.length);
      document.getSelection()?.collapse(textDOM, index);
    }
  }
}

/** Ends the composition in the order the current engine sends. */
async function endComposition(root: HTMLElement, data: string) {
  if (IS_FIREFOX) {
    // Firefox finishes the composition in the input after compositionend.
    root.dispatchEvent(
      new CompositionEvent('compositionend', {bubbles: true, data}),
    );
    dispatchInput(root, 'input', 'insertCompositionText', data, false);
    await flush();
  } else if (IS_WEBKIT) {
    // WebKit deletes the composed text and commits it again.
    dispatchInput(root, 'beforeinput', 'deleteCompositionText', null, true);
    deleteComposedDOM(root, data);
    dispatchInput(root, 'input', 'deleteCompositionText', null, true);
    dispatchInput(root, 'beforeinput', 'insertFromComposition', data, true);
    await flush();
    root.dispatchEvent(
      new CompositionEvent('compositionend', {bubbles: true, data}),
    );
    await flush();
  } else {
    root.dispatchEvent(
      new CompositionEvent('compositionend', {bubbles: true, data}),
    );
    await flush();
  }
}

async function dispatchCompositionEnd(editor: LexicalEditor, data: string) {
  editor.dispatchCommand(
    COMPOSITION_END_COMMAND,
    new CompositionEvent('compositionend', {data}),
  );
  await flush();
}

async function formatText(
  editor: LexicalEditor,
  type: 'bold' | 'italic' | 'subscript',
) {
  editor.dispatchCommand(FORMAT_TEXT_COMMAND, type);
  await flush();
}

async function typeText(root: HTMLElement, text: string) {
  dispatchInput(root, 'beforeinput', 'insertText', text, false);
  await flush();
}

function getPending(editor: LexicalEditor) {
  return editor._inputState.pendingCompositionFormat;
}

function getCaretFormat(editor: LexicalEditor): number | null {
  return editor.read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) ? selection.format : null;
  });
}

function getEffectiveFormat(editor: LexicalEditor): number | null {
  return editor.read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection)
      ? $getEffectiveTextFormat(selection)
      : null;
  });
}

function getCaret(editor: LexicalEditor) {
  return editor.read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    return {
      block: selection.anchor
        .getNode()
        .getTopLevelElementOrThrow()
        .getIndexWithinParent(),
      collapsed: selection.isCollapsed(),
      format: selection.format,
    };
  });
}

/** The non-empty text nodes as [text, format] pairs. */
function getTexts(editor: LexicalEditor): [string, number][] {
  return editor.read(() =>
    $getRoot()
      .getAllTextNodes()
      .filter(node => node.getTextContentSize() > 0)
      .map((node): [string, number] => [
        node.getTextContent(),
        node.getFormat(),
      ]),
  );
}

function getUndoDepth(editor: LexicalEditor): number {
  return getExtensionDependencyFromEditor(editor, HistoryExtension).output
    .historyState.value.undoStack.length;
}

/** Runs `$update` in the first update that commits after the composition. */
function registerEndListener(editor: LexicalEditor, $update: () => void) {
  const state = {armed: false, fired: false};
  onTestFinished(
    editor.registerUpdateListener(() => {
      if (state.armed && !state.fired && !editor.isComposing()) {
        state.fired = true;
        editor.update($update);
      }
    }),
  );
  return state;
}

function $paragraphWithText(text: string, format: 'bold' | 'italic') {
  return () => {
    $getRoot().append(
      $createParagraphNode().append($createTextNode(text).toggleFormat(format)),
    );
  };
}

describe('Text format command while the browser composes', () => {
  test('keeps the composed word and formats the text typed after it', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    expect(getCaretFormat(editor)).toBe(0);
    expect(editor.isComposing()).toBe(true);
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(BOLD);
    expect(getPending(editor)).toBe(null);
    expect(getTexts(editor)).toEqual([['に', 0]]);
    await typeText(root, 'a');
    expect(getTexts(editor)).toEqual([
      ['に', 0],
      ['a', BOLD],
    ]);
  });

  test('the composition goes on after the command and keeps the word as typed', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    await updateComposition(root, ['にh', 'にほ'], 'に');
    expect(editor.isComposing()).toBe(true);
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    await endComposition(root, 'にほ');
    expect(getTexts(editor)).toEqual([['にほ', 0]]);
    await typeText(root, 'a');
    expect(getTexts(editor)).toEqual([
      ['にほ', 0],
      ['a', BOLD],
    ]);
  });

  test('$getEffectiveTextFormat includes the pending change', async () => {
    const editor = createEditor($paragraphWithText('ab', 'italic'));
    const root = getRoot(editor);
    await focusEnd(editor);
    await startComposing(root, ['n', 'に']);
    expect(getEffectiveFormat(editor)).toBe(ITALIC);
    await formatText(editor, 'bold');
    expect(getCaretFormat(editor)).toBe(ITALIC);
    expect(getEffectiveFormat(editor)).toBe(ITALIC | BOLD);
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(ITALIC | BOLD);
    expect(getEffectiveFormat(editor)).toBe(ITALIC | BOLD);
  });

  test('COMPOSITION_END_COMMAND applies the pending change', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    await dispatchCompositionEnd(editor, 'に');
    expect(getCaretFormat(editor)).toBe(BOLD);
    expect(editor.isComposing()).toBe(false);
    expect(getPending(editor)).toBe(null);
  });

  test('compositionstart drops a change left by a composition that never ended', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    await startComposing(root, ['k', 'か']);
    expect(getPending(editor)).toBe(null);
    await endComposition(root, 'か');
    expect(getCaretFormat(editor)).toBe(0);
  });

  test('compositionstart drops the pending change when the editor lost the composition key', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    editor.update(() => $setCompositionKey(null), {discrete: true});
    expect(editor.isComposing()).toBe(false);
    await startComposing(root, ['k', 'か']);
    expect(getPending(editor)).toBe(null);
  });

  test('setEditorState drops the pending change', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    const editorState = editor.getEditorState();
    editor.setEditorState(editorState.clone(editorState._selection));
    await flush();
    expect(getPending(editor)).toBe(null);
    editor.update(() => $getRoot().selectEnd(), {discrete: true});
    await formatText(editor, 'italic');
    expect(getCaretFormat(editor)).toBe(ITALIC);
    root.dispatchEvent(
      new CompositionEvent('compositionend', {bubbles: true, data: 'に'}),
    );
    await flush();
    expect(getCaretFormat(editor)).toBe(ITALIC);
  });

  test('pointerdown that does not move the caret keeps the pending change', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    root.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 2,
        pointerType: 'mouse',
      }),
    );
    await flush();
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(BOLD);
  });

  test('a caret command after the composition key is gone joins the pending change', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    editor.update(() => $setCompositionKey(null), {discrete: true});
    await formatText(editor, 'italic');
    expect(getPending(editor)).toEqual({
      mask: BOLD | ITALIC,
      value: BOLD | ITALIC,
    });
    expect(getCaretFormat(editor)).toBe(0);
    expect(getTexts(editor)).toEqual([['に', 0]]);
  });

  // Chromium drops the inputType insertFromComposition, which it never sends.
  test.skipIf(server.browser === 'chromium')(
    'iOS order: the key is released at deleteCompositionText, before insertFromComposition',
    async () => {
      const editor = createEditor();
      const root = getRoot(editor);
      await focusParagraph(editor);
      await startComposing(root, ['n', 'に']);
      await formatText(editor, 'bold');
      dispatchInput(root, 'beforeinput', 'deleteCompositionText', null, true);
      deleteComposedDOM(root, 'に');
      dispatchInput(root, 'input', 'deleteCompositionText', null, true);
      await flush();
      if (editor._compositionKey !== null) {
        // iOS releases the key here (the composed node is emptied).
        editor.update(() => $setCompositionKey(null), {discrete: true});
      }
      await formatText(editor, 'italic');
      expect(getPending(editor)).toEqual({
        mask: BOLD | ITALIC,
        value: BOLD | ITALIC,
      });
      dispatchInput(root, 'beforeinput', 'insertFromComposition', 'に', true);
      await flush();
      expect(getCaretFormat(editor)).toBe(BOLD | ITALIC);
      root.dispatchEvent(
        new CompositionEvent('compositionend', {bubbles: true, data: 'に'}),
      );
      await flush();
      expect(getCaretFormat(editor)).toBe(BOLD | ITALIC);
      expect(getPending(editor)).toBe(null);
      expect(getTexts(editor)).toEqual([['に', 0]]);
    },
  );

  test.skipIf(!IS_FIREFOX)(
    'Firefox: the input that ends the composition applies the pending change',
    async () => {
      const editor = createEditor();
      const root = getRoot(editor);
      await focusParagraph(editor);
      await startComposing(root, ['n', 'に', 'にh', 'にほ']);
      await formatText(editor, 'bold');
      root.dispatchEvent(
        new CompositionEvent('compositionend', {bubbles: true, data: 'にほ'}),
      );
      dispatchInput(root, 'input', 'insertCompositionText', 'にほ', false);
      await flush();
      expect(editor._inputState.compositionPhase).toBe('idle');
      expect(getPending(editor)).toBe(null);
      expect(getCaretFormat(editor)).toBe(BOLD);
      expect(getTexts(editor)).toEqual([['にほ', 0]]);
    },
  );

  test.skipIf(!IS_FIREFOX)(
    'Firefox: the handled insertion that ends the composition applies the pending change',
    async () => {
      const editor = createEditor();
      const root = getRoot(editor);
      await focusParagraph(editor);
      await startComposing(root, ['n', 'に']);
      await formatText(editor, 'bold');
      const textDOM = getActiveText(root);
      assert(textDOM !== null);
      root.dispatchEvent(
        new CompositionEvent('compositionend', {bubbles: true, data: 'に'}),
      );
      // A non-collapsed target range makes $handleInput insert the text.
      const event = new InputEvent('input', {
        bubbles: true,
        data: 'に',
        inputType: 'insertCompositionText',
        targetRanges: [
          new StaticRange({
            endContainer: textDOM,
            endOffset: 1,
            startContainer: textDOM,
            startOffset: 0,
          }),
        ],
      });
      Object.defineProperty(event, 'isComposing', {value: false});
      expect(event.getTargetRanges()).toHaveLength(1);
      root.dispatchEvent(event);
      await flush();
      expect(editor._inputState.compositionPhase).toBe('idle');
      expect(getPending(editor)).toBe(null);
      expect(getCaretFormat(editor)).toBe(BOLD);
    },
  );

  test('the same command twice cancels out', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    await formatText(editor, 'bold');
    expect(getEffectiveFormat(editor)).toBe(0);
    expect(getPending(editor)).toEqual({mask: BOLD, value: 0});
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(0);
  });

  test('bold and italic both apply', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    await formatText(editor, 'italic');
    expect(getPending(editor)).toEqual({
      mask: BOLD | ITALIC,
      value: BOLD | ITALIC,
    });
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(BOLD | ITALIC);
    expect(getTexts(editor)).toEqual([['に', 0]]);
  });

  test('subscript also turns superscript off at the caret it is applied to', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('ab').toggleFormat('superscript'),
        ),
        $createParagraphNode(),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor, 1);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'subscript');
    expect(getPending(editor)).toEqual({
      mask: SUBSCRIPT | SUPERSCRIPT,
      value: SUBSCRIPT,
    });
    // App code moves the caret into the superscript text.
    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().selectEnd().setFormat(SUPERSCRIPT);
      },
      {discrete: true},
    );
    await flush();
    expect(getCaretFormat(editor)).toBe(SUPERSCRIPT);
    await dispatchCompositionEnd(editor, '');
    expect(getCaretFormat(editor)).toBe(SUBSCRIPT);
  });

  test('$setTextFormat records a bit it names even when the bit is already on', async () => {
    const editor = createEditor($paragraphWithText('ab', 'bold'));
    const root = getRoot(editor);
    await focusEnd(editor);
    expect(getCaretFormat(editor)).toBe(BOLD);
    await startComposing(root, ['n', 'に']);
    editor.dispatchCommand(SET_TEXT_FORMAT_COMMAND, {bold: true});
    await flush();
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    await endComposition(root, 'に');
    expect(getCaretFormat(editor)).toBe(BOLD);
    expect(getPending(editor)).toBe(null);
  });

  test('turning subscript off does not turn superscript off', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('ab').toggleFormat('superscript'),
        ),
        $createParagraphNode().append(
          $createTextNode('cd').toggleFormat('subscript'),
        ),
      );
    });
    const root = getRoot(editor);
    await focusEnd(editor);
    expect(getCaretFormat(editor)).toBe(SUBSCRIPT);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'subscript');
    expect(getPending(editor)).toEqual({mask: SUBSCRIPT, value: 0});
    // App code moves the caret into the superscript text.
    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().selectEnd().setFormat(SUPERSCRIPT);
      },
      {discrete: true},
    );
    await flush();
    expect(getEffectiveFormat(editor)).toBe(SUPERSCRIPT);
    await dispatchCompositionEnd(editor, '');
    expect(getCaretFormat(editor)).toBe(SUPERSCRIPT);
  });

  test('$setTextFormat turning subscript off does not turn superscript off', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('ab').toggleFormat('superscript'),
        ),
        $createParagraphNode(),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor, 1);
    await startComposing(root, ['n', 'に']);
    editor.dispatchCommand(SET_TEXT_FORMAT_COMMAND, {subscript: false});
    await flush();
    expect(getPending(editor)).toEqual({mask: SUBSCRIPT, value: 0});
    // App code moves the caret into the superscript text.
    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().selectEnd().setFormat(SUPERSCRIPT);
      },
      {discrete: true},
    );
    await flush();
    expect(getEffectiveFormat(editor)).toBe(SUPERSCRIPT);
    await dispatchCompositionEnd(editor, '');
    expect(getCaretFormat(editor)).toBe(SUPERSCRIPT);
  });

  test.each([
    [
      'subscript on turns superscript off',
      {subscript: true},
      SUPERSCRIPT,
      SUBSCRIPT,
    ],
    [
      'capitalize on turns uppercase off',
      {capitalize: true},
      UPPERCASE,
      CAPITALIZE,
    ],
    ['lowercase off keeps uppercase', {lowercase: false}, UPPERCASE, UPPERCASE],
  ] as const)(
    '$setTextFormat %s at a caret the app moved',
    async (_name, formats, movedFormat, expected) => {
      const editor = createEditor(() => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('ab')),
          $createParagraphNode(),
        );
      });
      const root = getRoot(editor);
      await focusParagraph(editor, 1);
      await startComposing(root, ['n', 'に']);
      editor.dispatchCommand(SET_TEXT_FORMAT_COMMAND, formats);
      await flush();
      // App code moves the caret to text with another format of the group.
      editor.update(
        () => {
          $getRoot().getFirstChildOrThrow().selectEnd().setFormat(movedFormat);
        },
        {discrete: true},
      );
      await flush();
      expect(getEffectiveFormat(editor)).toBe(expected);
      await dispatchCompositionEnd(editor, '');
      expect(getCaretFormat(editor)).toBe(expected);
    },
  );

  test('a pending change carries only the formats the command set', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('ab')),
        $createParagraphNode().append(
          $createTextNode('cd').toggleFormat('italic').toggleFormat('bold'),
        ),
      );
    });
    const root = getRoot(editor);
    await focusEnd(editor);
    expect(getCaretFormat(editor)).toBe(ITALIC | BOLD);
    await startComposing(root, ['n', 'に']);
    editor.dispatchCommand(SET_TEXT_FORMAT_COMMAND, {
      bold: true,
      underline: true,
    });
    await flush();
    // App code moves the caret into the plain text.
    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().selectEnd().setFormat(0);
      },
      {discrete: true},
    );
    await flush();
    expect(getEffectiveFormat(editor)).toBe(BOLD | UNDERLINE);
    await dispatchCompositionEnd(editor, '');
    expect(getCaretFormat(editor)).toBe(BOLD | UNDERLINE);
  });

  test('a caret command after the composition, before the apply, merges only the pending bits', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('ab')),
        $createParagraphNode().append(
          $createTextNode('cd').toggleFormat('italic').toggleFormat('bold'),
        ),
      );
    });
    const root = getRoot(editor);
    await focusEnd(editor);
    expect(getCaretFormat(editor)).toBe(ITALIC | BOLD);
    const listener = registerEndListener(editor, () => {
      // App code moves the caret into the plain text and formats it.
      const selection = $getRoot().getFirstChildOrThrow().selectEnd();
      selection.setFormat(0);
      $setTextFormat(selection, {strikethrough: true});
      selection.insertText('z');
    });
    await startComposing(root, ['n', 'に']);
    editor.dispatchCommand(SET_TEXT_FORMAT_COMMAND, {
      bold: true,
      underline: true,
    });
    await flush();
    listener.armed = true;
    await endComposition(root, 'に');
    await flush();
    expect(listener.fired).toBe(true);
    expect(getPending(editor)).toBe(null);
    const z = editor.read(() =>
      $getRoot()
        .getAllTextNodes()
        .filter(node => node.getTextContent() === 'z')
        .map(node => node.getFormat()),
    );
    expect(z).toEqual([BOLD | UNDERLINE | STRIKETHROUGH]);
  });

  test('a NodeSelection is formatted as usual and keeps the pending change', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode(),
        $createParagraphNode().append($createTextNode('xy')),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    const pending = getPending(editor);
    editor.update(
      () => {
        const selection = $createNodeSelection();
        const xy = $getRoot().getLastDescendant();
        assert($isTextNode(xy));
        selection.add(xy.getKey());
        $setSelection(selection);
        $formatText(selection, 'italic');
      },
      {discrete: true},
    );
    expect(getPending(editor)).toEqual(pending);
    const xy = editor.read(() => $getRoot().getLastDescendant());
    assert($isTextNode(xy));
    expect([xy.__text, xy.__format]).toEqual(['xy', ITALIC]);
  });

  test('a composition that app code starts in the end listener keeps its own pending change', async () => {
    const editor = createEditor(() => {
      $getRoot().append($createParagraphNode());
    });
    const root = getRoot(editor);
    await focusParagraph(editor);
    const listener = registerEndListener(editor, () => {
      editor.dispatchCommand(
        COMPOSITION_START_COMMAND,
        new CompositionEvent('compositionstart'),
      );
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      $formatText(selection, 'italic');
    });
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    listener.armed = true;
    await endComposition(root, 'に');
    await flush();
    expect(listener.fired).toBe(true);
    expect(editor._inputState.compositionPhase).toBe('composing');
    expect(getCaretFormat(editor)).toBe(0);
    expect(getPending(editor)).toEqual({mask: ITALIC, value: ITALIC});
  });

  test('the public read without an active editor is the selection format', async () => {
    const editor = createEditor(() => {
      $getRoot().append($createParagraphNode());
    });
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    // A toolbar may read the state without the `editor` option.
    const format = editor.getEditorState().read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      return $getEffectiveTextFormat(selection);
    });
    expect(format).toBe(0);
  });

  test('a range outside the composing node is formatted as usual and keeps the pending change', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode(),
        $createParagraphNode().append($createTextNode('xy')),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    const xyDOM = root.querySelectorAll('p')[1].firstChild?.firstChild;
    assert(xyDOM instanceof Text);
    document.getSelection()?.setBaseAndExtent(xyDOM, 0, xyDOM, 2);
    await flush();
    // The public read on that range shows the range's own format.
    expect(getEffectiveFormat(editor)).toBe(0);
    await formatText(editor, 'italic');
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    expect(getTexts(editor)).toContainEqual(['xy', ITALIC]);
  });

  for (const backward of [false, true]) {
    test(`a range from the composing node into another block is formatted as usual (backward: ${backward})`, async () => {
      const editor = createEditor(() => {
        $getRoot().append(
          $createParagraphNode(),
          $createParagraphNode().append($createTextNode('xy')),
        );
      });
      const root = getRoot(editor);
      await focusParagraph(editor);
      await startComposing(root, ['n', 'にほ']);
      const composingDOM = getActiveText(root);
      assert(composingDOM !== null);
      const xyDOM = root.querySelectorAll('p')[1].firstChild?.firstChild;
      assert(xyDOM instanceof Text);
      if (backward) {
        document.getSelection()?.setBaseAndExtent(xyDOM, 2, composingDOM, 0);
      } else {
        document.getSelection()?.setBaseAndExtent(composingDOM, 0, xyDOM, 2);
      }
      await flush();
      editor.read(() => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        expect(selection.isCollapsed()).toBe(false);
        expect(
          [selection.anchor.key, selection.focus.key].filter(
            key => key === editor._compositionKey,
          ),
        ).toHaveLength(1);
      });
      await formatText(editor, 'bold');
      expect(getPending(editor)).toBe(null);
      expect(getTexts(editor)).toContainEqual(['xy', BOLD]);
    });
  }

  test('a range inside the composing node becomes a caret format', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'にほ']);
    const textDOM = getActiveText(root);
    assert(textDOM !== null);
    document.getSelection()?.setBaseAndExtent(textDOM, 0, textDOM, 1);
    await flush();
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect(selection.isCollapsed()).toBe(false);
      expect(selection.anchor.key).toBe(editor._compositionKey);
      expect(selection.focus.key).toBe(editor._compositionKey);
    });
    await formatText(editor, 'bold');
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    expect(getTexts(editor)).toEqual([['にほ', 0]]);
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    document.getSelection()?.collapse(getActiveText(root) ?? textDOM, 2);
    await flush();
    await endComposition(root, 'にほ');
    expect(getCaretFormat(editor)).toBe(BOLD);
    expect(getTexts(editor)).toEqual([['にほ', 0]]);
  });

  test('a range at the end of the composition drops the pending change', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'にほ']);
    const textDOM = getActiveText(root);
    assert(textDOM !== null);
    document.getSelection()?.setBaseAndExtent(textDOM, 0, textDOM, 1);
    await flush();
    await formatText(editor, 'bold');
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    await dispatchCompositionEnd(editor, 'にほ');
    expect(getPending(editor)).toBe(null);
    expect(getCaret(editor)).toEqual({block: 0, collapsed: false, format: 0});
  });

  test('moving the caret after the apply reads the format from the text again', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'にほ']);
    await formatText(editor, 'bold');
    await endComposition(root, 'にほ');
    expect(getCaretFormat(editor)).toBe(BOLD);
    const textDOM = getActiveText(root);
    assert(textDOM !== null);
    document.getSelection()?.collapse(textDOM, 1);
    await flush();
    expect(getCaretFormat(editor)).toBe(0);
  });

  test('the apply keeps caret bits outside the pending change', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('ab').toggleFormat('italic'),
        ),
        $createParagraphNode(),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor, 1);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    // App code moves the caret into the italic text.
    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().selectEnd().setFormat(ITALIC);
      },
      {discrete: true},
    );
    await flush();
    await dispatchCompositionEnd(editor, '');
    expect(getCaretFormat(editor)).toBe(ITALIC | BOLD);
  });

  test('a composition ended by Enter gives the format to the caret in the new block', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    editor.update(() => {
      editor.dispatchCommand(
        COMPOSITION_END_COMMAND,
        new CompositionEvent('compositionend', {data: 'に'}),
      );
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      selection.insertParagraph();
    });
    await flush();
    expect(getCaret(editor)).toEqual({block: 1, collapsed: true, format: BOLD});
    expect(getPending(editor)).toBe(null);
    expect(getTexts(editor)).toEqual([['に', 0]]);
  });

  test('the record writes the DOM selection again', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'にほ']);
    const textDOM = getActiveText(root);
    assert(textDOM !== null);
    // The DOM caret moves before the editor reads it. An update run from a
    // click (not a selection event) keeps the model caret at the end, and
    // the record writes it back to the DOM.
    document.getSelection()?.collapse(textDOM, 0);
    const button = document.createElement('button');
    document.body.appendChild(button);
    onTestFinished(() => button.remove());
    button.addEventListener('click', () => {
      editor.update(
        () => {
          editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
        },
        {discrete: true},
      );
    });
    button.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1}));
    expect(getPending(editor)).toEqual({mask: BOLD, value: BOLD});
    expect(document.getSelection()?.anchorOffset).toBe(2);
  });

  test('a listener of the end update turning bold off wins', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    const listener = registerEndListener(editor, () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      $setTextFormat(selection, {bold: false});
    });
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    listener.armed = true;
    await endComposition(root, 'に');
    await flush();
    expect(listener.fired).toBe(true);
    expect(getCaretFormat(editor)).toBe(0);
    expect(getPending(editor)).toBe(null);
  });

  test('a listener of the end update formatting a range keeps the pending change', async () => {
    const editor = createEditor(() => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('xy')),
        $createParagraphNode(),
      );
    });
    const root = getRoot(editor);
    await focusParagraph(editor, 1);
    const listener = registerEndListener(editor, () => {
      const caret = $getSelection();
      assert($isRangeSelection(caret));
      const saved = caret.clone();
      const paragraph = $getRoot().getFirstChildOrThrow();
      assert($isParagraphNode(paragraph));
      const xy = paragraph.getFirstChildOrThrow();
      assert($isTextNode(xy));
      xy.select(0, 2).formatText('italic');
      $setSelection(saved);
    });
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    listener.armed = true;
    await endComposition(root, 'に');
    await flush();
    expect(listener.fired).toBe(true);
    expect((getCaretFormat(editor) ?? 0) & BOLD).toBe(BOLD);
    expect(getTexts(editor)).toContainEqual(['xy', ITALIC]);
  });

  test('a listener of the end update formatting the caret and typing gets both formats', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    const listener = registerEndListener(editor, () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      $setTextFormat(selection, {italic: true});
      selection.insertText('z');
    });
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    listener.armed = true;
    await endComposition(root, 'に');
    await flush();
    expect(listener.fired).toBe(true);
    expect(getTexts(editor)).toEqual([
      ['に', 0],
      ['z', BOLD | ITALIC],
    ]);
    expect(getPending(editor)).toBe(null);
  });

  test('a change left after the composition is applied by the next caret command', async () => {
    const editor = createEditor();
    const root = getRoot(editor);
    await focusParagraph(editor);
    await startComposing(root, ['n', 'に']);
    await formatText(editor, 'bold');
    const pending = getPending(editor);
    await endComposition(root, 'に');
    // An end whose deferred apply never ran (e.g. a listener threw).
    editor.update(
      () => {
        editor._inputState.pendingCompositionFormat = pending;
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.setFormat(0);
      },
      {discrete: true},
    );
    expect(editor.isComposing()).toBe(false);
    expect(getCaretFormat(editor)).toBe(0);
    expect(getEffectiveFormat(editor)).toBe(BOLD);
    await formatText(editor, 'italic');
    expect(getCaretFormat(editor)).toBe(BOLD | ITALIC);
    expect(getEffectiveFormat(editor)).toBe(BOLD | ITALIC);
    expect(getPending(editor)).toBe(null);
  });

  test('history matches pressing Bold right after the composition', async () => {
    const run = async (boldWhileComposing: boolean) => {
      const editor = createEditor();
      const root = getRoot(editor);
      await focusParagraph(editor);
      await startComposing(root, ['n', 'に']);
      if (boldWhileComposing) {
        await formatText(editor, 'bold');
      }
      await endComposition(root, 'に');
      if (!boldWhileComposing) {
        await formatText(editor, 'bold');
      }
      const depthAfterEnd = getUndoDepth(editor);
      const caret = getCaretFormat(editor);
      await typeText(root, 'a');
      const depthAfterType = getUndoDepth(editor);
      const typed = getTexts(editor);
      editor.dispatchCommand(UNDO_COMMAND, undefined);
      await flush();
      return {
        afterUndo: getTexts(editor),
        caret,
        depthAfterEnd,
        depthAfterType,
        typed,
      };
    };
    const afterComposition = await run(false);
    expect(afterComposition.caret).toBe(BOLD);
    expect(await run(true)).toEqual(afterComposition);
  });
});
