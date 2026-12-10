/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$getClipboardDataFromSelection} from '@lexical/clipboard';
import {$createCodeNode} from '@lexical/code';
import {CodePrismExtension} from '@lexical/code-prism';
import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
  TabIndentationExtension,
} from '@lexical/extension';
import {HashtagExtension} from '@lexical/hashtag';
import {HistoryExtension} from '@lexical/history';
import {$generateHtmlFromNodes} from '@lexical/html';
import {$createLinkNode, $isLinkNode, LinkExtension} from '@lexical/link';
import {
  $acceptSuggestion,
  $acceptSuggestions,
  $addMarkID,
  $exportAcceptedJSON,
  $exportSuggestionPreviewJSON,
  $getAcceptedTextContent,
  $getNodeMarkIDs,
  $getSuggestionPreviewTextContent,
  $rejectSuggestion,
  $rejectSuggestions,
  type AnyMarkFlavorExtension,
  defineMarkExtension,
  getAcceptedJSON,
  getSuggestionPreviewJSON,
  type MarkInsertedTextContext,
  MarkStateExtension,
  registerMarkIDsListener,
  SUGGESTED_DELETION_STATE_KEY,
  SUGGESTED_INSERTION_STATE_KEY,
  SuggestedDeletionExtension,
  SuggestedInsertionExtension,
  SUGGESTION_REFUSED_COMMAND,
  SuggestionExtension,
  type SuggestionRefusal,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createTableNodeWithDimensions,
  $createTableSelection,
  $isTableSelection,
  TableExtension,
} from '@lexical/table';
import {
  $create,
  $createLineBreakNode,
  $createNodeSelection,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $parseSerializedNode,
  $setCompositionKey,
  $setSelection,
  type AnyLexicalExtensionArgument,
  BEFORE_INPUT_COMMAND,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_LOW,
  COMPOSITION_END_COMMAND,
  COMPOSITION_START_COMMAND,
  configExtension,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  CUT_COMMAND,
  DecoratorNode,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  DROP_COMMAND,
  type ElementNode,
  FORMAT_TEXT_COMMAND,
  HISTORIC_TAG,
  INDENT_CONTENT_COMMAND,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  INSERT_TAB_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  OUTDENT_CONTENT_COMMAND,
  PASTE_COMMAND,
  REMOVE_TEXT_COMMAND,
  type SerializedEditorState,
  type SerializedTextNode,
  TextNode,
  UNDO_COMMAND,
} from 'lexical';
import {readdirSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, expect, onTestFinished, test} from 'vitest';

const P = 'Revenue grew 4% in Q3.';

/** `+id` for a pending insertion, `-id` for a pending deletion, then comments */
function $describeNode(node: LexicalNode): string {
  if ($isElementNode(node)) {
    return `${$isLinkNode(node) ? 'link' : node.getType()}(${node
      .getChildren()
      .map($describeNode)
      .join(' ')})`;
  }
  const tags = [
    ...$getNodeMarkIDs(SuggestedInsertionExtension, node).map(id => '+' + id),
    ...$getNodeMarkIDs(SuggestedDeletionExtension, node).map(id => '-' + id),
    ...$getNodeMarkIDs(node),
  ];
  const tag = tags.length > 0 ? `[${tags.join(',')}]` : '';
  return (
    ($isTextNode(node)
      ? JSON.stringify(node.getTextContent())
      : $isLineBreakNode(node)
        ? 'br'
        : node.getType()) + tag
  );
}

function tree(editor: LexicalEditor): string {
  return editor.read(() =>
    $getRoot().getChildren().map($describeNode).join(' / '),
  );
}

function $paragraph(index = 0): ElementNode {
  return $getRoot().getChildAtIndex(index) as ElementNode;
}

/** The text node and offset at a character offset of a paragraph */
function $locate(
  paragraph: ElementNode,
  offset: number,
  preferNext = false,
): [TextNode, number] {
  let acc = 0;
  const texts = paragraph.getAllTextNodes();
  for (let i = 0; i < texts.length; i++) {
    const node = texts[i];
    const size = node.getTextContentSize();
    if (
      offset < acc + size ||
      (offset === acc + size && (!preferNext || i === texts.length - 1))
    ) {
      return [node, offset - acc];
    }
    acc += size;
  }
  throw new Error(`offset ${offset} out of range`);
}

function $select(
  start: number,
  end: number = start,
  paragraph: ElementNode = $paragraph(),
) {
  const [startNode, startOffset] = $locate(paragraph, start, start !== end);
  const [endNode, endOffset] = $locate(paragraph, end);
  const selection = $createRangeSelection();
  selection.anchor.set(startNode.getKey(), startOffset, 'text');
  selection.focus.set(endNode.getKey(), endOffset, 'text');
  $setSelection(selection);
  return selection;
}

/** The caret as a character offset of the first paragraph, or [start, end] */
function caret(editor: LexicalEditor): number | [number, number] {
  return editor.read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      throw new Error('no range selection');
    }
    const offsetOf = (point: typeof selection.anchor) => {
      const node = point.getNode();
      let offset = 0;
      if ($isTextNode(node)) {
        for (const text of $paragraph().getAllTextNodes()) {
          if (text.is(node)) {
            return offset + point.offset;
          }
          offset += text.getTextContentSize();
        }
        throw new Error('caret not in the first paragraph');
      }
      const children = (node as ElementNode).getChildren();
      for (let i = 0; i < point.offset; i++) {
        offset += children[i].getTextContentSize();
      }
      return offset;
    };
    const anchor = offsetOf(selection.anchor);
    const focus = offsetOf(selection.focus);
    return anchor === focus ? anchor : [anchor, focus];
  });
}

interface TestEditor {
  editor: LexicalEditor;
  refusals: string[];
}

/** An inline decorator, as a mention chip */
class ChipNode extends DecoratorNode<null> {
  $config() {
    return this.config('test-suggestion-chip', {extends: DecoratorNode});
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
  isInline(): true {
    return true;
  }
  getTextContent(): string {
    return '@alice';
  }
}

/** A token-mode TextNode, as a mention that a typeahead inserts */
class TokenNode extends TextNode {
  $config() {
    return this.config('test-suggestion-token', {extends: TextNode});
  }
}

function $createTokenNode(text: string): TokenNode {
  return $create(TokenNode).setTextContent(text).setMode('token');
}

function createTestEditor(
  options: {
    suggesting?: boolean;
    text?: string;
    isOwnSuggestion?: (id: string, author: string) => boolean;
    exportIDsToHTML?: boolean;
    withRoot?: boolean;
    /** More extensions, such as code highlighting */
    extensions?: AnyLexicalExtensionArgument[];
    /** The first block, in place of a paragraph with `text` */
    $block?: () => ElementNode;
  } = {},
): TestEditor {
  let count = 0;
  const exportIDsToHTML = options.exportIDsToHTML ?? false;
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        LinkExtension,
        MarkStateExtension,
        configExtension(SuggestedInsertionExtension, {exportIDsToHTML}),
        configExtension(SuggestedDeletionExtension, {exportIDsToHTML}),
        configExtension(SuggestionExtension, {
          author: 'ana',
          createSuggestionID: () => `s${++count}`,
          isOwnSuggestion: options.isOwnSuggestion ?? null,
          suggesting: options.suggesting ?? true,
        }),
        ...(options.extensions ?? []),
      ],
      name: '[root]',
      nodes: () => [ChipNode, TokenNode],
    }),
  );
  if (options.withRoot) {
    const root = document.createElement('div');
    root.contentEditable = 'true';
    document.body.appendChild(root);
    editor.setRootElement(root);
    onTestFinished(() => {
      editor.setRootElement(null);
      root.remove();
    });
  }
  const refusals: string[] = [];
  editor.registerCommand(
    SUGGESTION_REFUSED_COMMAND,
    ({reason}: SuggestionRefusal) => {
      refusals.push(reason);
      return false;
    },
    COMMAND_PRIORITY_LOW,
  );
  update(editor, () => {
    $getRoot()
      .clear()
      .append(
        options.$block
          ? options.$block()
          : $createParagraphNode().append($createTextNode(options.text ?? P)),
      );
  });
  return {editor, refusals};
}

function update(editor: LexicalEditor, fn: () => void) {
  editor.update(fn, {discrete: true});
}

function dispatch<T>(
  editor: LexicalEditor,
  command: LexicalCommand<T>,
  payload: T,
) {
  update(editor, () => {
    editor.dispatchCommand(command, payload);
  });
}

function select(editor: LexicalEditor, start: number, end = start) {
  update(editor, () => {
    $select(start, end);
  });
}

function typeText(editor: LexicalEditor, text: string) {
  for (const character of text) {
    dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, character);
  }
}

function backspace(editor: LexicalEditor, times = 1) {
  for (let i = 0; i < times; i++) {
    dispatch(editor, DELETE_CHARACTER_COMMAND, true);
  }
}

function deleteForward(editor: LexicalEditor, times = 1) {
  for (let i = 0; i < times; i++) {
    dispatch(editor, DELETE_CHARACTER_COMMAND, false);
  }
}

/** Mark `[start, end)` as someone else's suggestion */
function markAs(
  editor: LexicalEditor,
  flavor: AnyMarkFlavorExtension,
  start: number,
  end: number,
  id: string,
) {
  update(editor, () => {
    $addMarkID(flavor, id, $select(start, end));
    $setSelection(null);
  });
}

function setSuggesting(editor: LexicalEditor, suggesting: boolean) {
  getExtensionDependencyFromEditor(
    editor,
    SuggestionExtension,
  ).output.suggesting.value = suggesting;
}

function dataTransfer(data: Record<string, string>): DataTransfer {
  const written = {...data};
  return {
    files: [],
    getData: (type: string) => written[type] || '',
    items: [],
    setData: (type: string, value: string) => {
      written[type] = value;
    },
    types: Object.keys(data),
  } as unknown as DataTransfer;
}

function clipboardEvent(
  type: 'paste' | 'cut',
  data: Record<string, string>,
): ClipboardEvent {
  const event = new Event(type, {
    bubbles: true,
    cancelable: true,
  }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', {value: dataTransfer(data)});
  return event;
}

function startComposition(editor: LexicalEditor) {
  update(editor, () => {
    editor.dispatchCommand(COMPOSITION_START_COMMAND, {
      data: '',
      timeStamp: Number.MAX_SAFE_INTEGER,
    } as CompositionEvent);
  });
  expect(editor.isComposing()).toBe(true);
}

/** The input method writes `composed` at the caret, over the placeholder. */
function compose(editor: LexicalEditor, composed: string) {
  update(editor, () => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      throw new Error('no selection');
    }
    const target = selection.anchor.getNode() as TextNode;
    const content = target.getTextContent();
    let at = selection.anchor.offset;
    if (content[at] !== '\u200b' && content[at - 1] === '\u200b') {
      at--;
    }
    target.spliceText(at, content[at] === '\u200b' ? 1 : 0, composed, true);
  });
}

function endComposition(editor: LexicalEditor) {
  update(editor, () => $setCompositionKey(null));
}

