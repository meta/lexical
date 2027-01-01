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
  $insertList,
  $isListNode,
  ListExtension,
  ListNode,
} from '@lexical/list';
import {$createTextNode, $getRoot, $selectAll} from 'lexical';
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
});
