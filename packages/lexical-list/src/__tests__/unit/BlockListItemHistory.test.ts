/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createHorizontalRuleNode,
  buildEditorFromExtensions,
  configExtension,
  HorizontalRuleExtension,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  defineExtension,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

/*
 * A block inserted from an item's head changes no text: the head's text node
 * is marked dirty only because a sibling was inserted after the head. History
 * must still record the insertion as an entry of its own, so that one Undo
 * takes back the block and not the typing before it.
 */
describe('undo after a block goes into a list item that holds blocks', () => {
  function build(): LexicalEditor & Disposable {
    let time = 0;
    return buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          ListItemBlocksExtension,
          configExtension(TableExtension, {hasHorizontalScroll: false}),
          HorizontalRuleExtension,
          // A clock that moves a second per update, past the merge delay.
          configExtension(HistoryExtension, {now: () => (time += 1000)}),
        ],
        name: 'list-item-body-history',
        onError: e => {
          throw e;
        },
      }),
    );
  }

  function text(editor: LexicalEditor): string {
    return editor.read(() => $getRoot().getTextContent());
  }

  test.each([
    ['a table at the end of the item text', 7, 'table'],
    ['a table in the middle of the item text', 3, 'table'],
    ['a horizontal rule at the end of the item text', 7, 'hr'],
    ['a pasted table in the middle of the item text', 3, 'paste'],
  ])('%s: one Undo takes back the block only', (_name, offset, kind) => {
    using editor = build();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('bullet').append($createListItemNode()));
        $getRoot().selectEnd();
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'expected a range selection');
        selection.insertText('Install');
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const selection = $getRoot()
          .getAllTextNodes()[0]
          .select(offset, offset);
        if (kind === 'paste') {
          selection.insertNodes([$createTableNodeWithDimensions(1, 1, false)]);
        } else {
          $insertNodeToNearestRoot(
            kind === 'table'
              ? $createTableNodeWithDimensions(1, 1, false)
              : $createHorizontalRuleNode(),
          );
        }
      },
      {discrete: true},
    );
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ),
    ).toEqual(['Install']);
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    editor.read(() => {
      expect($getRoot().getTextContent()).toBe('Install');
      const list = $getRoot().getFirstChildOrThrow();
      expect(list.getType()).toBe('list');
    });
    // The item holds its head alone again.
    expect(
      editor.read(() => {
        const item = (
          $getRoot().getFirstChildOrThrow() as ListNode
        ).getFirstChildOrThrow() as ListItemNode;
        return [
          item.getChildrenSize(),
          $getListItemHead(item)!.getTextContent(),
        ];
      }),
    ).toEqual([1, 'Install']);
    // A second Undo takes back the typing.
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(text(editor)).toBe('');
  });

  test('inserting a paragraph in the item undoes separately from typing and restores the caret', () => {
    using editor = build();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('bullet').append($createListItemNode()));
        $getRoot().selectEnd();
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.insertText('Install');
        $getRoot().getAllTextNodes()[0].select(3, 3);
      },
      {discrete: true},
    );
    const before = editor.read($getSelection);
    editor.update(
      () => {
        // An unchanged text node dirtied by a transform must not merge
        // the insertion into the preceding typing.
        $getRoot().getAllTextNodes()[0].markDirty();
        editor.dispatchCommand(
          INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND,
          undefined,
        );
      },
      {discrete: true},
    );
    const after = editor.read($getSelection);
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    editor.read(() => {
      expect($getRoot().getTextContent()).toBe('Install');
      expect($getSelection()!.is(before)).toBe(true);
    });
    editor.dispatchCommand(REDO_COMMAND, undefined);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect(selection.is(after)).toBe(true);
      const head = $getRoot().getAllTextNodes()[0].getParentOrThrow();
      expect(selection.anchor.getNode().is(head.getNextSibling())).toBe(true);
    });
  });

  test('an insertion its caller asks to merge stays merged', () => {
    using editor = build();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('bullet').append($createListItemNode()));
        $getRoot().selectEnd();
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'expected a range selection');
        selection.insertText('Install');
      },
      {discrete: true},
    );
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(7, 7);
        $insertNodeToNearestRoot($createHorizontalRuleNode());
      },
      {discrete: true, tag: HISTORY_MERGE_TAG},
    );
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(text(editor)).toBe('');
  });
});