describe('SuggestionExtension', () => {
  describe('typing in Suggesting mode', () => {
    test('typed text is a pending insertion of the typist, one suggestion per run', () => {
      const {editor} = createTestEditor();
      select(editor, 8);
      typeText(editor, 'has ');
      expect(tree(editor)).toBe(
        'paragraph("Revenue " "has "[+s1] "grew 4% in Q3.")',
      );
      // Elsewhere, it is another suggestion
      select(editor, 0);
      typeText(editor, 'Our ');
      expect(tree(editor)).toBe(
        'paragraph("Our "[+s2] "Revenue " "has "[+s1] "grew 4% in Q3.")',
      );
    });

    test('typing at the start and at the end of the own pending insertion joins it', () => {
      const {editor} = createTestEditor({text: 'ab'});
      select(editor, 1);
      typeText(editor, 'XY');
      select(editor, 1);
      typeText(editor, 'W');
      select(editor, 4);
      typeText(editor, 'Z');
      select(editor, 3);
      typeText(editor, '-');
      expect(tree(editor)).toBe('paragraph("a" "WX-YZ"[+s1] "b")');
    });

    test('typing after a reload joins what isOwnSuggestion says is own', () => {
      const {editor} = createTestEditor({
        isOwnSuggestion: (id, author) => id.startsWith(author + ':'),
        text: 'abcd',
      });
      markAs(editor, SuggestedInsertionExtension, 1, 2, 'ana:1');
      markAs(editor, SuggestedInsertionExtension, 2, 3, 'bo:1');
      select(editor, 1);
      typeText(editor, 'X');
      expect(tree(editor)).toBe('paragraph("a" "Xb"[+ana:1] "c"[+bo:1] "d")');
    });

    test.each([
      ['inside', 3, 'paragraph("a" "bc"[+f1] "X"[+s1] "de"[+f1] "f")'],
      ['at the start of', 1, 'paragraph("a" "X"[+s1] "bcde"[+f1] "f")'],
      ['at the end of', 5, 'paragraph("a" "bcde"[+f1] "X"[+s1] "f")'],
    ])(
      "text typed %s someone else's pending insertion does not join it",
      (_label, offset, result) => {
        const {editor} = createTestEditor({text: 'abcdef'});
        markAs(editor, SuggestedInsertionExtension, 1, 5, 'f1');
        select(editor, offset);
        typeText(editor, 'X');
        expect(tree(editor)).toBe(result);
      },
    );

    test.each([
      ['inside', 3, 'paragraph("a" "bc"[-f1] "X"[+s1] "de"[-f1] "f")'],
      ['at the start of', 1, 'paragraph("a" "X"[+s1] "bcde"[-f1] "f")'],
      ['at the end of', 5, 'paragraph("a" "bcde"[-f1] "X"[+s1] "f")'],
    ])(
      "text typed %s someone else's pending deletion is not deleted",
      (_label, offset, result) => {
        const {editor} = createTestEditor({text: 'abcdef'});
        markAs(editor, SuggestedDeletionExtension, 1, 5, 'f1');
        select(editor, offset);
        typeText(editor, 'X');
        expect(tree(editor)).toBe(result);
      },
    );

    test('a comment keeps its rule: text typed inside it joins it, and is a pending insertion', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      update(editor, () => {
        $addMarkID('c1', $select(1, 5));
      });
      select(editor, 3);
      typeText(editor, 'X');
      select(editor, 6);
      typeText(editor, 'Y');
      expect(tree(editor)).toBe(
        'paragraph("a" "bc"[c1] "X"[+s1,c1] "de"[c1] "Y"[+s2] "f")',
      );
    });
  });

  describe('deleting in Suggesting mode', () => {
    test('Backspace marks the character and moves the caret left of it', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 3);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("ab" "c"[-s1] "d")');
      expect(caret(editor)).toBe(2);
      // The next one extends the same suggestion
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "d")');
      expect(caret(editor)).toBe(1);
    });

    test('Delete marks the character and moves the caret right of it', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 1);
      deleteForward(editor, 2);
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "d")');
      expect(caret(editor)).toBe(3);
    });

    test('each suggested deletion is its own undo step, unlike in Editing mode', () => {
      // A documented limit: @lexical/history merges consecutive deletions of
      // one character in one TextNode into one undo step. A suggested
      // deletion splits the TextNode and sets NodeState, so it is a step of
      // its own. Tagging it HISTORY_MERGE_TAG would merge it, but would also
      // hide it from listeners that skip that tag, as OnChangePlugin does.
      let now = 0;
      let count = 0;
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            configExtension(HistoryExtension, {
              disabled: false,
              now: () => now,
            }),
            configExtension(SuggestionExtension, {
              author: 'ana',
              createSuggestionID: () => `s${++count}`,
              suggesting: true,
            }),
          ],
          name: '[root]',
        }),
      );
      onTestFinished(() => editor.dispose());
      const reset = () => {
        update(editor, () => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('abcd')));
        });
        now += 1000;
        select(editor, 4);
      };
      const backspaces = (suggesting: boolean) => {
        for (let i = 0; i < 3; i++) {
          now += 10;
          if (suggesting) {
            backspace(editor);
          } else {
            // What the core's Backspace does without a DOM to extend the
            // selection with
            const at = caret(editor) as number;
            update(editor, () => {
              $select(at - 1, at).removeText();
            });
          }
        }
      };
      const undo = () => dispatch(editor, UNDO_COMMAND, undefined);
      // Editing mode: one Ctrl+Z restores the three characters
      setSuggesting(editor, false);
      reset();
      backspaces(false);
      expect(tree(editor)).toBe('paragraph("a")');
      undo();
      expect(tree(editor)).toBe('paragraph("abcd")');
      // Suggesting mode: one Ctrl+Z per Backspace
      setSuggesting(editor, true);
      now += 1000;
      reset();
      backspaces(true);
      expect(tree(editor)).toBe('paragraph("a" "bcd"[-s1])');
      undo();
      expect(tree(editor)).toBe('paragraph("ab" "cd"[-s1])');
      undo();
      expect(tree(editor)).toBe('paragraph("abc" "d"[-s1])');
      undo();
      expect(tree(editor)).toBe('paragraph("abcd")');
    });

    test('a character is a whole grapheme cluster', () => {
      const {editor} = createTestEditor({text: 'a👍🏽b'});
      select(editor, 5);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("a" "👍🏽"[-s1] "b")');
    });

    test('by word, backward and forward', () => {
      const {editor} = createTestEditor();
      select(editor, 12);
      dispatch(editor, DELETE_WORD_COMMAND, true);
      expect(tree(editor)).toBe(
        'paragraph("Revenue " "grew"[-s1] " 4% in Q3.")',
      );
      expect(caret(editor)).toBe(8);
      select(editor, 15);
      dispatch(editor, DELETE_WORD_COMMAND, false);
      expect(tree(editor)).toBe(
        'paragraph("Revenue " "grew"[-s1] " 4%" " in"[-s2] " Q3.")',
      );
      expect(caret(editor)).toBe(18);
    });

    test('by line, up to a line break or the end of the block', () => {
      const {editor} = createTestEditor({text: 'ab'});
      update(editor, () => {
        $paragraph().append($createLineBreakNode(), $createTextNode('cdef'));
      });
      select(editor, 4);
      dispatch(editor, DELETE_LINE_COMMAND, true);
      expect(tree(editor)).toBe('paragraph("ab" br "cd"[-s1] "ef")');
      dispatch(editor, DELETE_LINE_COMMAND, false);
      // The same gesture: one suggestion, and one TextNode again
      expect(tree(editor)).toBe('paragraph("ab" br "cdef"[-s1])');
    });

    test('a line break is not deleted: there would be nothing to show', () => {
      const {editor, refusals} = createTestEditor({text: 'ab'});
      update(editor, () => {
        $paragraph().append($createLineBreakNode(), $createTextNode('cd'));
      });
      const before = 'paragraph("ab" br "cd")';
      select(editor, 2);
      deleteForward(editor);
      update(editor, () => {
        ($paragraph().getLastChild() as TextNode).select(0, 0);
      });
      backspace(editor);
      dispatch(editor, DELETE_WORD_COMMAND, true);
      // A selection over it
      update(editor, () => {
        const [first, , last] = $paragraph().getChildren() as TextNode[];
        const selection = first.select(1, 1);
        selection.focus.set(last.getKey(), 1, 'text');
      });
      backspace(editor);
      typeText(editor, 'X');
      expect(tree(editor)).toBe(before);
      expect(refusals).toEqual([
        'unsupported',
        'unsupported',
        'unsupported',
        'unsupported',
        'unsupported',
      ]);
      // Nor is one that is removed without a command put back as pending
      update(editor, () => {
        const [first, br] = $paragraph().getChildren();
        br.remove();
        (first as TextNode).select(2, 2);
      });
      expect(tree(editor)).toBe('paragraph("abcd")');
    });

    test.each([
      ['forward', false, 4, 'paragraph("foo " "bar "[-d1] "baz"[-s1] " end")'],
      ['backward', true, 7, 'paragraph("foo "[-s1] "bar"[-d1] " baz end")'],
    ] as [string, boolean, number, string][])(
      'by word with the browser, %s: pending deletions next to the caret are stepped over first',
      (_label, isBackward, offset, result) => {
        const {editor} = createTestEditor({
          text: 'foo bar baz end',
          withRoot: true,
        });
        // "bar" before the caret, or "bar " after it
        markAs(editor, SuggestedDeletionExtension, 4, isBackward ? 7 : 8, 'd1');
        // A browser's Selection.modify, which jsdom does not have: it
        // extends by a "word" that is the rest of the DOM text the focus is
        // in, or the whole of the next one in that direction
        const root = editor.getRootElement()!;
        const selectionPrototype = Object.getPrototypeOf(
          window.getSelection(),
        ) as Selection;
        const calls: string[] = [];
        selectionPrototype.modify = function (
          this: Selection,
          alter?: string,
          direction?: string,
          granularity?: string,
        ) {
          calls.push(`${alter} ${direction} ${granularity}`);
          const texts: Text[] = [];
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            texts.push(node as Text);
          }
          let index = texts.indexOf(this.focusNode as Text);
          let focusOffset = this.focusOffset;
          const forward = direction === 'forward';
          // Skip the space that follows or precedes the caret, as a word
          // movement does
          if (index >= 0 && forward && focusOffset === texts[index].length) {
            index++;
            focusOffset = 0;
          } else if (index >= 0 && !forward && focusOffset === 0) {
            index--;
            focusOffset = texts[index] ? texts[index].length : 0;
          }
          const text = texts[index];
          if (text === undefined) {
            return;
          }
          const data = text.data;
          let to = focusOffset;
          if (forward) {
            while (to < data.length && data[to] === ' ') {
              to++;
            }
            while (to < data.length && data[to] !== ' ') {
              to++;
            }
          } else {
            while (to > 0 && data[to - 1] === ' ') {
              to--;
            }
            while (to > 0 && data[to - 1] !== ' ') {
              to--;
            }
          }
          this.setBaseAndExtent(this.anchorNode!, this.anchorOffset, text, to);
        };
        onTestFinished(() => {
          delete (selectionPrototype as {modify?: unknown}).modify;
        });
        root.focus();
        select(editor, offset);
        dispatch(editor, DELETE_WORD_COMMAND, isBackward);
        expect(calls).toEqual([
          `extend ${isBackward ? 'backward' : 'forward'} word`,
        ]);
        expect(tree(editor)).toBe(result);
        expect(caret(editor)).toBe(isBackward ? 0 : 11);
      },
    );

    test.each([
      ['Backspace', DELETE_CHARACTER_COMMAND, true, 1],
      ['Delete', DELETE_CHARACTER_COMMAND, false, 3],
      ['a removal', REMOVE_TEXT_COMMAND, null, 1],
    ] as [string, LexicalCommand<unknown>, unknown, number][])(
      'a selection deleted with %s is marked, with the caret past it',
      (_label, command, payload, position) => {
        const {editor} = createTestEditor({text: 'abcd'});
        select(editor, 1, 3);
        dispatch(editor, command, payload);
        expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "d")');
        expect(caret(editor)).toBe(position);
      },
    );

    test('the own pending insertion is deleted for real', () => {
      const {editor, refusals} = createTestEditor({text: 'ab'});
      select(editor, 1);
      typeText(editor, 'XYZ');
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("a" "XY"[+s1] "b")');
      select(editor, 1);
      deleteForward(editor);
      expect(tree(editor)).toBe('paragraph("a" "Y"[+s1] "b")');
      // With the text around it: that is marked
      select(editor, 0, 3);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("ab"[-s2])');
      expect(caret(editor)).toBe(0);
      expect(refusals).toEqual([]);
    });

    function nested(): LexicalEditor {
      const {editor, refusals} = createTestEditor({text: 'abcd'});
      markAs(editor, SuggestedInsertionExtension, 1, 3, 'f1');
      select(editor, 3);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("a" "b"[+f1] "c"[+f1,-s1] "d")');
      expect(caret(editor)).toBe(2);
      expect(refusals).toEqual([]);
      return editor;
    }

    test("someone else's pending insertion is marked as a pending deletion on top", () => {
      const editor = nested();
      // Select all and Delete, in a document with their suggestions
      markAs(editor, SuggestedDeletionExtension, 3, 4, 'f2');
      select(editor, 0, 4);
      deleteForward(editor);
      expect(tree(editor)).toBe(
        'paragraph("a"[-s2] "b"[+f1,-s2] "c"[+f1,-s1] "d"[-f2])',
      );
      expect(caret(editor)).toBe(4);
      editor.read(() => {
        expect($getAcceptedTextContent()).toBe('ad');
        expect($getSuggestionPreviewTextContent()).toBe('');
        expect($getSuggestionPreviewTextContent(['f1'])).toBe('abcd');
        expect($getSuggestionPreviewTextContent(['f1', 's1'])).toBe('abd');
      });
    });

    test.each([
      [
        'accepting the deletion leaves the insertion pending, without it',
        '+s1',
        '"a" "bc"[+f1] "d"',
      ],
      ['rejecting the insertion removes the text', '-f1', '"ad"'],
      [
        'rejecting the deletion leaves the insertion pending',
        '-s1',
        '"a" "bc"[+f1] "d"',
      ],
      [
        'accepting the insertion leaves the deletion pending',
        '+f1',
        '"ab" "c"[-s1] "d"',
      ],
    ])('nested: %s', (_label, decision, result) => {
      // In Suggesting mode and outside it
      for (const suggesting of [true, false]) {
        const editor = nested();
        setSuggesting(editor, suggesting);
        update(editor, () => {
          const id = decision.slice(1);
          expect(
            decision[0] === '+' ? $acceptSuggestion(id) : $rejectSuggestion(id),
          ).toBe(true);
        });
        expect(tree(editor)).toBe(`paragraph(${result})`);
      }
    });

    test('text that is already a pending deletion is stepped over', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      markAs(editor, SuggestedDeletionExtension, 2, 4, 'f1');
      select(editor, 4);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("a" "b"[-s1] "cd"[-f1] "ef")');
      expect(caret(editor)).toBe(1);
      select(editor, 2);
      deleteForward(editor);
      // Across the other person's deletion it is still the same gesture
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[-s1] "cd"[-f1] "e"[-s1] "f")',
      );
      expect(caret(editor)).toBe(5);
      // A selection across it keeps the other suggestion's text as it is
      select(editor, 0, 6);
      backspace(editor);
      expect(tree(editor)).toBe(
        'paragraph("a"[-s2] "b"[-s1] "cd"[-f1] "e"[-s1] "f"[-s2])',
      );
    });

    test('at the start and the end of a block, joining blocks is refused', () => {
      const {editor, refusals} = createTestEditor({text: 'ab'});
      update(editor, () => {
        $getRoot().append($createParagraphNode().append($createTextNode('cd')));
      });
      select(editor, 2);
      deleteForward(editor);
      update(editor, () => {
        $select(0, 0, $paragraph(1));
      });
      backspace(editor);
      dispatch(editor, DELETE_WORD_COMMAND, true);
      // A selection over both blocks
      update(editor, () => {
        const selection = $select(1);
        const [node, offset] = $locate($paragraph(1), 1);
        selection.focus.set(node.getKey(), offset, 'text');
      });
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("ab") / paragraph("cd")');
      expect(refusals).toEqual([
        'block-boundary',
        'block-boundary',
        'block-boundary',
        'block-boundary',
      ]);
    });
  });

  describe('replacing in Suggesting mode', () => {
    test('typing over a selection is one suggestion: the old text, then the new', () => {
      const {editor} = createTestEditor();
      select(editor, 19, 21);
      typeText(editor, 'Q4');
      expect(tree(editor)).toBe(
        'paragraph("Revenue grew 4% in " "Q3"[-s1] "Q4"[+s1] ".")',
      );
      expect(caret(editor)).toBe(23);
    });

    test('the replacement does not inherit the suggestions of the replaced text', () => {
      const {editor} = createTestEditor({
        isOwnSuggestion: id => id.startsWith('s'),
        text: 'abcdef',
      });
      markAs(editor, SuggestedDeletionExtension, 1, 3, 'f1');
      select(editor, 1, 5);
      typeText(editor, 'X');
      expect(tree(editor)).toBe(
        'paragraph("a" "bc"[-f1] "de"[-s1] "X"[+s1] "f")',
      );
    });

    test('a comment on the replaced text stays on it', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      update(editor, () => {
        $addMarkID('c1', $select(1, 5));
      });
      select(editor, 2, 4);
      typeText(editor, 'X');
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[c1] "cd"[-s1,c1] "X"[+s1,c1] "e"[c1] "f")',
      );
    });

    test('Backspace then typing is a replacement, the new text after the old', () => {
      const {editor} = createTestEditor();
      select(editor, 21);
      backspace(editor, 2);
      expect(caret(editor)).toBe(19);
      typeText(editor, 'Q4');
      expect(tree(editor)).toBe(
        'paragraph("Revenue grew 4% in " "Q3"[-s1] "Q4"[+s1] ".")',
      );
      // And back: the insertion goes for real, then the deletion grows
      backspace(editor, 3);
      expect(tree(editor)).toBe(
        'paragraph("Revenue grew 4% in" " Q3"[-s1] ".")',
      );
    });

    test('typing over a selection right before the own pending insertion is one replacement', () => {
      const {editor} = createTestEditor({text: 'abc'});
      select(editor, 3);
      typeText(editor, 'OWN');
      select(editor, 2, 3);
      typeText(editor, 'X');
      expect(tree(editor)).toBe('paragraph("ab" "c"[-s2] "X"[+s2] "OWN"[+s1])');
      // What is typed next continues the replacement
      typeText(editor, 'Y');
      expect(tree(editor)).toBe(
        'paragraph("ab" "c"[-s2] "XY"[+s2] "OWN"[+s1])',
      );
      update(editor, () => {
        $rejectSuggestion('s2');
      });
      expect(tree(editor)).toBe('paragraph("abc" "OWN"[+s1])');
    });

    test('Backspace then typing right before the own pending insertion is one replacement', () => {
      const {editor} = createTestEditor({text: 'abc'});
      select(editor, 3);
      typeText(editor, 'DEF');
      select(editor, 3);
      backspace(editor);
      typeText(editor, 'X');
      expect(tree(editor)).toBe('paragraph("ab" "c"[-s2] "X"[+s2] "DEF"[+s1])');
    });

    test('typing over a selection that reaches into the own pending insertion is one replacement', () => {
      const {editor} = createTestEditor({text: 'hello '});
      select(editor, 6);
      typeText(editor, 'world');
      select(editor, 3, 9);
      typeText(editor, 'X');
      expect(tree(editor)).toBe(
        'paragraph("hel" "lo "[-s2] "X"[+s2] "ld"[+s1])',
      );
      update(editor, () => {
        $rejectSuggestion('s2');
      });
      expect(tree(editor)).toBe('paragraph("hello " "ld"[+s1])');
    });

    test("a replacement whose selection ends in someone else's pending deletion is one suggestion", () => {
      const {editor} = createTestEditor({text: 'abcde'});
      markAs(editor, SuggestedDeletionExtension, 2, 4, 'f1');
      select(editor, 1, 4);
      typeText(editor, 'XY');
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[-s1] "cd"[-f1] "XY"[+s1] "e")',
      );
      update(editor, () => {
        $rejectSuggestion('s1');
      });
      expect(tree(editor)).toBe('paragraph("ab" "cd"[-f1] "e")');
      // Pasted and composed over such a selection alike
      const {editor: pasted} = createTestEditor({text: 'abcde'});
      markAs(pasted, SuggestedDeletionExtension, 2, 4, 'f1');
      select(pasted, 1, 4);
      dispatch(
        pasted,
        PASTE_COMMAND,
        clipboardEvent('paste', {'text/plain': 'X'}),
      );
      expect(tree(pasted)).toBe(
        'paragraph("a" "b"[-s1] "cd"[-f1] "X"[+s1] "e")',
      );
      const {editor: composed} = createTestEditor({text: 'abcde'});
      markAs(composed, SuggestedDeletionExtension, 2, 4, 'f1');
      select(composed, 1, 4);
      startComposition(composed);
      compose(composed, '日');
      endComposition(composed);
      expect(tree(composed)).toBe(
        'paragraph("a" "b"[-s1] "cd"[-f1] "日"[+s1] "e")',
      );
      // Nor does the id reach text inserted elsewhere before the commit:
      // there, next to the own pending insertion, the text joins that
      const {editor: batched} = createTestEditor({text: 'abcde'});
      select(batched, 5);
      typeText(batched, 'O');
      update(batched, () => {
        $select(1, 2);
        batched.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'X');
        const own = $paragraph().getLastChild() as TextNode;
        own.select(1, 1);
        batched.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'Y');
      });
      expect(tree(batched)).toBe(
        'paragraph("a" "b"[-s2] "X"[+s2] "cde" "OY"[+s1])',
      );
      // The id of a replacement does not outlive it
      select(composed, 0);
      typeText(composed, 'Z');
      expect(tree(composed)).toBe(
        'paragraph("Z"[+s2] "a" "b"[-s1] "cd"[-f1] "日"[+s1] "e")',
      );
    });

    test('typing at the end of the own pending insertion, before a deletion of the gesture, still joins it', () => {
      const {editor} = createTestEditor({text: 'abc'});
      select(editor, 1);
      typeText(editor, 'X');
      deleteForward(editor);
      expect(tree(editor)).toBe('paragraph("a" "X"[+s1] "b"[-s2] "c")');
      select(editor, 2);
      typeText(editor, 'Y');
      expect(tree(editor)).toBe('paragraph("a" "XY"[+s1] "b"[-s2] "c")');
    });

    test('Delete then typing is a replacement too', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 1);
      deleteForward(editor, 2);
      typeText(editor, 'X');
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "X"[+s1] "d")');
    });

    test('the gesture ends when the caret leaves the suggestion', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      select(editor, 3);
      backspace(editor);
      select(editor, 5);
      select(editor, 2);
      typeText(editor, 'X');
      backspace(editor, 2);
      expect(tree(editor)).toBe('paragraph("a" "b"[-s3] "c"[-s1] "def")');
    });
  });

  describe('paste and cut in Suggesting mode', () => {
    test('a paste inserts the plain text as a pending insertion', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 1, 3);
      dispatch(
        editor,
        PASTE_COMMAND,
        clipboardEvent('paste', {
          'text/html': '<b>bold</b>',
          'text/plain': 'bold\n',
        }),
      );
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "bold"[+s1] "d")');
    });

    test('a paste of several lines is refused', () => {
      const {editor, refusals} = createTestEditor({text: 'abcd'});
      select(editor, 1, 3);
      dispatch(
        editor,
        PASTE_COMMAND,
        clipboardEvent('paste', {'text/plain': 'one\ntwo'}),
      );
      expect(tree(editor)).toBe('paragraph("abcd")');
      expect(refusals).toEqual(['multiline']);
    });

    test.each([
      ['nothing that is text (an image)', {'image/png': 'x'}, 'unsupported'],
      ['an empty text', {'text/plain': ''}, 'unsupported'],
      ['only line breaks', {'text/plain': '\r\n\n'}, 'multiline'],
      ['a tab', {'text/plain': 'a\tb'}, 'unsupported'],
    ] as [string, Record<string, string>, string][])(
      'a paste of %s is refused, and says so',
      (_label, data, reason) => {
        const {editor, refusals} = createTestEditor({text: 'abcd'});
        select(editor, 1, 3);
        const event = clipboardEvent('paste', data);
        dispatch(editor, PASTE_COMMAND, event);
        dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, {
          dataTransfer: dataTransfer(data),
        } as unknown as InputEvent);
        expect(tree(editor)).toBe('paragraph("abcd")');
        expect(caret(editor)).toEqual([1, 3]);
        expect(refusals).toEqual([reason, reason]);
        expect(event.defaultPrevented).toBe(true);
      },
    );

    test('a tab is refused typed or pasted alike', () => {
      const {editor, refusals} = createTestEditor({text: 'abcd'});
      select(editor, 2);
      dispatch(editor, INSERT_TAB_COMMAND, undefined);
      expect(tree(editor)).toBe('paragraph("abcd")');
      expect(refusals).toEqual(['unsupported']);
    });

    test('a tab that arrives as text input is refused before the browser inserts it', () => {
      const {editor, refusals} = createTestEditor({
        text: 'abcd',
        withRoot: true,
      });
      select(editor, 1);
      const event = new InputEvent('beforeinput', {
        cancelable: true,
        data: 'a\tb',
        inputType: 'insertText',
      });
      dispatch(editor, BEFORE_INPUT_COMMAND, event);
      expect(event.defaultPrevented).toBe(true);
      // Inserted by the editor rather than the browser
      dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, '\t');
      expect(tree(editor)).toBe('paragraph("abcd")');
      expect(refusals).toEqual(['unsupported', 'unsupported']);
      // Other text input is left to the editor
      const typed = new InputEvent('beforeinput', {
        cancelable: true,
        data: 'x',
        inputType: 'insertText',
      });
      dispatch(editor, BEFORE_INPUT_COMMAND, typed);
      expect(typed.defaultPrevented).toBe(false);
      expect(refusals).toEqual(['unsupported', 'unsupported']);
    });

    test('a drop is refused: it would move text for real', () => {
      const {editor, refusals} = createTestEditor({text: 'abc'});
      update(editor, () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('unchanged')),
          $createParagraphNode().append($createTextNode('xyz')),
        );
      });
      // The editor's own drag payload for "b", dropped elsewhere
      select(editor, 1, 2);
      const payload = editor.read(() =>
        $getClipboardDataFromSelection($getSelection()),
      );
      const event = new Event('drop', {
        bubbles: true,
        cancelable: true,
      }) as DragEvent;
      Object.defineProperty(event, 'dataTransfer', {
        value: dataTransfer(payload as Record<string, string>),
      });
      const before = tree(editor);
      dispatch(editor, DROP_COMMAND, event);
      expect(tree(editor)).toBe(before);
      expect(before).toBe(
        'paragraph("abc") / paragraph("unchanged") / paragraph("xyz")',
      );
      expect(refusals).toEqual(['unsupported']);
      expect(event.defaultPrevented).toBe(true);
      // Outside Suggesting mode the command is not ours
      setSuggesting(editor, false);
      const other = new Event('drop', {cancelable: true}) as DragEvent;
      Object.defineProperty(other, 'dataTransfer', {value: dataTransfer({})});
      dispatch(editor, DROP_COMMAND, other);
      expect(refusals).toEqual(['unsupported']);
      expect(other.defaultPrevented).toBe(false);
    });

    test('a cut of a selection that is not a text range is refused, and says so', () => {
      const {editor, refusals} = createTestEditor({text: 'ab'});
      const event = clipboardEvent('cut', {});
      update(editor, () => {
        const chip = $create(ChipNode);
        $paragraph().append(chip);
        const selection = $createNodeSelection();
        selection.add(chip.getKey());
        $setSelection(selection);
      });
      dispatch(editor, CUT_COMMAND, event);
      expect(tree(editor)).toBe('paragraph("ab" test-suggestion-chip)');
      expect(refusals).toEqual(['unsupported']);
      expect(event.clipboardData!.getData('text/plain')).toBe('');
      // A caret cuts nothing, and that is not a refusal
      select(editor, 1);
      dispatch(editor, CUT_COMMAND, event);
      expect(refusals).toEqual(['unsupported']);
    });

    test('a paste or drop reported as input inserts its plain text', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 2);
      dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, {
        dataTransfer: dataTransfer({'text/plain': 'XY'}),
      } as unknown as InputEvent);
      expect(tree(editor)).toBe('paragraph("ab" "XY"[+s1] "cd")');
    });

    test('inserted nodes lose the suggestion ids they carry', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      // As a rich paste that an application handles itself would
      for (const suggesting of [true, false]) {
        setSuggesting(editor, suggesting);
        update(editor, () => {
          const pasted = $parseSerializedNode({
            $: {
              [SUGGESTED_DELETION_STATE_KEY]: ['f2'],
              [SUGGESTED_INSERTION_STATE_KEY]: ['f1'],
            },
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: 'P',
            type: 'text',
            version: 1,
          } as SerializedTextNode);
          expect($describeNode(pasted)).toBe('"P"[+f1,-f2]');
          $select(2).insertNodes([pasted]);
        });
      }
      // A pending insertion of the typist in Suggesting mode, plain text
      // (merged with what precedes it) outside it
      expect(tree(editor)).toBe('paragraph("abP" "P"[+s1] "cd")');
    });

    test('a cut marks the selection, and the clipboard gets its preview', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      markAs(editor, SuggestedInsertionExtension, 1, 2, 'f1');
      markAs(editor, SuggestedDeletionExtension, 2, 3, 'f2');
      const event = clipboardEvent('cut', {});
      select(editor, 0, 5);
      dispatch(editor, CUT_COMMAND, event);
      expect(tree(editor)).toBe(
        'paragraph("a"[-s1] "b"[+f1,-s1] "c"[-f2] "de"[-s1] "f")',
      );
      // Without the text that was already a pending deletion
      const data = event.clipboardData!;
      expect(data.getData('text/plain')).toBe('abde');
      expect(
        new DOMParser().parseFromString(data.getData('text/html'), 'text/html')
          .body.textContent,
      ).toBe('abde');
      expect(data.getData('application/x-lexical-editor')).not.toMatch(
        /suggested(Insertion|Deletion)Ids|"c"/,
      );
      expect(event.defaultPrevented).toBe(true);
      expect(caret(editor)).toBe(0);
    });

    test.each([true, false])(
      'a copy gets the preview of a selection with suggestions (suggesting: %s)',
      suggesting => {
        const {editor} = createTestEditor({suggesting, text: 'abcdef'});
        markAs(editor, SuggestedInsertionExtension, 1, 2, 'f1');
        markAs(editor, SuggestedDeletionExtension, 2, 4, 'f2');
        update(editor, () => {
          $addMarkID('c1', $select(4, 5));
        });
        update(editor, () => {
          // What the editor's own copy handler puts on the clipboard
          const data = $getClipboardDataFromSelection($select(0, 5));
          expect(data['text/plain']).toBe('abe');
          const html = new DOMParser().parseFromString(
            data['text/html']!,
            'text/html',
          );
          expect(html.body.textContent).toBe('abe');
          const lexical = JSON.parse(data['application/x-lexical-editor']!);
          expect(
            lexical.nodes.map((node: {text: string}) => node.text).join(''),
          ).toBe('abe');
          expect(data['application/x-lexical-editor']).not.toMatch(
            /suggested(Insertion|Deletion)Ids/,
          );
          // The comment travels as before
          expect(data['application/x-lexical-editor']).toContain('c1');
          // Without suggestions in it, the selection is copied as it is
          const plain = $getClipboardDataFromSelection($select(4, 6));
          expect(plain['text/plain']).toBe('ef');
        });
      },
    );
  });

  describe('the clipboard preview and the text projections agree', () => {
    function threeParagraphs(): LexicalEditor {
      const {editor} = createTestEditor({suggesting: false, text: 'before'});
      update(editor, () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('middle')),
          $createParagraphNode().append($createTextNode('after')),
        );
      });
      return editor;
    }

    function $selectAll() {
      const blocks = $getRoot().getChildren() as ElementNode[];
      const selection = $createRangeSelection();
      selection.anchor.set(
        blocks[0].getFirstChildOrThrow().getKey(),
        0,
        'text',
      );
      const last = blocks[blocks.length - 1].getLastChildOrThrow() as TextNode;
      selection.focus.set(last.getKey(), last.getTextContentSize(), 'text');
      $setSelection(selection);
      return selection;
    }

    test.each([
      ['a pending deletion', SuggestedDeletionExtension, 'preview'],
      ['a pending insertion', SuggestedInsertionExtension, 'accepted'],
    ] as const)(
      'a paragraph that is all %s still separates its neighbors, as an empty one does',
      (_label, flavor, view) => {
        const editor = threeParagraphs();
        update(editor, () => {
          $addMarkID(flavor, 'f1', $select(0, 6, $paragraph(1)));
        });
        const projected = editor.read(() => {
          const selection = $selectAllForRead();
          return view === 'preview'
            ? $getSuggestionPreviewTextContent(undefined, selection)
            : $getAcceptedTextContent(selection);
        });
        // What the selection's own text is once the suggestion is decided
        update(editor, () => {
          if (view === 'preview') {
            $acceptSuggestion('f1');
          } else {
            $rejectSuggestion('f1');
          }
        });
        const decided = editor.read(() => $selectAllForRead().getTextContent());
        expect(projected).toBe('before\n\nafter');
        expect(projected).toBe(decided);
      },
    );

    function $selectAllForRead() {
      const blocks = $getRoot().getChildren() as ElementNode[];
      const selection = $createRangeSelection();
      selection.anchor.set(
        blocks[0].getFirstChildOrThrow().getKey(),
        0,
        'text',
      );
      const lastBlock = blocks[blocks.length - 1];
      const last = lastBlock.getLastChildOrThrow() as TextNode;
      selection.focus.set(last.getKey(), last.getTextContentSize(), 'text');
      return selection;
    }

    test('text/plain of the clipboard keeps the paragraph too', () => {
      const editor = threeParagraphs();
      update(editor, () => {
        $addMarkID(
          SuggestedDeletionExtension,
          'f1',
          $select(0, 6, $paragraph(1)),
        );
        const data = $getClipboardDataFromSelection($selectAll());
        expect(data['text/plain']).toBe('before\n\nafter');
        const html = new DOMParser().parseFromString(
          data['text/html']!,
          'text/html',
        );
        expect(html.body.querySelectorAll('p')).toHaveLength(3);
        expect(
          JSON.parse(data['application/x-lexical-editor']!).nodes,
        ).toHaveLength(3);
      });
    });

    test('a selection of nodes: a pending deletion is left out of every format', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'ab'});
      update(editor, () => {
        const chip = $create(ChipNode);
        const kept = $create(ChipNode);
        $paragraph().append(chip, kept);
        $addMarkID(SuggestedDeletionExtension, 'f1', chip.selectNext(0, 0));
        const range = $createRangeSelection();
        range.anchor.set($paragraph().getKey(), 1, 'element');
        range.focus.set($paragraph().getKey(), 2, 'element');
        $addMarkID(SuggestedDeletionExtension, 'f1', range);
        expect($describeNode(chip)).toBe('test-suggestion-chip[-f1]');
        const selection = $createNodeSelection();
        selection.add(chip.getKey());
        $setSelection(selection);
        expect($getAcceptedTextContent(selection)).toBe('@alice');
        expect($getSuggestionPreviewTextContent(undefined, selection)).toBe('');
        const data = $getClipboardDataFromSelection(selection);
        expect(data['text/plain']).toBe('');
        expect(JSON.parse(data['application/x-lexical-editor']!).nodes).toEqual(
          [],
        );
        // With one that is kept
        selection.add(kept.getKey());
        expect($getSuggestionPreviewTextContent(undefined, selection)).toBe(
          '@alice',
        );
        expect($getClipboardDataFromSelection(selection)['text/plain']).toBe(
          '@alice',
        );
      });
    });

    test('no suggestion ids in the preview HTML, also when the flavors export their ids', () => {
      const {editor} = createTestEditor({
        exportIDsToHTML: true,
        suggesting: false,
        text: 'abcdef',
      });
      markAs(editor, SuggestedInsertionExtension, 1, 3, 'f1');
      markAs(editor, SuggestedDeletionExtension, 4, 5, 'f2');
      update(editor, () => {
        $addMarkID('c1', $select(0, 2));
      });
      update(editor, () => {
        // An export of the document has them, as configured
        expect($generateHtmlFromNodes(editor, null)).toContain(
          'data-lexical-suggested-insertion-ids="f1"',
        );
        const html = $getClipboardDataFromSelection($select(0, 6))[
          'text/html'
        ]!;
        expect(html).not.toMatch(/data-lexical-suggested/);
        expect(
          new DOMParser().parseFromString(html, 'text/html').body.textContent,
        ).toBe('abcdf');
      });
    });

    test('a selection of a container: what is below it is projected in every format', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'old'});
      markAs(editor, SuggestedDeletionExtension, 0, 3, 'f1');
      update(editor, () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('new kept')),
        );
        $addMarkID(
          SuggestedInsertionExtension,
          'f1',
          $select(0, 3, $paragraph(1)),
        );
        const selection = $createNodeSelection();
        selection.add($paragraph().getKey());
        $setSelection(selection);
        expect($getSuggestionPreviewTextContent(undefined, selection)).toBe('');
        let data = $getClipboardDataFromSelection(selection);
        expect(data['text/plain']).toBe('');
        expect(data['text/html']).not.toContain('old');
        expect(data['application/x-lexical-editor']).not.toMatch(
          /old|suggested(Insertion|Deletion)Ids/,
        );
        selection.add($paragraph(1).getKey());
        expect($getAcceptedTextContent(selection)).toBe('old kept');
        data = $getClipboardDataFromSelection(selection);
        expect(data['text/plain']).toBe('new kept');
        expect(
          new DOMParser().parseFromString(data['text/html']!, 'text/html').body
            .textContent,
        ).toBe('new kept');
        expect(data['application/x-lexical-editor']).not.toMatch(
          /old|suggested(Insertion|Deletion)Ids/,
        );
        expect(data['application/x-lexical-editor']).toContain('new kept');
      });
    });

    test('a table selection keeps the separators of its cells and rows', () => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            TableExtension,
            SuggestionExtension,
          ],
          name: '[root]',
        }),
      );
      update(editor, () => {
        const table = $createTableNodeWithDimensions(2, 2, false);
        $getRoot().clear().append(table);
        const cells = (table.getChildren() as ElementNode[]).flatMap(
          row => row.getChildren() as ElementNode[],
        );
        cells.forEach((cell, index) => {
          const text = $createTextNode(`c${index}old`);
          (cell.getFirstChildOrThrow() as ElementNode).append(text);
          $addMarkID(SuggestedDeletionExtension, 'f1', text.select(2, 5));
        });
        const selection = $createTableSelection();
        selection.set(
          table.getKey(),
          cells[0].getKey(),
          cells[cells.length - 1].getKey(),
        );
        $setSelection(selection);
        // A real TableSelection: the projection knows it by this field
        expect($isTableSelection(selection)).toBe(true);
        expect((selection as {tableKey?: unknown}).tableKey).toBe(
          table.getKey(),
        );
        expect(selection.getTextContent()).toBe('c0old\tc1old\nc2old\tc3old\n');
        expect($getAcceptedTextContent(selection)).toBe(
          selection.getTextContent(),
        );
        expect($getSuggestionPreviewTextContent(undefined, selection)).toBe(
          'c0\tc1\nc2\tc3\n',
        );
      });
    });

    test('the Lexical format of the preview merges the text a deletion separated', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abcdef'});
      markAs(editor, SuggestedDeletionExtension, 2, 4, 'f1');
      update(editor, () => {
        const data = $getClipboardDataFromSelection($select(0, 6));
        expect(
          JSON.parse(data['application/x-lexical-editor']!).nodes.map(
            (node: {text: string}) => node.text,
          ),
        ).toEqual(['abef']);
      });
    });
  });

  describe('edits that are not recorded yet', () => {
    test.each([
      ['Enter', INSERT_PARAGRAPH_COMMAND, undefined, 'block-boundary'],
      ['a line break', INSERT_LINE_BREAK_COMMAND, false, 'unsupported'],
      ['formatting', FORMAT_TEXT_COMMAND, 'bold', 'formatting'],
    ] as [string, LexicalCommand<unknown>, unknown, string][])(
      '%s is refused in Suggesting mode only',
      (_label, command, payload, reason) => {
        const {editor, refusals} = createTestEditor({text: 'abcd'});
        select(editor, 1, 3);
        dispatch(editor, command, payload);
        expect(tree(editor)).toBe('paragraph("abcd")');
        expect(refusals).toEqual([reason]);
        setSuggesting(editor, false);
        dispatch(editor, command, payload);
        expect(tree(editor)).not.toBe('paragraph("abcd")');
        expect(refusals).toEqual([reason]);
      },
    );
  });

  describe('TabIndentationExtension, which indents at critical priority', () => {
    function createTabEditor(order: 'before' | 'after') {
      const suggestion = configExtension(SuggestionExtension, {
        author: 'ana',
        suggesting: true,
      });
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies:
            order === 'before'
              ? [RichTextExtension, TabIndentationExtension, suggestion]
              : [RichTextExtension, suggestion, TabIndentationExtension],
          name: '[root]',
        }),
      );
      onTestFinished(() => editor.dispose());
      const refusals: [LexicalCommand<unknown>, string][] = [];
      editor.registerCommand(
        SUGGESTION_REFUSED_COMMAND,
        ({command, reason}: SuggestionRefusal) => {
          refusals.push([command, reason]);
          return false;
        },
        COMMAND_PRIORITY_LOW,
      );
      update(editor, () => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode('indent me')));
      });
      return {editor, refusals};
    }
    const tab = (shiftKey = false) =>
      new KeyboardEvent('keydown', {cancelable: true, key: 'Tab', shiftKey});
    const indent = (editor: LexicalEditor) =>
      editor.read(() => $paragraph().getIndent());

    test.each(['before', 'after'] as const)(
      'Tab, Shift+Tab and a tab in the text are refused, registered %s SuggestionExtension',
      order => {
        const {editor, refusals} = createTabEditor(order);
        select(editor, 0);
        const event = tab();
        dispatch(editor, KEY_TAB_COMMAND, event);
        expect(indent(editor)).toBe(0);
        // The key does not move the focus out of the editor either
        expect(event.defaultPrevented).toBe(true);
        update(editor, () => $paragraph().setIndent(1));
        select(editor, 0);
        dispatch(editor, KEY_TAB_COMMAND, tab(true));
        expect(indent(editor)).toBe(1);
        select(editor, 3);
        dispatch(editor, KEY_TAB_COMMAND, tab());
        expect(tree(editor)).toBe('paragraph("indent me")');
        expect(refusals).toEqual([
          [INDENT_CONTENT_COMMAND, 'formatting'],
          [OUTDENT_CONTENT_COMMAND, 'formatting'],
          [INSERT_TAB_COMMAND, 'unsupported'],
        ]);
        // Turned off and on again: still first
        setSuggesting(editor, false);
        select(editor, 0);
        dispatch(editor, KEY_TAB_COMMAND, tab());
        expect(indent(editor)).toBe(2);
        setSuggesting(editor, true);
        select(editor, 0);
        dispatch(editor, INDENT_CONTENT_COMMAND, undefined);
        expect(indent(editor)).toBe(2);
        expect(refusals).toHaveLength(4);
      },
    );
  });

  describe('outside Suggesting mode', () => {
    test('edits are not recorded', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abcd'});
      select(editor, 2);
      typeText(editor, 'X');
      select(editor, 0, 1);
      typeText(editor, 'Z');
      update(editor, () => {
        $select(1, 2).removeText();
      });
      expect(tree(editor)).toBe('paragraph("ZXcd")');
    });

    test('text typed inside a pending insertion joins it, text at its edge or over it does not', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abcdef'});
      markAs(editor, SuggestedInsertionExtension, 1, 5, 'f1');
      select(editor, 3);
      typeText(editor, 'X');
      select(editor, 6);
      typeText(editor, 'Y');
      expect(tree(editor)).toBe('paragraph("a" "bcXde"[+f1] "Yf")');
      select(editor, 1, 6);
      typeText(editor, 'Z');
      expect(tree(editor)).toBe('paragraph("aZYf")');
    });

    test('text typed inside a pending deletion is not deleted', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abcd'});
      markAs(editor, SuggestedDeletionExtension, 1, 3, 'f1');
      select(editor, 2);
      typeText(editor, 'X');
      expect(tree(editor)).toBe('paragraph("a" "b"[-f1] "X" "c"[-f1] "d")');
    });

    test('turning Suggesting mode off and on', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 2);
      setSuggesting(editor, false);
      typeText(editor, 'X');
      setSuggesting(editor, true);
      typeText(editor, 'Y');
      expect(tree(editor)).toBe('paragraph("abX" "Y"[+s1] "cd")');
    });
  });

  describe('text that no command inserts', () => {
    test('text written into a TextNode, as the DOM path does', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      markAs(editor, SuggestedInsertionExtension, 1, 5, 'f1');
      // Autocorrect or spellcheck: the DOM text of the node changed and was
      // read back into it, with the caret after the change
      update(editor, () => {
        const [, foreign] = $paragraph().getChildren() as TextNode[];
        foreign.setTextContent('bcXYde');
        foreign.select(4, 4);
      });
      expect(tree(editor)).toBe(
        'paragraph("a" "bc"[+f1] "XY"[+s1] "de"[+f1] "f")',
      );
      update(editor, () => {
        const last = $paragraph().getLastChild() as TextNode;
        last.setTextContent('fZ');
        last.select(2, 2);
      });
      expect(tree(editor)).toBe(
        'paragraph("a" "bc"[+f1] "XY"[+s1] "de"[+f1] "f" "Z"[+s2])',
      );
    });

    test('a composition at the caret, inside a pending deletion', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      markAs(editor, SuggestedDeletionExtension, 1, 3, 'f1');
      select(editor, 2);
      startComposition(editor);
      for (const composed of ['に', '日本']) {
        update(editor, () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            throw new Error('no selection');
          }
          const node = selection.anchor.getNode() as TextNode;
          const at = node.getTextContent().indexOf('b') + 1;
          node.setTextContent(
            node.getTextContent().slice(0, at) +
              composed +
              node.getTextContent().slice(node.getTextContent().indexOf('c')),
          );
          node.select(at + composed.length, at + composed.length);
        });
      }
      endComposition(editor);
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[-f1] "日本"[+s1] "c"[-f1] "d")',
      );
    });

    test('a composition over a selection is a replacement', () => {
      const {editor} = createTestEditor({text: 'x teh y'});
      select(editor, 2, 5);
      startComposition(editor);
      expect(tree(editor)).toContain('"teh"[-s1]');
      compose(editor, 'the');
      endComposition(editor);
      expect(tree(editor)).toBe('paragraph("x " "teh"[-s1] "the"[+s1] " y")');
    });

    test('a composition right after Backspace is a replacement', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 3);
      backspace(editor, 2);
      startComposition(editor);
      compose(editor, '日本');
      endComposition(editor);
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "日本"[+s1] "d")');
    });
  });

  describe('text that no command deletes', () => {
    test('characters removed from a TextNode become a pending deletion', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      update(editor, () => {
        $addMarkID('c1', $select(1, 5));
      });
      select(editor, 4);
      // As a DOM mutation that an input method made is read back
      update(editor, () => {
        const [, marked] = $paragraph().getChildren() as TextNode[];
        marked.setTextContent('be');
        marked.select(1, 1);
      });
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[c1] "cd"[-s1,c1] "e"[c1] "f")',
      );
      expect(caret(editor)).toBe(2);
      // Again, right before it: the same suggestion
      update(editor, () => {
        const [first, marked] = $paragraph().getChildren() as TextNode[];
        marked.remove();
        first.select(1, 1);
      });
      expect(tree(editor)).toBe('paragraph("a" "bcd"[-s1,c1] "e"[c1] "f")');
      expect(caret(editor)).toBe(1);
      update(editor, () => {
        $rejectSuggestion('s1');
      });
      expect(tree(editor)).toBe('paragraph("a" "bcde"[c1] "f")');
    });

    test('characters replaced by others in one update become a replacement', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 3);
      update(editor, () => {
        const text = $paragraph().getFirstChild() as TextNode;
        text.setTextContent('aXYd');
        text.select(3, 3);
      });
      // The old text first
      expect(tree(editor)).toBe('paragraph("a" "bc"[-s1] "XY"[+s1] "d")');
      expect(caret(editor)).toBe(5);
    });

    test('a correction keeps the characters it kept', () => {
      const {editor} = createTestEditor({text: 'x teh y'});
      select(editor, 5);
      update(editor, () => {
        const text = $paragraph().getFirstChild() as TextNode;
        text.setTextContent('x the y');
        text.select(5, 5);
      });
      // The smallest change, as one suggestion
      expect(tree(editor)).toBe('paragraph("x t" "h"[+s1] "e" "h"[-s1] " y")');
      editor.read(() => {
        expect($getAcceptedTextContent()).toBe('x teh y');
        expect($getSuggestionPreviewTextContent()).toBe('x the y');
      });
    });

    test('a deletion that spans two TextNodes', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      update(editor, () => {
        $addMarkID('c1', $select(0, 3));
      });
      update(editor, () => {
        const [first, second] = $paragraph().getChildren() as TextNode[];
        first.setTextContent('a');
        second.setTextContent('f');
        first.select(1, 1);
      });
      expect(tree(editor)).toBe(
        'paragraph("a"[c1] "bc"[-s1,c1] "de"[-s1] "f")',
      );
      expect(caret(editor)).toBe(1);
      editor.read(() => {
        expect($getAcceptedTextContent()).toBe('abcdef');
      });
    });

    test('a deletion across two links is put back in each of them', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'x'});
      update(editor, () => {
        $paragraph()
          .clear()
          .append(
            $createLinkNode('https://one.example').append(
              $createTextNode('ab'),
            ),
            $createLinkNode('https://two.example').append(
              $createTextNode('cd'),
            ),
          );
      });
      const before = tree(editor);
      expect(before).toBe('paragraph(link("ab") link("cd"))');
      setSuggesting(editor, true);
      update(editor, () => {
        const [first, second] = $paragraph().getAllTextNodes();
        first.setTextContent('a');
        second.setTextContent('d');
        second.select(0, 0);
      });
      expect(tree(editor)).toBe(
        'paragraph(link("a" "b"[-s1]) link("c"[-s1] "d"))',
      );
      editor.read(() => {
        expect($getAcceptedTextContent()).toBe('abcd');
        expect($getSuggestionPreviewTextContent()).toBe('ad');
      });
      update(editor, () => {
        $rejectSuggestion('s1');
      });
      expect(tree(editor)).toBe(before);
    });

    test('all the text of a block', () => {
      const {editor} = createTestEditor({text: 'abc'});
      select(editor, 3);
      update(editor, () => {
        $paragraph().clear().select();
      });
      expect(tree(editor)).toBe('paragraph("abc"[-s1])');
      expect(caret(editor)).toBe(0);
    });

    test('pending text: the own insertion goes, the rest stays as it was', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      markAs(editor, SuggestedInsertionExtension, 1, 2, 'f1');
      markAs(editor, SuggestedDeletionExtension, 2, 3, 'f2');
      select(editor, 4);
      typeText(editor, 'X');
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[+f1] "c"[-f2] "d" "X"[+s1] "ef")',
      );
      update(editor, () => {
        const children = $paragraph().getChildren() as TextNode[];
        for (const child of children.slice(1, 5)) {
          child.remove();
        }
        children[0].select(1, 1);
      });
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[+f1,-s2] "c"[-f2] "d"[-s2] "ef")',
      );
    });

    test('is deleted outside Suggesting mode, and by a collaborator or an undo', () => {
      const {editor} = createTestEditor({text: 'abcdef'});
      const shorten = (text: string, tag?: string) =>
        editor.update(
          () => {
            const node = $paragraph().getFirstChild() as TextNode;
            node.setTextContent(text);
            node.select(1, 1);
          },
          {discrete: true, tag},
        );
      shorten('acdef', COLLABORATION_TAG);
      shorten('adef', HISTORIC_TAG);
      setSuggesting(editor, false);
      shorten('aef');
      expect(tree(editor)).toBe('paragraph("aef")');
    });

    // The tags of `BINDING_UPDATE_TAGS` in MarkStateExtension
    const bindingUpdateTags = [
      'lexical-y-normalize',
      'lexical-y-refresh',
      'lexical-y-registration',
    ];

    test('the update tags of the @lexical/y binding are all known here', () => {
      // A tag the binding adds for an update of its own must be added to
      // BINDING_UPDATE_TAGS too, or its updates would count as the user's
      const sourceDir = resolve(__dirname, '../../../../lexical-y/src');
      const found = new Set<string>();
      const patterns = [
        // A constant that names a tag
        /\bconst\s+\w*_TAG\s*=\s*['"`](lexical-y-[^'"`]+)['"`]/g,
        // A tag written where an update or its tags are given
        /(?:\btag:\s*\[?[^\]\n]*?|\$addUpdateTag\(\s*|\$hasUpdateTag\(\s*|\btags\.has\(\s*)['"`](lexical-y-[^'"`]+)['"`]/g,
      ];
      const files = readdirSync(sourceDir, {recursive: true}).map(String);
      for (const file of files) {
        if (
          !/\.tsx?$/.test(file) ||
          file.split(/[\\/]/).includes('__tests__')
        ) {
          continue;
        }
        const source = readFileSync(resolve(sourceDir, file), 'utf8');
        for (const pattern of patterns) {
          for (const match of source.matchAll(pattern)) {
            found.add(match[1]);
          }
        }
      }
      expect([...found].sort()).toEqual(bindingUpdateTags);
    });

    test.each(bindingUpdateTags)(
      "an update of the @lexical/y binding's own (%s) is not the user's edit",
      tag => {
        const {editor} = createTestEditor({text: 'abcdef'});
        const edit = (text: string, offset: number) =>
          editor.update(
            () => {
              const node = $paragraph().getFirstChild() as TextNode;
              node.setTextContent(text);
              node.select(offset, offset);
            },
            {discrete: true, tag},
          );
        // Text that the binding's rerun of a transform removed, then added
        edit('abef', 2);
        edit('abXef', 3);
        expect(tree(editor)).toBe('paragraph("abXef")');
        // The binding does not export the tag: its source is where it is
        expect(
          readFileSync(
            resolve(__dirname, '../../../../lexical-y/src/internal/Binding.ts'),
            'utf8',
          ),
        ).toContain(`'${tag}'`);
      },
    );

    test('a mutation that joins two blocks is not put back', () => {
      const {editor} = createTestEditor({text: 'ab'});
      update(editor, () => {
        $getRoot().append($createParagraphNode().append($createTextNode('cd')));
      });
      update(editor, () => {
        const [first, second] = $getRoot().getChildren() as ElementNode[];
        const text = first.getFirstChild() as TextNode;
        text.setTextContent('abd');
        second.remove();
        text.select(2, 2);
      });
      expect(tree(editor)).toBe('paragraph("abd")');
    });
  });

  describe('text that no command inserts, right before a deletion just made', () => {
    test.each([
      ['into the pending deletion', 1, 'Xc', 1],
      ['into the text before it', 0, 'abX', 3],
    ] as [string, number, string, number][])(
      'typed %s, it lands after the deletion as its replacement',
      (_label, index, text, offset) => {
        const {editor} = createTestEditor({text: 'abcd'});
        select(editor, 3);
        backspace(editor);
        expect(tree(editor)).toBe('paragraph("ab" "c"[-s1] "d")');
        update(editor, () => {
          const node = $paragraph().getChildAtIndex(index) as TextNode;
          node.setTextContent(text);
          node.select(offset, offset);
        });
        expect(tree(editor)).toBe('paragraph("ab" "c"[-s1] "X"[+s1] "d")');
        expect(caret(editor)).toBe(4);
      },
    );

    test('after a deletion by mutation too', () => {
      const {editor} = createTestEditor({text: 'abcd'});
      select(editor, 3);
      update(editor, () => {
        const node = $paragraph().getFirstChild() as TextNode;
        node.setTextContent('abd');
        node.select(2, 2);
      });
      expect(tree(editor)).toBe('paragraph("ab" "c"[-s1] "d")');
      update(editor, () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          throw new Error('no selection');
        }
        const node = selection.anchor.getNode() as TextNode;
        node.spliceText(selection.anchor.offset, 0, 'X', true);
      });
      expect(tree(editor)).toBe('paragraph("ab" "c"[-s1] "X"[+s1] "d")');
    });
  });

  describe('$acceptSuggestion and $rejectSuggestion', () => {
    function replaced(): LexicalEditor {
      const {editor} = createTestEditor();
      select(editor, 19, 21);
      typeText(editor, 'Q4');
      select(editor, 0);
      typeText(editor, 'Our ');
      select(editor, 28);
      backspace(editor);
      expect(tree(editor)).toBe(
        'paragraph("Our "[+s2] "Revenue grew 4% in " "Q3"[-s1] "Q4"[+s1] "."[-s3])',
      );
      return editor;
    }

    test('accepting deletes the old text and keeps the new, merged back', () => {
      const editor = replaced();
      const changes: string[] = [];
      registerMarkIDsListener(editor, SuggestedInsertionExtension, change => {
        changes.push(`+${[...change.added]} -${[...change.removed]}`);
      });
      update(editor, () => {
        expect($acceptSuggestion('s1')).toBe(true);
        expect($acceptSuggestion('nope')).toBe(false);
      });
      expect(tree(editor)).toBe(
        'paragraph("Our "[+s2] "Revenue grew 4% in Q4" "."[-s3])',
      );
      update(editor, () => {
        $acceptSuggestion('s2');
        $acceptSuggestion('s3');
      });
      expect(tree(editor)).toBe('paragraph("Our Revenue grew 4% in Q4")');
      expect(changes).toEqual(['+s1,s2 -', '+ -s1', '+ -s2']);
    });

    test('rejecting deletes the new text and keeps the old, merged back', () => {
      const editor = replaced();
      update(editor, () => {
        expect($rejectSuggestion('s1')).toBe(true);
      });
      expect(tree(editor)).toBe(
        'paragraph("Our "[+s2] "Revenue grew 4% in Q3" "."[-s3])',
      );
      update(editor, () => {
        $rejectSuggestion('s2');
        $rejectSuggestion('s3');
      });
      expect(tree(editor)).toBe(`paragraph(${JSON.stringify(P)})`);
    });

    /** "abcdef" with A's deletion of "bcde" over B's insertion "cd" */
    function overlapping(): LexicalEditor {
      const {editor} = createTestEditor({suggesting: false, text: 'abcdef'});
      markAs(editor, SuggestedInsertionExtension, 2, 4, 'b1');
      markAs(editor, SuggestedDeletionExtension, 1, 5, 'a1');
      markAs(editor, SuggestedInsertionExtension, 5, 6, 'b2');
      expect(tree(editor)).toBe(
        'paragraph("a" "b"[-a1] "cd"[+b1,-a1] "e"[-a1] "f"[+b2])',
      );
      return editor;
    }

    const textOf = (json: SerializedEditorState) =>
      JSON.stringify(
        json.root.children.map(block =>
          (block as unknown as {children: {text: string}[]}).children.map(
            child => child.text,
          ),
        ),
      );

    test.each([
      [['a1', 'b1', 'b2']],
      [['b1', 'a1']],
      [['a1']],
      [['b1']],
      [['a1', 'b2']],
      [[]],
    ])(
      '$acceptSuggestions(%j) leaves what the preview of those ids shows',
      ids => {
        const editor = overlapping();
        const before = editor.getEditorState().toJSON();
        update(editor, () => {
          expect($acceptSuggestions(ids)).toBe(ids.length > 0);
        });
        // The suggestions that are left are rejected in a preview
        const after = getAcceptedJSON(editor.getEditorState().toJSON());
        const preview = getSuggestionPreviewJSON(before, ids);
        expect(after).toEqual(preview);
        // Whatever the order they are given in
        const reversed = overlapping();
        update(reversed, () => {
          $acceptSuggestions([...ids].reverse());
        });
        expect(tree(reversed)).toBe(tree(editor));
      },
    );

    test('"Accept all" one by one depends on the order, together it does not', () => {
      const all = overlapping();
      update(all, () => {
        $acceptSuggestions(['a1', 'b1', 'b2']);
      });
      expect(tree(all)).toBe('paragraph("af")');
      expect(textOf(all.getEditorState().toJSON())).toBe(
        textOf(
          getSuggestionPreviewJSON(overlapping().getEditorState().toJSON()),
        ),
      );
      // In document order, the deletion first: the insertion's text stays
      const oneByOne = overlapping();
      update(oneByOne, () => {
        $acceptSuggestion('a1');
        $acceptSuggestion('b1');
        $acceptSuggestion('b2');
      });
      expect(tree(oneByOne)).toBe('paragraph("acdf")');
    });

    test('$rejectSuggestions rejects several, in any order', () => {
      for (const ids of [
        ['a1', 'b1'],
        ['b1', 'a1'],
      ]) {
        const editor = overlapping();
        update(editor, () => {
          expect($rejectSuggestions(ids)).toBe(true);
          expect($rejectSuggestions(['nope'])).toBe(false);
        });
        expect(tree(editor)).toBe('paragraph("abe" "f"[+b2])');
      }
    });

    test('a leaf that is the insertion and the deletion of one suggestion is not spared by itself', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abc'});
      markAs(editor, SuggestedInsertionExtension, 1, 2, 'x');
      markAs(editor, SuggestedDeletionExtension, 1, 2, 'x');
      expect(tree(editor)).toBe('paragraph("a" "b"[+x,-x] "c")');
      update(editor, () => {
        $acceptSuggestion('x');
      });
      expect(tree(editor)).toBe('paragraph("ac")');
    });

    test('text under two suggestions keeps the one that was not decided', () => {
      const {editor} = createTestEditor({suggesting: false, text: 'abcd'});
      markAs(editor, SuggestedDeletionExtension, 1, 3, 'f1');
      markAs(editor, SuggestedDeletionExtension, 2, 4, 'f2');
      markAs(editor, SuggestedInsertionExtension, 0, 2, 'f3');
      update(editor, () => {
        $rejectSuggestion('f1');
      });
      expect(tree(editor)).toBe('paragraph("ab"[+f3] "cd"[-f2])');
      update(editor, () => {
        $acceptSuggestion('f2');
        $rejectSuggestion('f3');
      });
      expect(tree(editor)).toBe('paragraph()');
    });
  });

  describe('the accepted view and previews', () => {
    function withSuggestions(): LexicalEditor {
      const {editor} = createTestEditor();
      select(editor, 19, 21);
      typeText(editor, 'Q4');
      select(editor, 0);
      typeText(editor, 'Our ');
      update(editor, () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('Costs fell.')),
        );
        $addMarkID('c1', $select(8, 12));
      });
      expect(tree(editor)).toBe(
        'paragraph("Our "[+s2] "Reve" "nue "[c1] "grew 4% in " "Q3"[-s1] "Q4"[+s1] ".") / paragraph("Costs fell.")',
      );
      return editor;
    }

    test('as text of the document', () => {
      const editor = withSuggestions();
      editor.read(() => {
        expect($getAcceptedTextContent()).toBe(P + '\n\nCosts fell.');
        expect($getSuggestionPreviewTextContent()).toBe(
          'Our Revenue grew 4% in Q4.\n\nCosts fell.',
        );
        expect($getSuggestionPreviewTextContent(['s1'])).toBe(
          'Revenue grew 4% in Q4.\n\nCosts fell.',
        );
        expect($getSuggestionPreviewTextContent([])).toBe(
          $getAcceptedTextContent(),
        );
      });
    });

    test('as text of a selection', () => {
      const editor = withSuggestions();
      update(editor, () => {
        const selection = $select(2, 26);
        expect($getAcceptedTextContent(selection)).toBe(
          'Revenue grew 4% in Q3',
        );
        expect($getSuggestionPreviewTextContent(undefined, selection)).toBe(
          'r Revenue grew 4% in Q',
        );
        const [node, offset] = $locate($paragraph(1), 5);
        selection.focus.set(node.getKey(), offset, 'text');
        expect($getAcceptedTextContent(selection)).toBe(
          'Revenue grew 4% in Q3.\nCosts',
        );
        // Without suggestions in it, it is the selection's own text
        const plain = $select(5, 9);
        expect($getAcceptedTextContent(plain)).toBe(plain.getTextContent());
      });
    });

    test('as JSON, from a serialized editor state alone', () => {
      const editor = withSuggestions();
      const serialized = JSON.parse(
        JSON.stringify(editor.getEditorState().toJSON()),
      ) as SerializedEditorState;
      const snapshot = JSON.stringify(serialized);
      const texts = (state: SerializedEditorState) =>
        state.root.children.map(block =>
          (
            block as unknown as {children: {text: string; $?: unknown}[]}
          ).children.map(child => [child.text, child.$]),
        );
      expect(texts(getAcceptedJSON(serialized))).toEqual([
        [
          ['Reve', undefined],
          ['nue ', {markIds: ['c1']}],
          ['grew 4% in Q3.', undefined],
        ],
        [['Costs fell.', undefined]],
      ]);
      expect(texts(getSuggestionPreviewJSON(serialized))).toEqual([
        [
          ['Our Reve', undefined],
          ['nue ', {markIds: ['c1']}],
          ['grew 4% in Q4.', undefined],
        ],
        [['Costs fell.', undefined]],
      ]);
      expect(texts(getSuggestionPreviewJSON(serialized, ['s2']))).toEqual([
        [
          ['Our Reve', undefined],
          ['nue ', {markIds: ['c1']}],
          ['grew 4% in Q3.', undefined],
        ],
        [['Costs fell.', undefined]],
      ]);
      // The input is not changed, and the output has no suggestion state
      expect(JSON.stringify(serialized)).toBe(snapshot);
      expect(snapshot).toContain(SUGGESTED_INSERTION_STATE_KEY);
      expect(snapshot).toContain(SUGGESTED_DELETION_STATE_KEY);
      expect(JSON.stringify(getAcceptedJSON(serialized))).not.toMatch(
        /suggested(Insertion|Deletion)Ids/,
      );
      // It parses into the document a rejection of everything leaves
      const {editor: other} = createTestEditor({suggesting: false});
      other.setEditorState(
        other.parseEditorState(getSuggestionPreviewJSON(serialized)),
      );
      update(editor, () => {
        $acceptSuggestion('s1');
        $acceptSuggestion('s2');
      });
      expect(other.read(() => $getRoot().getTextContent())).toBe(
        editor.read(() => $getRoot().getTextContent()),
      );
    });

    test('as JSON of the active editor state, also the pending one', () => {
      const editor = withSuggestions();
      const serialized = editor.getEditorState().toJSON();
      editor.read(() => {
        expect($exportAcceptedJSON()).toEqual(getAcceptedJSON(serialized));
        expect($exportSuggestionPreviewJSON(['s1'])).toEqual(
          getSuggestionPreviewJSON(serialized, ['s1']),
        );
      });
      update(editor, () => {
        $paragraph(1).remove();
        expect($exportAcceptedJSON().root.children).toHaveLength(1);
      });
    });
  });
});

