/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  buildEditorFromExtensions,
  configExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $isBlockListItem,
  $isListItemNode,
  $isListNode,
  ListExtension,
} from '@lexical/list';
import {
  $getRoot,
  $isElementNode,
  defineExtension,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  MdastCommonMarkExtension,
  MdastExtension,
  MdastTableExtension,
} from '../../index';

/*
 * A table or code block written inside a Markdown list item stays in its
 * list as a block item (`@lexical/list` `ListConfig.blockItemTypes`), and is
 * written back inside the item.
 */

function createEditor(blockItemTypes: readonly string[]) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        MdastCommonMarkExtension,
        MdastExtension,
        MdastTableExtension,
        configExtension(ListExtension, {blockItemTypes}),
        NodeStructureExtension,
      ],
      name: '[root]',
      theme: {tableScrollableWrapper: 'table-wrapper'},
    }),
  );
}

function $shape(node: LexicalNode): unknown {
  if ($isListNode(node)) {
    return {[node.getListType()]: node.getChildren().map($shape)};
  }
  if ($isListItemNode(node)) {
    const children = node.getChildren().map($shape);
    return $isBlockListItem(node) ? {block: children} : children;
  }
  if ($isElementNode(node) && !node.isInline()) {
    return node.getType();
  }
  return node.getTextContent();
}

const MARKDOWN = [
  '1. one',
  '',
  '   | a | b |',
  '   | - | - |',
  '   | 1 | 2 |',
  '',
  '2. two',
  '',
  '   ```js',
  '   x = 1',
  '   ```',
  '',
  '3. three',
].join('\n');

describe('list block items in Markdown', () => {
  it('keeps a table and a code block in their items, and writes them back there', () => {
    using editor = createEditor(['table', 'code']);
    editor.update(() => $convertFromMarkdownString(MARKDOWN), {
      discrete: true,
    });
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {
        number: [
          ['one'],
          {block: ['table']},
          ['two'],
          {block: ['code']},
          ['three'],
        ],
      },
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    // Read back, the same document.
    using again = createEditor(['table', 'code']);
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read(() => $getRoot().getChildren().map($shape))).toEqual(
      editor.read(() => $getRoot().getChildren().map($shape)),
    );
    expect(out).toContain('1. one');
    expect(out).toContain('3. three');
  });

  it('without blockItemTypes, lifts them out of the list as before', () => {
    using editor = createEditor([]);
    editor.update(() => $convertFromMarkdownString(MARKDOWN), {
      discrete: true,
    });
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {number: [['one']]},
      'table',
      {number: [['two']]},
      'code',
      {number: [['three']]},
    ]);
  });
});

describe('a list split after a block item', () => {
  it('numbers the rest as the block item takes no number', () => {
    using editor = createEditor(['table', 'code']);
    const markdown = [
      '1. one',
      '',
      '   | a | b |',
      '   | - | - |',
      '   | 1 | 2 |',
      '',
      '2. two',
      '',
      '   > quote',
      '',
      '3. three',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    const out = editor.read(() => $convertToMarkdownString());
    expect(out).toContain('3. three');
    expect(out).not.toContain('4. three');
  });
});

describe('an item that holds only a block', () => {
  it('keeps its number', () => {
    using editor = createEditor(['table', 'code']);
    const markdown = [
      '1. one',
      '2. ```js',
      '   x = 1',
      '   ```',
      '3. three',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {number: [['one'], [], {block: ['code']}, ['three']]},
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    expect(out).toContain('3. three');
  });
});

describe('an item that opens with a block', () => {
  it('keeps its number, the text after the block starting the next item', () => {
    using editor = createEditor(['table', 'code']);
    const markdown = [
      '1. one',
      '2. ```js',
      '   x = 1',
      '   ```',
      '',
      '   after',
      '3. three',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {number: [['one'], [], {block: ['code']}, ['after'], ['three']]},
    ]);
  });
});

describe('a block item after a sublist', () => {
  it('reads back after the sublist, in the order written', () => {
    using editor = createEditor(['table', 'code']);
    const markdown = [
      '- a',
      '  - b',
      '  ```js',
      '  x = 1',
      '  ```',
      '- c',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {bullet: [['a'], [{bullet: [['b']]}], {block: ['code']}, ['c']]},
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    using again = createEditor(['table', 'code']);
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read(() => $getRoot().getChildren().map($shape))).toEqual(
      editor.read(() => $getRoot().getChildren().map($shape)),
    );
  });
});
