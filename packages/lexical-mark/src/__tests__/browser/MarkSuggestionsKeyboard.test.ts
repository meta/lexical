/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Suggesting mode with real keyboard input: word deletion goes through the
// browser's own Selection.modify (stubbed in the unit tests), the caret at
// the edge of a <del> or an <ins> is the browser's, and so is the DOM of
// text that the editor lets the browser insert.

import {$createCodeNode} from '@lexical/code';
import {CodePrismExtension} from '@lexical/code-prism';
import {buildEditorFromExtensions} from '@lexical/extension';
import {HashtagExtension} from '@lexical/hashtag';
import {
  $getNodeMarkIDs,
  SuggestedDeletionExtension,
  SuggestedInsertionExtension,
  SUGGESTION_REFUSED_COMMAND,
  SuggestionExtension,
  SuggestionMarkupExtension,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type AnyLexicalExtensionArgument,
  BEFORE_INPUT_COMMAND,
  COMMAND_PRIORITY_LOW,
  COMPOSITION_END_COMMAND,
  configExtension,
  defineExtension,
  type ElementNode,
  IS_APPLE,
  IS_CHROME,
  IS_FIREFOX,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';
import {commands, userEvent} from 'vitest/browser';

/** `+id` for a pending insertion, `-id` for a pending deletion */
function $describeNode(node: LexicalNode): string {
  if ($isElementNode(node)) {
    return `${node.getType()}(${node
      .getChildren()
      .map($describeNode)
      .join(' ')})`;
  }
  const tags = [
    ...$getNodeMarkIDs(SuggestedInsertionExtension, node).map(id => '+' + id),
    ...$getNodeMarkIDs(SuggestedDeletionExtension, node).map(id => '-' + id),
  ];
  return (
    JSON.stringify(node.getTextContent()) +
    (tags.length > 0 ? `[${tags.join(',')}]` : '')
  );
}

function tree(editor: LexicalEditor): string {
  return editor.read(() =>
    $getRoot().getChildren().map($describeNode).join(' / '),
  );
}

/**
 * An editor in Suggesting mode with `text` in a paragraph (or in the block
 * `$block` makes), the caret at `offset`.
 */
async function setup(
  text: string,
  offset: number,
  extensions: AnyLexicalExtensionArgument[] = [],
  $block: () => ElementNode = $createParagraphNode,
) {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  root.style.whiteSpace = 'pre-wrap';
  document.body.append(root);
  let count = 0;
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(SuggestionExtension, {
          author: 'ana',
          createSuggestionID: () => `s${++count}`,
          suggesting: true,
        }),
        SuggestionMarkupExtension,
        ...extensions,
      ],
      name: 'MarkSuggestionsKeyboard',
    }),
  );
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
    window.getSelection()?.removeAllRanges();
  });
  editor.update(
    () => {
      const node = $createTextNode(text);
      $getRoot().clear().append($block().append(node));
      node.select(offset, offset);
    },
    {discrete: true},
  );
  window.focus();
  root.focus();
  await expect.poll(() => caret(root)).toBe(offset);
  return {editor, root};
}

/** The browser's caret as a character offset of the editor's text */
function caret(root: HTMLElement): number {
  const selection = window.getSelection()!;
  expect(selection.isCollapsed).toBe(true);
  let offset = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (text === selection.anchorNode) {
      return offset + selection.anchorOffset;
    }
    offset += (text as Text).length;
  }
  throw new Error('caret not in a text of the editor');
}

const wordModifier = IS_APPLE ? 'Alt' : 'Control';
// Deleting a word forward on Windows also takes the whitespace after it in
// Chromium, as the platform's word deletion does
const deletesSpaceAfterWord =
  IS_CHROME && /Win/.test(navigator.userAgent) && !IS_FIREFOX;

