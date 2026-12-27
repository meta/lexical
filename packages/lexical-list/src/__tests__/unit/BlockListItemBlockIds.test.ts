/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

// A list item that holds blocks is identified (not its head); turning it into
// a paragraph keeps its block id, as it does for an item without blocks.

import {
  $getBlockId,
  BlockIdExtension,
  buildEditorFromExtensions,
  configExtension,
  defineExtension,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  INSERT_UNORDERED_LIST_COMMAND,
  ListExtension,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isRootNode,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, test} from 'vitest';

function build(blocks: boolean): LexicalEditor & Disposable {
  let n = 0;
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        blocks ? ListItemBlocksExtension : ListExtension,
        configExtension(BlockIdExtension, {generateId: () => `b${++n}`}),
      ],
      name: 'block-list-item-ids',
      onError: e => {
        throw e;
      },
    }),
  );
}

const ids = (editor: LexicalEditor) =>
  editor.read(() =>
    $getRoot()
      .getChildren()
      .map(node => `${node.getType()}:${$getBlockId(node)}`),
  );

function seed(editor: LexicalEditor) {
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('one')),
          $createParagraphNode().append($createTextNode('two')),
        );
    },
    {discrete: true},
  );
  editor.update(
    () => {
      $getRoot().getAllTextNodes()[1].select(1, 1);
    },
    {discrete: true},
  );
}

describe('block ids of an item turned into a paragraph', () => {
  test.each([false, true])(
    'the list removed again keeps the id (items hold blocks: %s)',
    blocks => {
      using editor = build(blocks);
      seed(editor);
      const before = ids(editor);
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
      editor.update(
        () => {
          $getRoot().getAllTextNodes()[1].select(1, 1);
        },
        {discrete: true},
      );
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
      expect(ids(editor)).toEqual(before);
    },
  );

  test('collapsing the item at its start (Backspace) keeps the id', () => {
    using editor = build(true);
    seed(editor);
    const before = ids(editor);
    editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    editor.update(
      () => {
        const selection = $getRoot().getAllTextNodes()[1].select(0, 0);
        const item = (
          $getRoot().getLastChildOrThrow() as ListNode
        ).getFirstChildOrThrow() as ListItemNode;
        item.collapseAtStart(selection);
      },
      {discrete: true},
    );
    expect(ids(editor)).toEqual(before);
  });
});

test('a predicate that identifies every block never identifies a head, and settles', () => {
  using editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListItemBlocksExtension,
        configExtension(BlockIdExtension, {
          $isIdentifiedBlock: node =>
            $isElementNode(node) && !$isRootNode(node) && !node.isInline(),
        }),
      ],
      name: 'block-list-item-ids-every-block',
      onError: e => {
        throw e;
      },
    }),
  );
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('one')),
            $createListItemNode().append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('nested')),
              ),
            ),
          ),
        );
    },
    {discrete: true},
  );
  editor.read(() => {
    const items = $getRoot()
      .getAllTextNodes()
      .map(text => text.getParentOrThrow());
    for (const head of items) {
      expect($getBlockId(head)).toBe(null);
      expect($getBlockId(head.getParentOrThrow())).not.toBe(null);
    }
  });
});
