/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createCodeNode, CodeNode} from '@lexical/code-core';
import {configExtension, NodeStructureExtension} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type LexicalNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {editYState, readYState, seedYState} from '../../../headless';

/*
 * A list item may hold a table or code block as a block item (`@lexical/list`
 * `ListConfig.blockItemTypes`): the block that is all an item holds stays in
 * its list. A document seeded with one, read back, and edited keeps it there.
 */

function config(blockItemTypes: readonly string[]) {
  return {
    extensions: [
      RichTextExtension,
      configExtension(ListExtension, {blockItemTypes}),
      TableExtension,
      NodeStructureExtension,
    ],
    nodes: [CodeNode],
    onWarn: (warning: unknown) => {
      throw new Error(`unexpected warning: ${String(warning)}`);
    },
    schemaVersion: 1,
  };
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

function $doc() {
  $getRoot().append(
    $createListNode('number').append(
      $createListItemNode().append(
        $createParagraphNode().append($createTextNode('one')),
        $createTableNodeWithDimensions(2, 2, false),
      ),
      $createListItemNode().append($createTextNode('two')),
    ),
  );
}

describe('list block items in a room', () => {
  test('a seeded block item reads back in its list', () => {
    const c = config(['table', 'code']);
    const y = seedYState(c, $doc);
    const read = readYState(y, c, () => $getRoot().getChildren().map($shape));
    expect(read).toEqual([{number: [['one'], ['table'], ['two']]}]);
    const values = readYState(y, c, () =>
      ($getRoot().getFirstChildOrThrow() as ListNode)
        .getChildren()
        .map(item => (item as ListItemNode).getValue()),
    );
    // The block item takes no number: "two" is 2, as in the editor.
    expect(values).toEqual([1, 2, 2]);
  });

  test('without blockItemTypes the table is lifted out, as before', () => {
    const c = config([]);
    const y = seedYState(c, $doc);
    const read = readYState(y, c, () => $getRoot().getChildren().map($shape));
    expect(read).toEqual([{number: [['one']]}, 'table', {number: [['two']]}]);
  });
});

describe('a client without blockItemTypes (DECISIONS.md D141)', () => {
  test('lifts every block item of a list it writes in', () => {
    const on = config(['table', 'code']);
    const y = seedYState(on, () => {
      $getRoot().append(
        $createListNode('number').append(
          $createListItemNode().append(
            $createParagraphNode().append($createTextNode('one')),
            $createTableNodeWithDimensions(2, 2, false),
          ),
          $createListItemNode().append($createTextNode('two')),
          $createListItemNode().append(
            $createCodeNode().append($createTextNode('x')),
          ),
        ),
      );
    });
    // Edit only the code block's text, with the option off.
    const edited = editYState(
      y,
      config([]),
      () => {
        const code = $getRoot()
          .getAllTextNodes()
          .find(t => t.getTextContent() === 'x');
        code?.setTextContent('x = 1');
      },
      {writer: null},
    );
    const state = edited.state;
    const read = readYState(state, on, () =>
      $getRoot().getChildren().map($shape),
    );
    // Both blocks are out of the list, the table too.
    expect(read).toEqual([
      {number: [['one']]},
      'table',
      {number: [['two']]},
      'code',
    ]);
  });
});