describe('Suggesting mode with the keyboard', () => {
  test('deleting a word backward marks it and leaves the caret before it', async () => {
    const {editor, root} = await setup('Revenue grew 4%', 12);
    await userEvent.keyboard(`{${wordModifier}>}{Backspace}{/${wordModifier}}`);
    expect(tree(editor)).toBe('paragraph("Revenue " "grew"[-s1] " 4%")');
    expect(caret(root)).toBe(8);
  });

  test('deleting a word forward marks it and leaves the caret after it', async () => {
    const {editor, root} = await setup('Revenue grew 4%', 8);
    await userEvent.keyboard(`{${wordModifier}>}{Delete}{/${wordModifier}}`);
    if (deletesSpaceAfterWord) {
      expect(tree(editor)).toBe('paragraph("Revenue " "grew "[-s1] "4%")');
      expect(caret(root)).toBe(13);
    } else {
      expect(tree(editor)).toBe('paragraph("Revenue " "grew"[-s1] " 4%")');
      expect(caret(root)).toBe(12);
    }
  });

  test('typing at the start of a <del> goes after it, in an <ins> of the same suggestion', async () => {
    const {editor, root} = await setup('Revenue grew 4%', 12);
    await userEvent.keyboard(`{${wordModifier}>}{Backspace}{/${wordModifier}}`);
    expect(caret(root)).toBe(8);
    await userEvent.keyboard('rose');
    expect(tree(editor)).toBe(
      'paragraph("Revenue " "grew"[-s1] "rose"[+s1] " 4%")',
    );
    expect(root.querySelector('del')!.textContent).toBe('grew');
    expect(root.querySelector('ins')!.textContent).toBe('rose');
    // At the end of the <ins>: the text joins it
    await userEvent.keyboard('n');
    expect(tree(editor)).toBe(
      'paragraph("Revenue " "grew"[-s1] "rosen"[+s1] " 4%")',
    );
    expect(root.querySelector('ins')!.textContent).toBe('rosen');
  });

  test('a tab input as text, with no key event, is refused and leaves the text as it was', async () => {
    // Chromium and WebKit insert it as text input, which is refused before
    // the browser inserts it. Firefox commits it as a composition, which
    // cannot be refused: the tab is taken out of the composed text when it
    // ends.
    const {editor, root} = await setup('indent me', 1);
    const refused: unknown[] = [];
    editor.registerCommand(
      SUGGESTION_REFUSED_COMMAND,
      ({command, reason}) => {
        refused.push(command, reason);
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    // Chromium would put the tab in an element of its own inside the text's,
    // which the editor reads back as the text being replaced
    await commands.insertText('\t');
    expect(refused).toEqual(
      IS_FIREFOX
        ? [COMPOSITION_END_COMMAND, 'unsupported']
        : [BEFORE_INPUT_COMMAND, 'unsupported'],
    );
    expect(tree(editor)).toBe('paragraph("indent me")');
    expect(root.textContent).toBe('indent me');
    expect(caret(root)).toBe(1);
    // Text input that is not a tab is recorded as usual
    await commands.insertText('x');
    // In Firefox the composed tab was given an id before it was taken out,
    // which is not reused
    expect(tree(editor)).toBe(
      `paragraph("i" "x"[+${IS_FIREFOX ? 's2' : 's1'}] "ndent me")`,
    );
  });
  test.each([
    [
      'at the end of a hashtag',
      'Ship #plan now',
      10,
      [HashtagExtension],
      $createParagraphNode,
    ],
    [
      'inside a code token',
      'const total = 1;',
      9,
      [CodePrismExtension],
      () => $createCodeNode('javascript'),
    ],
  ] as [
    string,
    string,
    number,
    AnyLexicalExtensionArgument[],
    () => ElementNode,
  ][])(
    'typing %s is refused, and leaves the text as it was',
    async (_label, text, offset, extensions, $block) => {
      const {editor, root} = await setup(text, offset, extensions, $block);
      const before = tree(editor);
      const reasons: string[] = [];
      editor.registerCommand(
        SUGGESTION_REFUSED_COMMAND,
        ({reason}) => {
          reasons.push(reason);
          return false;
        },
        COMMAND_PRIORITY_LOW,
      );
      await userEvent.keyboard('s');
      expect(tree(editor)).toBe(before);
      expect(root.textContent).toBe(text);
      expect(reasons.length).toBeGreaterThan(0);
      expect(new Set(reasons)).toEqual(new Set(['unsplittable-text']));
      expect(caret(root)).toBe(offset);
    },
  );
});