describe('$getInsertedTextIDs of a mark flavor', () => {
  test('is asked for the ids of inserted text, with what the default rule knows', () => {
    const contexts: MarkInsertedTextContext[] = [];
    const Flavor = defineMarkExtension({
      $getInsertedTextIDs: context => {
        contexts.push(context);
        return context.replacedIDs !== null
          ? ['over', 'over', 'not valid']
          : context.defaultIDs;
      },
      name: '@test/RuleMarks',
      stateKey: 'ruleIds',
    });
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [RichTextExtension, Flavor],
        name: '[root]',
      }),
    );
    const flavorTree = () =>
      editor.read(() =>
        ($paragraph().getChildren() as TextNode[])
          .map(
            node =>
              node.getTextContent() +
              `[${$getNodeMarkIDs(Flavor, node).join(',')}]`,
          )
          .join(' '),
      );
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createParagraphNode().append($createTextNode('abcdef')));
      $addMarkID(Flavor, 'r1', $select(1, 5));
    });
    select(editor, 3);
    typeText(editor, 'X');
    expect(flavorTree()).toBe('a[] bcXde[r1] f[]');
    expect(contexts.at(-1)).toMatchObject({
      afterIDs: ['r1'],
      beforeIDs: ['r1'],
      defaultIDs: ['r1'],
      ownIDs: [],
      replacedIDs: null,
    });
    select(editor, 2, 4);
    typeText(editor, 'Y');
    expect(flavorTree()).toBe('a[] b[r1] Y[over] de[r1] f[]');
    // The first time it is asked about the text: a later pass of the
    // transform asks again, about text that then has the ids it was given
    const replacing = contexts.find(context => context.replacedIDs !== null)!;
    expect(replacing).toMatchObject({
      defaultIDs: ['r1'],
      ownIDs: [],
      replacedIDs: ['r1'],
    });
    expect(editor.read(() => replacing.node.getTextContent())).toContain('Y');
  });
});

