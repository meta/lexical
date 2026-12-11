/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {createHeadlessEditor} from '@lexical/headless';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
  type TextNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

const PARAGRAPHS = 6;

function buildEditor(): LexicalEditor {
  const editor = createHeadlessEditor({
    onError: error => {
      throw error;
    },
  });
  editor.update(
    () => {
      for (let i = 0; i < PARAGRAPHS; i++) {
        $getRoot().append(
          $createParagraphNode().append($createTextNode(`paragraph ${i}`)),
        );
      }
    },
    {discrete: true},
  );
  return editor;
}

function $text(index: number): TextNode {
  const paragraph = $getRoot().getChildAtIndex(index);
  assert($isElementNode(paragraph), `child ${index} must be an element`);
  const text = paragraph.getFirstChild();
  assert($isTextNode(text), `paragraph ${index} must hold a TextNode`);
  return text;
}

/** Selects from the middle of paragraph `from` to the middle of `to`. */
function selectParagraphs(editor: LexicalEditor, from: number, to: number) {
  editor.update(
    () => {
      const selection = $createRangeSelection();
      selection.anchor.set($text(from).getKey(), 3, 'text');
      selection.focus.set($text(to).getKey(), 3, 'text');
      $setSelection(selection);
    },
    {discrete: true},
  );
}

/** Each paragraph's and text's isSelected(), asked twice over, in a read. */
function $answers(): boolean[] {
  const answers: boolean[] = [];
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < PARAGRAPHS; i++) {
      const text = $text(i);
      answers.push(text.getParentOrThrow().isSelected(), text.isSelected());
    }
  }
  return answers;
}

function expected(from: number, to: number): boolean[] {
  const once = Array.from({length: PARAGRAPHS}, (_, i) =>
    i >= from && i <= to ? [true, true] : [false, false],
  ).flat();
  return [...once, ...once];
}

describe('isSelected in a read of a committed state', () => {
  test('answers for every node as an update does, however often it is asked', () => {
    const editor = buildEditor();
    selectParagraphs(editor, 1, 3);
    const inUpdate: boolean[] = [];
    editor.update(() => inUpdate.push(...$answers()), {discrete: true});
    expect(inUpdate).toEqual(expected(1, 3));
    expect(editor.read($answers)).toEqual(expected(1, 3));
  });

  test('follows the selection of each state it reads', () => {
    const editor = buildEditor();
    selectParagraphs(editor, 1, 2);
    const first = editor.getEditorState();
    expect(first.read($answers)).toEqual(expected(1, 2));
    selectParagraphs(editor, 3, 5);
    const second = editor.getEditorState();
    expect(second.read($answers)).toEqual(expected(3, 5));
    expect(first.read($answers)).toEqual(expected(1, 2));
    /* A clone shares its selection with the state it was made from. */
    expect(first.clone().read($answers)).toEqual(expected(1, 2));
    expect(second.clone(null).read($answers)).toEqual(
      expected(PARAGRAPHS, PARAGRAPHS),
    );
  });
});
