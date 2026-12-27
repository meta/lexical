/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $removeList,
  ListExtension,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListType,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  type ElementNode,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

type ItemState = Pick<
  ReturnType<typeof readState>,
  'direction' | 'format' | 'style'
>;

const UNSET: ItemState = {direction: null, format: '', style: ''};
const ALL_SET: ItemState = {
  direction: 'rtl',
  format: 'center',
  style: 'color: red;',
};

const STATES: [string, ItemState][] = [
  ['alignment', {...UNSET, format: 'center'}],
  ['direction', {...UNSET, direction: 'rtl'}],
  ['style', {...UNSET, style: 'color: red;'}],
  ['all of them', ALL_SET],
  ['none of them', UNSET],
];

const POSITIONS: [string, string[], string, string[]][] = [
  ['first', ['x', 'b', 'c'], 'x', ['paragraph:x', 'list:b,c']],
  ['middle', ['a', 'x', 'c'], 'x', ['list:a', 'paragraph:x', 'list:c']],
  ['last', ['a', 'b', 'x'], 'x', ['list:a,b', 'paragraph:x']],
  ['only', ['x'], 'x', ['paragraph:x']],
  ['empty first', ['', 'b', 'c'], '', ['paragraph:', 'list:b,c']],
  ['empty middle', ['a', '', 'c'], '', ['list:a', 'paragraph:', 'list:c']],
  ['empty last', ['a', 'b', ''], '', ['list:a,b', 'paragraph:']],
  ['empty only', [''], '', ['paragraph:']],
];

const LIST_TYPES: ListType[] = ['bullet', 'number', 'check'];

function readState(node: ElementNode) {
  return {
    direction: node.getDirection(),
    format: node.getFormatType(),
    indent: node.getIndent(),
    style: node.getStyle(),
  };
}

function build(blocks: boolean) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        blocks ? ListItemBlocksExtension : ListExtension,
      ],
      name: 'list-item-backspace-state',
      onError: error => {
        throw error;
      },
    }),
  );
}

function $item(text: string, state: ItemState = UNSET): ListItemNode {
  const item = $createListItemNode()
    .setFormat(state.format)
    .setDirection(state.direction)
    .setStyle(state.style);
  return text === '' ? item : item.append($createTextNode(text));
}

function backspaceAtStart(editor: LexicalEditor, $setup: () => ElementNode) {
  editor.update(() => void $setup().selectStart(), {discrete: true});
  editor.dispatchCommand(
    KEY_BACKSPACE_COMMAND,
    new KeyboardEvent('keydown', {cancelable: true, key: 'Backspace'}),
  );
}

function rootSummary(editor: LexicalEditor): string[] {
  return editor.read(() =>
    $getRoot()
      .getChildren()
      .map(node => {
        assert($isElementNode(node));
        const texts =
          node.getType() === 'list'
            ? node.getChildren().map(item => item.getTextContent())
            : [node.getTextContent()];
        return `${node.getType()}:${texts.join(',')}`;
      }),
  );
}

function caretBlockState(editor: LexicalEditor) {
  return editor.read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection) && selection.isCollapsed());
    expect(selection.anchor.offset).toBe(0);
    const block = selection.anchor.getNode().getTopLevelElementOrThrow();
    assert($isElementNode(block));
    return {type: block.getType(), ...readState(block)};
  });
}

