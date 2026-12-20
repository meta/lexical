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
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $isListItemBodyNode,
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
 * A table or code block (any block) written inside a Markdown list item
 * stays in its item, in the item's body (`ListItemBodyNode`), and is written
 * back inside the item. Ported from the block item tests of
 * meta/lexical#10090.
 */

function createEditor(structure = true) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        MdastCommonMarkExtension,
        MdastExtension,
        MdastTableExtension,
        ListExtension,
        ...(structure ? [NodeStructureExtension] : []),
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
    return node.getChildren().map($shape);
  }
  if ($isListItemBodyNode(node)) {
    return {body: node.getChildren().map($shape)};
  }
  if ($isElementNode(node) && !node.isInline()) {
    return node.getType();
  }
  return node.getTextContent();
}

const $root = () => $getRoot().getChildren().map($shape);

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

describe('list item bodies in Markdown', () => {
  for (const structure of [true, false]) {
    it(`keeps a table and a code block in their items, and writes them back there (structure ${structure})`, () => {
      using editor = createEditor(structure);
      editor.update(() => $convertFromMarkdownString(MARKDOWN), {
        discrete: true,
      });
      expect(editor.read($root)).toEqual([
        {
          number: [
            ['one', {body: ['table']}],
            ['two', {body: ['code']}],
            ['three'],
          ],
        },
      ]);
      const out = editor.read(() => $convertToMarkdownString());
      // Each block is written indented under its item.
      expect(out).toMatch(/1\. one\n+ {3}\| a/);
      expect(out).toMatch(/2\. two\n+ {3}```js/);
      expect(out).toContain('3. three');
      // Read back, the same document.
      using again = createEditor(structure);
      again.update(() => $convertFromMarkdownString(out), {discrete: true});
      expect(again.read($root)).toEqual(editor.read($root));
    });
  }

  it('an item that holds only a block keeps its number', () => {
    using editor = createEditor();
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
    expect(editor.read($root)).toEqual([
      {number: [['one'], [{body: ['code']}], ['three']]},
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    expect(out).toContain('3. three');
    using again = createEditor();
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read($root)).toEqual(editor.read($root));
  });

  it('an item that opens with a block keeps the text after it in its body', () => {
    using editor = createEditor();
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
    expect(editor.read($root)).toEqual([
      {number: [['one'], [{body: ['code', 'paragraph']}], ['three']]},
    ]);
  });

  it('a heading and a paragraph after the first paragraph go into the body', () => {
    using editor = createEditor();
    const markdown = ['- text', '', '  ## Title', '', '  more', '- next'].join(
      '\n',
    );
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([
      {
        bullet: [['text', {body: ['heading', 'paragraph']}], ['next']],
      },
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    using again = createEditor();
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read($root)).toEqual(editor.read($root));
  });

  it('a block after a sublist: the sublist and the block go into the body, in their order', () => {
    using editor = createEditor();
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
    expect(editor.read($root)).toEqual([
      {
        bullet: [['a', {body: [{bullet: [['b']]}, 'code']}], ['c']],
      },
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    // The order the Markdown had: the sublist, then the code block.
    expect(out.indexOf('- b')).toBeLessThan(out.indexOf('```js'));
    using again = createEditor();
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read($root)).toEqual(editor.read($root));
  });

  it('outer, sublist, heading keeps its order through import and export', () => {
    using editor = createEditor();
    const markdown = ['- outer', '  - sub', '', '  ## H', '- next'].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    const out = editor.read(() => $convertToMarkdownString());
    expect(out.indexOf('outer')).toBeLessThan(out.indexOf('sub'));
    expect(out.indexOf('sub')).toBeLessThan(out.indexOf('## H'));
    expect(out.indexOf('## H')).toBeLessThan(out.indexOf('next'));
  });

  it('a table after a sublist round-trips as a table: the item is written loose', () => {
    using editor = createEditor();
    const markdown = [
      '- outer',
      '  - sub',
      '',
      '  | A |',
      '  | - |',
      '  | B |',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([
      {bullet: [['outer', {body: [{bullet: [['sub']]}, 'table']}]]},
    ]);
    const out = editor.read(() => $convertToMarkdownString());
    using again = createEditor();
    again.update(() => $convertFromMarkdownString(out), {discrete: true});
    expect(again.read($root)).toEqual(editor.read($root));
  });

  it('a sublist with nothing after it stays an item of its own (indent nesting)', () => {
    using editor = createEditor();
    const markdown = ['- a', '', '  ## H', '', '  - b', '- c'].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([
      {
        bullet: [['a', {body: ['heading']}], [{bullet: [['b']]}], ['c']],
      },
    ]);
  });
});
