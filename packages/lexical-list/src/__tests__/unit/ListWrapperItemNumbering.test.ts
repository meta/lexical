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
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $setSelection,
  defineExtension,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// An item that only wraps a nested list has no number of its own. When an
// edit inside the item changes that (its nested list goes away, or an empty
// item gets one), the items after it are renumbered.

function buildEditor() {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [ListExtension],
      name: 'list-wrapper-item-numbering',
      onError: (error: Error) => {
        throw error;
      },
    }),
  );
}

function $listAt(index: number): ListNode {
  const node: LexicalNode | null = $getRoot().getChildAtIndex(index);
  assert($isListNode(node), `expected a ListNode at root index ${index}`);
  return node;
}

function $itemAt(list: ListNode, index: number): ListItemNode {
  const node = list.getChildAtIndex(index);
  assert($isListItemNode(node), `expected a ListItemNode at index ${index}`);
  return node;
}

function $itemValues(list: ListNode): number[] {
  return list
    .getChildren()
    .filter($isListItemNode)
    .map(item => item.getValue());
}

describe('an item that starts or stops wrapping a nested list', () => {
  test('removing the only item of its nested list renumbers the items after it', () => {
    using editor = buildEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode().append($createTextNode('b')),
            ),
            $createParagraphNode().append($createTextNode('end')),
          );
      },
      {discrete: true},
    );
    editor.update(() => $itemAt($listAt(0), 0).setIndent(1), {
      discrete: true,
    });
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 1]);

    editor.update(
      () => {
        const nested = $itemAt($listAt(0), 0).getFirstChild();
        assert($isListNode(nested), 'expected a nested list');
        $itemAt(nested, 0).remove();
      },
      {discrete: true},
    );
    expect(
      editor.read(() => {
        const wrapper = $itemAt($listAt(0), 0);
        return {
          isEmpty: wrapper.isEmpty(),
          values: $itemValues($listAt(0)),
        };
      }),
    ).toEqual({isEmpty: true, values: [1, 2]});

    // Splitting the list at the empty item continues the numbering.
    editor.update(
      () => {
        const empty = $itemAt($listAt(0), 0);
        const selection = $createRangeSelection();
        selection.anchor.set(empty.getKey(), 0, 'element');
        selection.focus.set(empty.getKey(), 0, 'element');
        $setSelection(selection);
        selection.insertNodes([
          $createParagraphNode().append($createTextNode('p')),
          $createParagraphNode().append($createTextNode('q')),
        ]);
      },
      {discrete: true},
    );
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .filter($isListNode)
          .map(list => list.getStart()),
      ),
    ).toEqual([1, 2]);
  });

  test('a nested list appended to an empty item renumbers the items after it', () => {
    using editor = buildEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode(),
              $createListItemNode().append($createTextNode('c')),
            ),
          );
      },
      {discrete: true},
    );
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 2, 3]);

    editor.update(
      () => {
        $itemAt($listAt(0), 1).append(
          $createListNode('number').append(
            $createListItemNode().append($createTextNode('x')),
          ),
        );
      },
      {discrete: true},
    );
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 2, 2]);
  });

  test('batched updates that flip an item and flip it back keep the numbering', async () => {
    using editor = buildEditor();
    const $appendNested = () => {
      $itemAt($listAt(0), 0).append(
        $createListNode('number').append(
          $createListItemNode().append($createTextNode('x')),
        ),
      );
    };
    const $removeNested = () => {
      const nested = $itemAt($listAt(0), 0).getFirstChild();
      assert($isListNode(nested), 'expected a nested list');
      $itemAt(nested, 0).remove();
    };
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode(),
              $createListItemNode().append($createTextNode('b')),
              $createListItemNode().append($createTextNode('c')),
            ),
          );
      },
      {discrete: true},
    );
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 2, 3]);

    // Updates in the same tick share one pending state and commit together.
    editor.update($appendNested);
    editor.update($removeNested);
    await Promise.resolve();
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 2, 3]);

    editor.update($appendNested, {discrete: true});
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 1, 2]);

    editor.update($removeNested);
    editor.update($appendNested);
    await Promise.resolve();
    expect(editor.read(() => $itemValues($listAt(0)))).toEqual([1, 1, 2]);
  });
});
