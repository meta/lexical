/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $getTaskListItemChecked,
  $insertList,
  $isListItemNode,
  $isListNode,
  $setTaskListItemChecked,
  ListExtension,
  ListNode,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $selectAll,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

describe('$insertList over a whole list', () => {
  test('replaces the list once, however many items are selected', () => {
    const editor = buildEditorFromExtensions({
      dependencies: [ListExtension],
      name: 'test',
    });
    onTestFinished(() => editor.dispose());
    editor.update(
      () => {
        const list = $createListNode('bullet');
        for (let i = 0; i < 10; i++) {
          list.append($createListItemNode().append($createTextNode(`${i}`)));
        }
        $getRoot().clear().append(list);
      },
      {discrete: true},
    );
    const setListType = vi.spyOn(ListNode.prototype, 'setListType');
    onTestFinished(() => setListType.mockRestore());

    editor.update(
      () => {
        $selectAll();
        $insertList('number');
      },
      {discrete: true},
    );

    expect(setListType).toHaveBeenCalledTimes(1);
    editor.read(() => {
      const list = $getRoot().getFirstChild();
      assert($isListNode(list));
      expect(list.getListType()).toBe('number');
      expect(list.getChildrenSize()).toBe(10);
    });
  });

  test('items of a list merged in by the command are made plain too', () => {
    const editor = buildEditorFromExtensions({
      dependencies: [ListExtension],
      name: 'test',
    });
    onTestFinished(() => editor.dispose());
    const $item = (text: string) =>
      $createListItemNode().append($createTextNode(text));
    editor.update(
      () => {
        const done = $item('c');
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append($item('a'), $item('b')),
            $createParagraphNode().append($createTextNode('p')),
            $createListNode('bullet').append(done, $item('d')),
          );
        // `- [x] c` in a bullet list
        $setTaskListItemChecked(done, true);
      },
      {discrete: true},
    );

    editor.update(
      () => {
        $selectAll();
        $insertList('bullet');
      },
      {discrete: true},
    );

    editor.read(() => {
      const list = $getRoot().getFirstChild();
      assert($isListNode(list));
      expect(
        list
          .getChildren()
          .map(item => $isListItemNode(item) && $getTaskListItemChecked(item)),
      ).toEqual(new Array(5).fill(undefined));
    });
  });
});
