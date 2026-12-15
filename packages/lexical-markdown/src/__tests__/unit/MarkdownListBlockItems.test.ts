/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {$createCodeNode, CodeExtension} from '@lexical/code-core';
import {
  buildEditorFromExtensions,
  configExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
} from '@lexical/list';
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  CHECK_LIST,
  TRANSFORMERS,
} from '@lexical/markdown';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createTableNodeWithDimensions,
  $isTableNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  defineExtension,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

/** A minimal table writer, standing in for an app's table transformer. */
const TABLE_TEST = {
  dependencies: [],
  export: (node: LexicalNode) =>
    $isTableNode(node) ? '| ' + node.getTextContent() + ' |\n| - |' : null,
  regExp: /^\|(.*)\|$/,
  replace: () => false,
  type: 'element' as const,
};

/*
 * A code block kept in its list item (ListConfig.blockItemTypes in
 * @lexical/list) is written under the item before it, indented to its
 * content, and read back there.
 */

function createEditor() {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(ListExtension, {blockItemTypes: ['code']}),
        CodeExtension,
        NodeStructureExtension,
      ],
      name: 'markdown-list-block-items',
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
  if ($isElementNode(node) && !node.isInline()) {
    return node.getType();
  }
  return node.getTextContent();
}

describe('list block items in @lexical/markdown', () => {
  it('writes a block item under the item before it, and reads it back', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('one')),
                $createCodeNode('js').append($createTextNode('x = 1')),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown).toBe('1. one\n   ```js\n   x = 1\n   ```\n2. two');
    const shape = editor.read(() => $getRoot().getChildren().map($shape));
    expect(shape).toEqual([{number: [['one'], ['code'], ['two']]}]);
    using reader = createEditor();
    reader.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(reader.read(() => $getRoot().getChildren().map($shape))).toEqual(
      shape,
    );
    expect(reader.read(() => $convertToMarkdownString(TRANSFORMERS))).toBe(
      markdown,
    );
  });
});

describe('reading a list outside an active editor', () => {
  it('exports a list of plain items from a bare editorState.read', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [RichTextExtension, ListExtension, CodeExtension],
        name: 'markdown-list-no-block-items',
      }),
    );
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode().append($createTextNode('b')),
            ),
          );
      },
      {discrete: true},
    );
    expect(
      editor
        .getEditorState()
        .read(() => $convertToMarkdownString(TRANSFORMERS)),
    ).toBe('- a\n- b');
  });
});

describe('a fence under a list item', () => {
  it('belongs to the item only when indented to its content column', () => {
    using editor = createEditor();
    editor.update(
      () =>
        $convertFromMarkdownString(
          '1. one\n ```\n x\n ```\n2. two\n   ```\n   y\n   ```',
          TRANSFORMERS,
        ),
      {discrete: true},
    );
    // One space is short of `1. `'s three: the first fence follows the list.
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {number: [['one']]},
      'code',
      {number: [['two'], ['code']]},
    ]);
  });
});

describe('block items @lexical/markdown does not read back', () => {
  it('writes a table block item at the margin, between the items', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(ListExtension, {blockItemTypes: ['table', 'code']}),
          CodeExtension,
          TableExtension,
          NodeStructureExtension,
        ],
        name: 'markdown-list-table-block-item',
        theme: {tableScrollableWrapper: 'table-wrapper'},
      }),
    );
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('one')),
                $createTableNodeWithDimensions(1, 1, false),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() =>
      $convertToMarkdownString([TABLE_TEST, ...TRANSFORMERS]),
    );
    // Not indented: the table is its own block, and item 2 keeps its number.
    expect(markdown.split('\n').filter(l => l.startsWith(' '))).toEqual([]);
    expect(markdown).toContain('1. one');
    expect(markdown).toContain('2. two');
  });
});

describe('a fence under a task item', () => {
  it('belongs to the item at the column after the bullet', () => {
    using editor = createEditor();
    editor.update(
      () =>
        $convertFromMarkdownString('- [ ] one\n  ```\n  x\n  ```\n- [ ] two', [
          CHECK_LIST,
          ...TRANSFORMERS,
        ]),
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {check: [['one'], ['code'], ['two']]},
    ]);
    const out = editor.read(() =>
      $convertToMarkdownString([CHECK_LIST, ...TRANSFORMERS]),
    );
    expect(out).toBe('- [ ] one\n  ```\n  x\n  ```\n- [ ] two');
  });
});

describe('a fence under a nested item, two spaces deep', () => {
  it('belongs to the nested item, as CommonMark reads it', () => {
    using editor = createEditor();
    editor.update(
      () =>
        $convertFromMarkdownString(
          '- a\n  - b\n    ```\n    x\n    ```\n- c',
          TRANSFORMERS,
        ),
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {bullet: [['a'], [{bullet: [['b'], ['code']]}], ['c']]},
    ]);
  });

  it('counts a tab before the fence as CommonMark does', () => {
    using editor = createEditor();
    editor.update(
      () =>
        $convertFromMarkdownString(
          '1. one\n\t```\n\tx\n\t```\n2. two',
          TRANSFORMERS,
        ),
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map($shape))).toEqual([
      {number: [['one'], ['code'], ['two']]},
    ]);
  });
});
