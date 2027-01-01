/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
} from '@lexical/list';
import {$createMarkNode, MarkExtension} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  configExtension,
  DELETE_CHARACTER_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  REDO_COMMAND,
  TextNode,
  UNDO_COMMAND,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

const INLINE_NODES: [string, () => LexicalNode][] = [
  // Bold text is a second dirty leaf, so it never merged.
  ['bold text', () => $createTextNode('docs').toggleFormat('bold')],
  [
    'a link',
    () =>
      $createLinkNode('https://lexical.dev').append($createTextNode('docs')),
  ],
  ['a mark', () => $createMarkNode(['id']).append($createTextNode('docs'))],
];

function createEditor($createInlineNode: () => LexicalNode, split: boolean) {
  const editor = buildEditorFromExtensions({
    $initialEditorState: () => {
      const paragraph = $createParagraphNode().append($createTextNode('see '));
      const last = split ? $createParagraphNode() : paragraph;
      last.append($createInlineNode());
      $getRoot().append(paragraph);
      if (split) {
        $getRoot().append(last);
      }
    },
    dependencies: [
      RichTextExtension,
      LinkExtension,
      MarkExtension,
      // No two updates are close enough in time to be merged as typing.
      configExtension(HistoryExtension, {delay: 0, now: () => 0}),
    ],
    name: 'test',
  });
  editor.setRootElement(document.createElement('div'));
  return editor;
}

function $getFirstText() {
  const text = $getRoot().getFirstDescendant();
  assert($isTextNode(text));
  return text;
}

function type(editor: LexicalEditor, text: string) {
  editor.update(() => $getFirstText().selectEnd().insertText(text), {
    discrete: true,
  });
}

function dispatch<T>(
  editor: LexicalEditor,
  command: LexicalCommand<T>,
  payload: T,
) {
  editor.update(
    () => {
      editor.dispatchCommand(command, payload);
    },
    {discrete: true},
  );
}

function readBlocks(editor: LexicalEditor) {
  return editor.read(() =>
    $getRoot()
      .getChildren()
      .map(node => node.getTextContent()),
  );
}

describe.each(INLINE_NODES)('next to %s', (_, $createInlineNode) => {
  test('undoing Enter keeps the text typed before it', () => {
    using editor = createEditor($createInlineNode, false);
    type(editor, 'the ');
    dispatch(editor, INSERT_PARAGRAPH_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see the ', 'docs']);
    dispatch(editor, UNDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see the docs']);
    dispatch(editor, UNDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see docs']);
  });

  test('undoing Backspace keeps the text typed before it', () => {
    using editor = createEditor($createInlineNode, true);
    type(editor, 'the ');
    editor.update(
      () => {
        $getRoot().getLastChildOrThrow().selectStart();
      },
      {discrete: true},
    );
    dispatch(editor, DELETE_CHARACTER_COMMAND, true);
    expect(readBlocks(editor)).toEqual(['see the docs']);
    dispatch(editor, UNDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see the ', 'docs']);
  });

  test('undoing Delete keeps the text typed before it', () => {
    using editor = createEditor($createInlineNode, true);
    type(editor, 'the ');
    editor.update(() => $getFirstText().selectEnd(), {discrete: true});
    dispatch(editor, DELETE_CHARACTER_COMMAND, false);
    expect(readBlocks(editor)).toEqual(['see the docs']);
    dispatch(editor, UNDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see the ', 'docs']);
  });

  test('Enter clears the redo stack', () => {
    using editor = createEditor($createInlineNode, false);
    type(editor, 'the ');
    dispatch(editor, UNDO_COMMAND, undefined);
    editor.update(() => $getFirstText().selectEnd(), {discrete: true});
    dispatch(editor, INSERT_PARAGRAPH_COMMAND, undefined);
    dispatch(editor, REDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see ', 'docs']);
  });
});

test.each(['normal', 'bold'])(
  'a transform that reverts typing in a %s list item keeps the redo stack',
  format => {
    using editor = buildEditorFromExtensions({
      $initialEditorState: () => {
        const text = $createTextNode('item');
        if (format === 'bold') {
          text.toggleFormat('bold');
        }
        $getRoot().append(
          $createParagraphNode().append($createTextNode('see ')),
          $createListNode('bullet').append($createListItemNode().append(text)),
        );
      },
      dependencies: [
        RichTextExtension,
        ListExtension,
        configExtension(HistoryExtension, {delay: 0, now: () => 0}),
      ],
      name: 'test',
    });
    editor.registerNodeTransform(TextNode, node => {
      if (node.getTextContent() === 'item!') {
        node.setTextContent('item');
      }
    });
    editor.setRootElement(document.createElement('div'));
    type(editor, 'the ');
    dispatch(editor, UNDO_COMMAND, undefined);
    editor.update(
      () => {
        const text = $getRoot().getLastDescendant();
        assert($isTextNode(text));
        text.setTextContent('item!');
      },
      {discrete: true},
    );
    expect(readBlocks(editor)).toEqual(['see ', 'item']);
    dispatch(editor, REDO_COMMAND, undefined);
    expect(readBlocks(editor)).toEqual(['see the ', 'item']);
  },
);
