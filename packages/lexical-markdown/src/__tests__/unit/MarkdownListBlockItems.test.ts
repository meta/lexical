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
  TRANSFORMERS,
} from '@lexical/markdown';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  defineExtension,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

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
