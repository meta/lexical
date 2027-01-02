/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
  type ListNode,
  type ListType,
} from '@lexical/list';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {$setBlocksType} from '@lexical/selection';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  defineExtension,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

function buildEditor() {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [ListExtension, RichTextExtension],
      name: 'list-item-replace-numbering',
    }),
  );
}

function $listAt(index: number): ListNode {
  const node: LexicalNode | null = $getRoot().getChildAtIndex(index);
  assert($isListNode(node), `expected a ListNode at root index ${index}`);
  return node;
}

function $itemValues(list: ListNode): number[] {
  return list
    .getChildren()
    .filter($isListItemNode)
    .map(item => item.getValue());
}

function $createList(listType: ListType, start: number, texts: string[]) {
  const list = $createListNode(listType, start);
  for (const text of texts) {
    list.append($createListItemNode().append($createTextNode(text)));
  }
  $getRoot().clear().append(list);
  return list;
}

describe('ListItemNode.replace splits a numbered list without restarting it', () => {
  const blocks: [string, () => ElementNode][] = [
    ['paragraph', () => $createParagraphNode()],
    ['heading', () => $createHeadingNode('h1')],
  ];
  for (const [name, $createBlock] of blocks) {
    test(`$setBlocksType to a ${name} on a middle item`, () => {
      using editor = buildEditor();

      editor.update(
        () => {
          $createList('number', 1, ['one', 'two', 'three']);
        },
        {discrete: true},
      );

      editor.update(
        () => {
          const second = $listAt(0).getChildAtIndex(1);
          assert($isListItemNode(second), 'expected a ListItemNode');
          second.selectEnd();
          $setBlocksType($getSelection(), $createBlock);
        },
        {discrete: true},
      );

      editor.read(() => {
        expect(
          $getRoot()
            .getChildren()
            .map(n => n.getType()),
        ).toEqual(['list', name, 'list']);
        expect($itemValues($listAt(0))).toEqual([1]);
        expect($listAt(2).getStart()).toBe(3);
        expect($itemValues($listAt(2))).toEqual([3]);
      });
    });
  }

  test('a list that does not start at 1 continues from the split point', () => {
    using editor = buildEditor();

    editor.update(
      () => {
        $createList('number', 5, ['a', 'b', 'c', 'd']);
      },
      {discrete: true},
    );

    editor.update(
      () => {
        const second = $listAt(0).getChildAtIndex(1);
        assert($isListItemNode(second), 'expected a ListItemNode');
        second.replace($createParagraphNode(), true);
      },
      {discrete: true},
    );

    editor.read(() => {
      expect($itemValues($listAt(0))).toEqual([5]);
      expect($listAt(2).getStart()).toBe(7);
      expect($itemValues($listAt(2))).toEqual([7, 8]);
    });
  });

  test('a bullet list keeps its start when it is split', () => {
    using editor = buildEditor();

    editor.update(
      () => {
        $createList('bullet', 1, ['a', 'b', 'c']);
      },
      {discrete: true},
    );

    editor.update(
      () => {
        const second = $listAt(0).getChildAtIndex(1);
        assert($isListItemNode(second), 'expected a ListItemNode');
        second.replace($createParagraphNode(), true);
      },
      {discrete: true},
    );

    editor.read(() => {
      expect($listAt(2).getStart()).toBe(1);
    });
  });
});