describe('text that cannot be split into nodes of its own class', () => {
  // A pending insertion or deletion of part of such a TextNode could only
  // cover all of it: Suggesting mode refuses those edits instead
  const CODE = 'const total = 1;';
  const CODE_TREE = 'code("const" " total " "=" " " "1" ";")';

  function createCodeEditor(): TestEditor {
    const testEditor = createTestEditor({
      $block: () => $createCodeNode('javascript').append($createTextNode(CODE)),
      extensions: [CodePrismExtension],
    });
    expect(tree(testEditor.editor)).toBe(CODE_TREE);
    return testEditor;
  }

  /** What stays when every suggestion is rejected, and when accepted */
  function projections(editor: LexicalEditor): [string, string] {
    return editor.read(() => [
      $getAcceptedTextContent(),
      $getSuggestionPreviewTextContent(),
    ]);
  }

  describe('highlighted code', () => {
    test.each([
      ['inside a token', 9],
      ['at the end of a token', 12],
      ['at the start of a token', 13],
    ])('typing %s is refused, and nothing changes', (_label, offset) => {
      const {editor, refusals} = createCodeEditor();
      select(editor, offset);
      typeText(editor, 's');
      expect(tree(editor)).toBe(CODE_TREE);
      expect(projections(editor)).toEqual([CODE, CODE]);
      expect(refusals).toEqual(['unsplittable-text']);
    });

    test('Backspace, Delete, a paste and typing over part of a token are refused', () => {
      const {editor, refusals} = createCodeEditor();
      select(editor, 9);
      backspace(editor);
      deleteForward(editor);
      dispatch(
        editor,
        PASTE_COMMAND,
        clipboardEvent('paste', {'text/plain': 'x'}),
      );
      select(editor, 7, 9);
      typeText(editor, 'x');
      expect(tree(editor)).toBe(CODE_TREE);
      expect(projections(editor)).toEqual([CODE, CODE]);
      expect(refusals).toEqual([
        'unsplittable-text',
        'unsplittable-text',
        'unsplittable-text',
        'unsplittable-text',
      ]);
    });

    test('a token that the range covers whole is a pending deletion of exactly it', () => {
      const {editor, refusals} = createCodeEditor();
      select(editor, 16);
      backspace(editor);
      expect(tree(editor)).toBe('code("const" " total " "=" " " "1" ";"[-s1])');
      // Typing after it would write into the token
      typeText(editor, 'x');
      expect(refusals).toEqual(['unsplittable-text']);
      expect(projections(editor)).toEqual([CODE, 'const total = 1']);
      update(editor, () => {
        expect($rejectSuggestion('s1')).toBe(true);
      });
      expect(tree(editor)).toBe(CODE_TREE);
      select(editor, 16);
      backspace(editor);
      update(editor, () => {
        expect($acceptSuggestion('s2')).toBe(true);
      });
      expect(tree(editor)).toBe('code("const" " total " "=" " " "1")');
    });

    test('text that no command inserts in a token is taken back out, and marks none of the code', () => {
      const {editor, refusals} = createCodeEditor();
      // An input method or autocorrect, read back from the DOM
      update(editor, () => {
        const token = $paragraph().getChildAtIndex(1) as TextNode;
        token.select(3, 3);
        token.spliceText(3, 0, 'X', true);
      });
      expect(tree(editor)).toBe(CODE_TREE);
      expect(caret(editor)).toBe(8);
      expect(refusals).toEqual(['unsplittable-text']);
    });

    test('text that no command deletes in a token is put back, and no decision removes other code', () => {
      const {editor} = createCodeEditor();
      update(editor, () => {
        const token = $paragraph().getChildAtIndex(1) as TextNode;
        token.select(4, 4);
        token.spliceText(3, 1, '', true);
      });
      // Put back as a pending deletion of exactly the deleted text, which
      // the highlighter keeps on a token of its own
      expect(tree(editor)).toBe(
        'code("const" " to" "t"[-s1] "al " "=" " " "1" ";")',
      );
      expect(projections(editor)).toEqual([CODE, 'const toal = 1;']);
      update(editor, () => {
        expect($rejectSuggestion('s1')).toBe(true);
      });
      expect(editor.read(() => $getRoot().getTextContent())).toBe(CODE);
      expect(tree(editor)).not.toMatch(/\[[+-]/);
    });
    test('a composition inside a token cannot be refused: its text is taken out when it ends', () => {
      const {editor, refusals} = createCodeEditor();
      select(editor, 9);
      startComposition(editor);
      compose(editor, 'ab');
      endComposition(editor);
      expect(tree(editor)).toBe(CODE_TREE);
      expect(refusals).toEqual(['unsplittable-text', 'unsplittable-text']);
    });
  });

  describe('hashtags', () => {
    const TEXT = 'Ship #plan now';
    const TREE = 'paragraph("Ship " "#plan" " now")';

    function createHashtagEditor(text = TEXT): TestEditor {
      return createTestEditor({extensions: [HashtagExtension], text});
    }

    test.each([
      ['at the end of a hashtag', 10],
      ['inside a hashtag', 7],
      ['right before a hashtag', 5],
    ])('typing %s is refused, and nothing changes', (_label, offset) => {
      const {editor, refusals} = createHashtagEditor();
      expect(editor.read(() => $paragraph().getChildrenSize())).toBe(3);
      select(editor, offset);
      typeText(editor, 's');
      expect(tree(editor)).toBe(TREE);
      expect(projections(editor)).toEqual([TEXT, TEXT]);
      expect(refusals).toEqual(['unsplittable-text']);
    });

    test('Backspace and Delete inside a hashtag are refused', () => {
      const {editor, refusals} = createHashtagEditor();
      select(editor, 10);
      backspace(editor);
      select(editor, 5);
      deleteForward(editor);
      expect(tree(editor)).toBe(TREE);
      expect(refusals).toEqual(['unsplittable-text', 'unsplittable-text']);
    });

    test('a hashtag the typist typed is their own: they type and delete in it, and rejecting removes only it', () => {
      const {editor, refusals} = createHashtagEditor('Ship  now');
      select(editor, 5);
      typeText(editor, '#plaxn');
      expect(tree(editor)).toBe('paragraph("Ship " "#plaxn"[+s1] " now")');
      select(editor, 10);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("Ship " "#plan"[+s1] " now")');
      expect(caret(editor)).toBe(9);
      expect(refusals).toEqual([]);
      update(editor, () => {
        expect($rejectSuggestion('s1')).toBe(true);
      });
      expect(tree(editor)).toBe('paragraph("Ship  now")');
    });

    test('text that a transform merges with existing text into a hashtag is taken back out', () => {
      // Typing "#" right before a word makes a hashtag of both
      const {editor, refusals} = createHashtagEditor('Ship now');
      select(editor, 5);
      typeText(editor, '#');
      expect(tree(editor)).toBe('paragraph("Ship now")');
      expect(caret(editor)).toBe(5);
      expect(refusals).toEqual(['unsplittable-text']);
    });

    test('text that no command deletes in a hashtag is put back, as a pending deletion or as it was', () => {
      const {editor} = createHashtagEditor();
      update(editor, () => {
        const hashtag = $paragraph().getChildAtIndex(1) as TextNode;
        hashtag.select(4, 4);
        hashtag.spliceText(3, 1, '', true);
      });
      // The hashtag's transform merges the text put back into it again,
      // which leaves it without the deletion's id
      expect(tree(editor)).toBe(TREE);
    });

    test('a whole hashtag that a selection covers can be deleted, and is decided exactly', () => {
      const {editor} = createHashtagEditor();
      select(editor, 5, 10);
      dispatch(editor, REMOVE_TEXT_COMMAND, null);
      expect(tree(editor)).toBe('paragraph("Ship " "#plan"[-s1] " now")');
      update(editor, () => {
        expect($acceptSuggestion('s1')).toBe(true);
      });
      expect(tree(editor)).toBe('paragraph("Ship  now")');
    });
  });

  describe('token nodes', () => {
    function createTokenEditor(): TestEditor {
      return createTestEditor({
        $block: () =>
          $createParagraphNode().append(
            $createTextNode('Hi '),
            $createTokenNode('@ana'),
            $createTextNode(' there'),
          ),
      });
    }

    test('Backspace after a token marks it whole, as the editor deletes it, and the text typed next goes after it', () => {
      const {editor, refusals} = createTokenEditor();
      select(editor, 7);
      backspace(editor);
      expect(tree(editor)).toBe('paragraph("Hi " "@ana"[-s1] " there")');
      typeText(editor, 'Bo');
      expect(tree(editor)).toBe(
        'paragraph("Hi " "@ana"[-s1] "Bo"[+s1] " there")',
      );
      expect(refusals).toEqual([]);
      update(editor, () => {
        expect($rejectSuggestion('s1')).toBe(true);
      });
      expect(tree(editor)).toBe('paragraph("Hi " "@ana" " there")');
      select(editor, 7);
      backspace(editor);
      update(editor, () => {
        expect($acceptSuggestion('s2')).toBe(true);
      });
      expect(tree(editor)).toBe('paragraph("Hi  there")');
    });

    test('typing inside a token is refused, as the editor would replace it', () => {
      const {editor, refusals} = createTokenEditor();
      select(editor, 5);
      typeText(editor, 'x');
      expect(tree(editor)).toBe('paragraph("Hi " "@ana" " there")');
      expect(refusals).toEqual(['unsplittable-text']);
    });
  });

  test('a tab in composed text is taken out when the composition ends, and refused', () => {
    const {editor, refusals} = createTestEditor({text: 'abcd'});
    const commands: unknown[] = [];
    editor.registerCommand(
      SUGGESTION_REFUSED_COMMAND,
      ({command}) => {
        commands.push(command);
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    select(editor, 2);
    startComposition(editor);
    compose(editor, 'x\ty');
    endComposition(editor);
    expect(tree(editor)).toBe('paragraph("ab" "xy"[+s1] "cd")');
    expect(refusals).toEqual(['unsupported']);
    expect(commands).toEqual([COMPOSITION_END_COMMAND]);
    expect(caret(editor)).toBe(4);
    // A tab alone leaves the text as it was
    select(editor, 1);
    startComposition(editor);
    compose(editor, '\t');
    endComposition(editor);
    expect(tree(editor)).toBe('paragraph("ab" "xy"[+s1] "cd")');
    expect(refusals).toEqual(['unsupported', 'unsupported']);
  });
});