describe.for([
  ['items that hold their text', false],
  ['items that hold blocks', true],
] as const)('Backspace at the start of a list item: %s', ([, blocks]) => {
  describe.for(LIST_TYPES)('%s list', listType => {
    test.for(POSITIONS)(
      'the paragraph of the %s item keeps its state',
      ([, texts, target, expected]) => {
        using editor = build(blocks);
        backspaceAtStart(editor, () => {
          const items = texts.map(text =>
            $item(text, text === target ? ALL_SET : UNSET),
          );
          $getRoot()
            .clear()
            .append($createListNode(listType).append(...items));
          return items[texts.indexOf(target)];
        });
        expect(rootSummary(editor)).toEqual(expected);
        expect(caretBlockState(editor)).toEqual({
          ...ALL_SET,
          indent: 0,
          type: 'paragraph',
        });
      },
    );
  });

  test.for(STATES)('an item with %s set', ([, state]) => {
    using editor = build(blocks);
    backspaceAtStart(editor, () => {
      const item = $item('x', state);
      $getRoot().clear().append($createListNode('bullet').append(item));
      return item;
    });
    expect(caretBlockState(editor)).toEqual({
      ...state,
      indent: 0,
      type: 'paragraph',
    });
  });

  test('the paragraph does not take the state of the items around it', () => {
    using editor = build(blocks);
    backspaceAtStart(editor, () => {
      const item = $item('x');
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item('a', ALL_SET),
            item,
            $item('c', ALL_SET),
          ),
        );
      return item;
    });
    expect(rootSummary(editor)).toEqual(['list:a', 'paragraph:x', 'list:c']);
    expect(caretBlockState(editor)).toEqual({
      ...UNSET,
      indent: 0,
      type: 'paragraph',
    });
  });

  test('a nested item is outdented first and keeps its state throughout', () => {
    using editor = build(blocks);
    let key = '';
    backspaceAtStart(editor, () => {
      const item = $item('x', ALL_SET);
      key = item.getKey();
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item('a'),
            $createListItemNode().append(
              $createListNode('bullet').append(item),
            ),
          ),
        );
      return item;
    });
    expect(rootSummary(editor)).toEqual(['list:a,x']);
    editor.read(() => {
      const item = $getSelection()!
        .getNodes()[0]
        .getParents()
        .find(parent => parent.getKey() === key);
      assert($isElementNode(item));
      expect(readState(item)).toEqual({...ALL_SET, indent: 0});
    });

    editor.dispatchCommand(
      KEY_BACKSPACE_COMMAND,
      new KeyboardEvent('keydown', {cancelable: true, key: 'Backspace'}),
    );
    expect(rootSummary(editor)).toEqual(['list:a', 'paragraph:x']);
    expect(caretBlockState(editor)).toEqual({
      ...ALL_SET,
      indent: 0,
      type: 'paragraph',
    });
  });
});

test('Backspace at the start of an item with more blocks: its head and the item both keep the state', () => {
  using editor = build(true);
  backspaceAtStart(editor, () => {
    const item = $item('x', ALL_SET).append(
      $createParagraphNode().append($createTextNode('more')),
    );
    $getRoot().clear().append($createListNode('bullet').append(item));
    return item;
  });
  expect(caretBlockState(editor)).toEqual({
    ...ALL_SET,
    indent: 0,
    type: 'paragraph',
  });
  editor.read(() => {
    const list = $getRoot().getLastChild();
    assert($isElementNode(list));
    const item = list.getFirstChild();
    assert($isElementNode(item));
    expect(item.getTextContent()).toContain('more');
    expect(readState(item)).toEqual({...ALL_SET, indent: 0});
  });
});

test.each([
  ['Backspace at its start', false],
  ['$removeList', true],
])('%s keeps a style set on the head of an item', (_, removesList) => {
  using editor = build(true);
  const $setup = () => {
    const item = $createListItemNode().append(
      $createParagraphNode()
        .setStyle('color: blue;')
        .append($createTextNode('x')),
    );
    $getRoot().clear().append($createListNode('bullet').append(item));
    return item;
  };
  if (removesList) {
    editor.update(() => void $setup().selectStart(), {discrete: true});
    editor.update($removeList, {discrete: true});
  } else {
    backspaceAtStart(editor, $setup);
  }
  expect(caretBlockState(editor)).toEqual({
    ...UNSET,
    indent: 0,
    style: 'color: blue;',
    type: 'paragraph',
  });
});

test('alignment set on the head in the update that collapses the item is kept', () => {
  using editor = build(true);
  editor.update(
    () => {
      const head = $createParagraphNode().append($createTextNode('x'));
      const item = $createListItemNode().append(head);
      $getRoot().clear().append($createListNode('bullet').append(item));
      head.setFormat('right').setDirection('rtl');
      item.collapseAtStart(head.selectStart());
    },
    {discrete: true},
  );
  expect(caretBlockState(editor)).toEqual({
    ...UNSET,
    direction: 'rtl',
    format: 'right',
    indent: 0,
    type: 'paragraph',
  });
});
