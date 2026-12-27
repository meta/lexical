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
  HorizontalRuleExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $getTaskListItemChecked,
  $isBlockListItemNode,
  $isListItemHead,
  $isListItemNode,
  $isListNode,
  $removeList,
  $setTaskListItemChecked,
  BlockListItemNode,
  CheckListExtension,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListExtension,
  ListItemBlocksExtension,
  ListItemNode,
  ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import {$createOverflowNode, OverflowNode} from '@lexical/overflow';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {$setBlocksType, $wrapNodes} from '@lexical/selection';
import {
  $createTableNodeWithDimensions,
  INSERT_TABLE_COMMAND,
  TableExtension,
} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $getRoot,
  $getSelection,
  $getState,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setState,
  configExtension,
  createEditor,
  createState,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  ElementNode,
  FORMAT_ELEMENT_COMMAND,
  getDeclaredNodeStructure,
  INDENT_CONTENT_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  OUTDENT_CONTENT_COMMAND,
  ParagraphNode,
  type RangeSelection,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

/** An element as `[type, ...children]`, text as its content. */
function shape(node: LexicalNode): unknown {
  if (node instanceof ElementNode) {
    return [node.getType(), ...node.getChildren().map(shape)];
  }
  return $isTextNode(node) ? node.getTextContent() : node.getType();
}

function rootShape(editor: LexicalEditor): unknown[] {
  return editor.read(() => $getRoot().getChildren().map(shape));
}

function build(
  options: {structure?: boolean; check?: boolean; blocks?: boolean} = {},
): LexicalEditor & Disposable {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        options.check ? CheckListExtension : ListExtension,
        ...(options.blocks === false ? [] : [ListItemBlocksExtension]),
        configExtension(TableExtension, {hasHorizontalScroll: false}),
        HorizontalRuleExtension,
        ...(options.structure ? [NodeStructureExtension] : []),
      ],
      name: 'block-list-item',
      nodes: () => [OverflowNode],
      onError: e => {
        throw e;
      },
    }),
  );
}

const update = (editor: LexicalEditor, fn: () => void) =>
  editor.update(fn, {discrete: true});

const $t = (text: string) => $createTextNode(text);
const $p = (text: string) => $createParagraphNode().append($t(text));
/** An item whose head holds `text`, then `blocks`. */
const $li = (text: string, ...blocks: LexicalNode[]) =>
  $createListItemNode().splice(0, 0, [$p(text), ...blocks]);

function $anchorNode(): LexicalNode {
  return ($getSelection() as RangeSelection).anchor.getNode();
}

function $caretIn(text: string, offset: number): void {
  const node = $getRoot()
    .getAllTextNodes()
    .find(n => n.getTextContent() === text);
  assert(node !== undefined, `no text "${text}"`);
  node.select(offset, offset);
}

function $anchor(): [string, number] {
  const selection = $getSelection();
  assert($isRangeSelection(selection), 'expected a range selection');
  return [selection.anchor.getNode().getTextContent(), selection.anchor.offset];
}

function withDOM(editor: LexicalEditor, fn: () => void): void {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  editor.setRootElement(root);
  try {
    fn();
  } finally {
    editor.setRootElement(null);
    root.remove();
  }
}

function backspace(editor: LexicalEditor): void {
  withDOM(editor, () => editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true));
}

function del(editor: LexicalEditor): void {
  withDOM(editor, () =>
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false),
  );
}

function type(editor: LexicalEditor, text: string): void {
  update(editor, () => {
    const selection = $getSelection();
    assert($isRangeSelection(selection), 'expected a range selection');
    selection.insertText(text);
  });
}

/** `- install`, then a 1x1 table in the item, then `- run`. */
function $installRun(): void {
  $getRoot()
    .clear()
    .append(
      $createListNode('bullet').append(
        $li('install', $createTableNodeWithDimensions(1, 1, false)),
        $li('run'),
      ),
    );
}

const TABLE_1X1 = [
  'table',
  ['tablerow', ['tablecell', ['paragraph']]],
] as const;

describe('BlockListItemNode', () => {
  test('declares blocks, a head paragraph, and is a shadow root', () => {
    const declared = getDeclaredNodeStructure(BlockListItemNode);
    expect(declared.children).toBe('block');
    expect(declared.head && declared.head.klass).toBe(ParagraphNode);
    using editor = build();
    update(editor, () => {
      const item = $createListItemNode();
      expect($isBlockListItemNode(item)).toBe(true);
      expect($isListItemNode(item)).toBe(true);
      expect(item.isShadowRoot()).toBe(true);
      expect(item.getType()).toBe('listitem');
    });
  });

  test('an editor without the extension keeps the inline ListItemNode', () => {
    using editor = build({blocks: false});
    update(editor, () => {
      const item = $createListItemNode();
      expect(item.constructor).toBe(ListItemNode);
      expect($isBlockListItemNode(item)).toBe(false);
      expect($getListItemHead(item)).toBe(null);
    });
  });

  test('every item has a head paragraph, an empty one included', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode(),
            $createListItemNode().append(
              $createHeadingNode('h2').append($t('H')),
            ),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph']],
        ['listitem', ['paragraph'], ['heading', 'H']],
      ],
    ]);
  });

  test('a nesting item holds its list alone, with no head', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b')));
      $caretIn('b', 0);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a']],
        ['listitem', ['list', ['listitem', ['paragraph', 'b']]]],
      ],
    ]);
  });

  test.each(
    (['check', 'bullet', 'number'] as const).flatMap(listType =>
      [true, false, undefined].map(checked => ({checked, listType})),
    ),
  )(
    'an item stored with a nested list first keeps its check on the text after it ($listType, $checked)',
    ({listType, checked}) => {
      using editor = build({check: true});
      const $nested = (text: string) =>
        $createListNode('bullet').append($li(text));
      const $items = () =>
        (
          $getRoot().getFirstChildOrThrow() as ListNode
        ).getChildren() as ListItemNode[];
      // As a stored document can hold them: without transforms.
      editor.update(
        () => {
          const first = $createListItemNode().splice(0, 0, [
            $nested('one'),
            $p('text'),
            $nested('two'),
            $p('more'),
          ]);
          const second = $createListItemNode().splice(0, 0, [
            $p('head'),
            $nested('three'),
            $p('rest'),
          ]);
          $getRoot()
            .clear()
            .append($createListNode(listType).append(first, second));
          $setTaskListItemChecked(first, checked);
          $setTaskListItemChecked(second, checked);
        },
        {discrete: true, skipTransforms: true},
      );
      update(editor, () => $items().forEach(item => item.markDirty()));
      // An item of a check list is a task; elsewhere the copies of one are.
      const moved = listType === 'check' || checked !== undefined;
      editor.read(() => {
        expect(
          $items()
            .filter(item => !$isListNode(item.getFirstChild()))
            .map(item => [
              item.getTextContent(),
              $getTaskListItemChecked(item),
            ]),
        ).toEqual([
          ['text', moved ? Boolean(checked) : undefined],
          ['more', moved ? false : undefined],
          ['head', moved ? Boolean(checked) : undefined],
          ['rest', moved ? false : undefined],
        ]);
      });
    },
  );

  test('inline content appended to an item goes into its head', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append(
              $t('a'),
              $createLineBreakNode(),
              $t('b'),
            ),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a', 'linebreak', 'b']]],
    ]);
  });

  test('JSON of an item that held its text directly loads with it in a head', () => {
    using editor = build();
    editor.setEditorState(
      editor.parseEditorState({
        root: {
          children: [
            {
              children: [
                {
                  checked: undefined,
                  children: [{text: 'legacy', type: 'text'}],
                  type: 'listitem',
                  value: 1,
                },
              ],
              listType: 'bullet',
              start: 1,
              tag: 'ul',
              type: 'list',
            },
          ],
          type: 'root',
        },
      } as never),
    );
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'legacy']]],
    ]);
    const json = editor.getEditorState().toJSON();
    const list = json.root.children[0] as unknown as {
      children: {type: string; children: {type: string}[]}[];
    };
    expect(list.children[0].type).toBe('listitem');
    expect(list.children[0].children[0].type).toBe('paragraph');
  });

  test('$getListItemHead and $isListItemHead', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      const head = $getListItemHead(item);
      expect(head && head.getTextContent()).toBe('install');
      expect($isListItemHead(head)).toBe(true);
      expect($isListItemHead(item.getLastChild())).toBe(false);
    });
  });

  test('alignment and direction set on the head belong to the item', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
    });
    editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center');
    editor.read(() => {
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      expect(item.getFormatType()).toBe('center');
      expect($getListItemHead(item)!.getFormatType()).toBe('');
    });
  });
});

test('alignment set on the head belongs to the item in an editor without list commands', () => {
  using editor = buildEditorFromExtensions(
    defineExtension({
      name: 'bare-block-list-items',
      nodes: () => [
        ListNode,
        ListItemNode,
        {
          replace: ListItemNode,
          with: (node: ListItemNode) =>
            new BlockListItemNode(node.__value, node.__checked),
          withKlass: BlockListItemNode,
        },
      ],
    }),
  );
  update(editor, () => {
    $getRoot()
      .clear()
      .append($createListNode('bullet').append($li('a')));
  });
  update(editor, () => {
    const item = (
      $getRoot().getFirstChildOrThrow() as ListNode
    ).getFirstChildOrThrow() as ListItemNode;
    $getListItemHead(item)!.setFormat('center').setDirection('rtl');
  });
  editor.read(() => {
    const item = (
      $getRoot().getFirstChildOrThrow() as ListNode
    ).getFirstChildOrThrow() as ListItemNode;
    expect([item.getFormatType(), item.getDirection()]).toEqual([
      'center',
      'rtl',
    ]);
    const head = $getListItemHead(item)!;
    expect([head.getFormatType(), head.getDirection()]).toEqual(['', null]);
  });
});

test('NodeState set on the head belongs to the item', () => {
  const mark = createState('blockListItemTestMark', {
    parse: v => (typeof v === 'string' ? v : ''),
  });
  using editor = build();
  update(editor, () => {
    $installRun();
    const item = (
      $getRoot().getFirstChildOrThrow() as ListNode
    ).getFirstChildOrThrow() as ListItemNode;
    $setState($getListItemHead(item)!, mark, 'x');
  });
  editor.read(() => {
    const item = (
      $getRoot().getFirstChildOrThrow() as ListNode
    ).getFirstChildOrThrow() as ListItemNode;
    expect($getState(item, mark)).toBe('x');
    expect($getState($getListItemHead(item)!, mark)).toBe('');
  });
});

describe("what an item's line carries, set again and cleared", () => {
  const $item = () =>
    (
      $getRoot().getFirstChildOrThrow() as ListNode
    ).getFirstChildOrThrow() as ListItemNode;

  test.each([false, true])(
    'alignment from the head: center, right, left, then none, each kept as without blocks (blocks: %s)',
    blocks => {
      using editor = build({blocks});
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($t('a')),
              $createListItemNode().append($t('b')),
            ),
          );
        $caretIn('a', 1);
      });
      const seen: string[] = [];
      for (const format of ['center', 'right', 'left', ''] as const) {
        editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, format);
        seen.push(editor.read(() => $item().getFormatType()));
      }
      expect(seen).toEqual(['center', 'right', 'left', '']);
      editor.read(() => {
        const head = $item().getFirstChild();
        if (blocks) {
          expect((head as ElementNode).getFormatType()).toBe('');
        }
      });
    },
  );

  test('alignment over a selection of items, set again and cleared', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append($t('a')),
            $createListItemNode().append($t('b')),
          ),
        );
      const [a, b] = $getRoot().getAllTextNodes();
      a.select(0, 0).focus.set(b.getKey(), 1, 'text');
    });
    for (const format of ['right', 'center', ''] as const) {
      editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, format);
      expect(
        editor.read(() =>
          ($getRoot().getFirstChildOrThrow() as ListNode)
            .getChildren()
            .map(item => (item as ListItemNode).getFormatType()),
        ),
      ).toEqual([format, format]);
    }
  });

  test('direction set on the head again: the item takes the latest', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
    });
    for (const dir of ['rtl', 'ltr', 'rtl'] as const) {
      update(editor, () => {
        $getListItemHead($item())!.setDirection(dir);
      });
      expect(editor.read(() => $item().getDirection())).toBe(dir);
    }
  });

  test('NodeState set on the head again: the item takes the latest', () => {
    const mark = createState('blockListItemTestMarkTwice', {
      parse: v => (typeof v === 'string' ? v : ''),
    });
    using editor = build();
    update(editor, () => {
      $installRun();
    });
    for (const value of ['x', 'y']) {
      update(editor, () => {
        $setState($getListItemHead($item())!, mark, value);
      });
      expect(editor.read(() => $getState($item(), mark))).toBe(value);
      expect(
        editor.read(() => $getState($getListItemHead($item())!, mark)),
      ).toBe('');
    }
  });

  test('text format set on an empty head again: the item takes the latest', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($createListItemNode()));
    });
    for (const textFormat of [1, 2, 0]) {
      update(editor, () => {
        $getListItemHead($item())!.setTextFormat(textFormat);
      });
      expect(
        editor.read(() => [
          $item().getTextFormat(),
          $getListItemHead($item())!.getTextFormat(),
        ]),
      ).toEqual([textFormat, textFormat]);
    }
  });
});

describe('INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND', () => {
  const insert = (editor: LexicalEditor) =>
    editor.dispatchCommand(INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND, undefined);

  test.each([0, 3, 7])(
    'after the whole head at offset %i, before the table',
    offset => {
      using editor = build({structure: true});
      update(editor, () => {
        $installRun();
        $caretIn('install', offset);
      });
      expect(insert(editor)).toBe(true);
      expect(editor.read($anchor)).toEqual(['', 0]);
      type(editor, 'then');
      expect(rootShape(editor)).toEqual([
        [
          'list',
          [
            'listitem',
            ['paragraph', 'install'],
            ['paragraph', 'then'],
            TABLE_1X1,
          ],
          ['listitem', ['paragraph', 'run']],
        ],
      ]);
    },
  );

  test('after a later paragraph, including the empty one just inserted', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('one', $p('two'), $p('three'))),
        );
      $caretIn('two', 1);
    });
    expect(insert(editor)).toBe(true);
    expect(editor.read($anchor)).toEqual(['', 0]);
    expect(insert(editor)).toBe(true);
    type(editor, 'new');
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'one'],
          ['paragraph', 'two'],
          ['paragraph'],
          ['paragraph', 'new'],
          ['paragraph', 'three'],
        ],
      ],
    ]);
  });

  test('leaves a selection and its content alone unless the caret is in a direct paragraph', () => {
    using editor = build();
    update(editor, () => {
      const table = $createTableNodeWithDimensions(1, 1, false);
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('install', table, $createHeadingNode('h2').append($t('title'))),
          ),
          $p('outside'),
        );
      table.selectStart();
    });
    const before = rootShape(editor);
    function expectUnhandled() {
      const selection = editor.read($getSelection);
      expect(insert(editor)).toBe(false);
      expect(rootShape(editor)).toEqual(before);
      expect(editor.read(() => $getSelection()!.is(selection))).toBe(true);
    }
    expectUnhandled();
    update(editor, () => $getRoot().getAllTextNodes()[0].select(1, 4));
    expectUnhandled();
    update(editor, () => $caretIn('title', 2));
    expectUnhandled();
    update(editor, () => $caretIn('outside', 0));
    expectUnhandled();
  });

  test('does not act on a command bubbling from a nested editor', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 3);
    });
    const before = rootShape(editor);
    expect(insert(createEditor({parentEditor: editor}))).toBe(false);
    expect(rootShape(editor)).toEqual(before);
    expect(editor.read($anchor)).toEqual(['install', 3]);
  });

  test('is not handled by default lists', () => {
    using editor = build({blocks: false});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append($t('one')),
          ),
        );
      $caretIn('one', 1);
    });
    expect(insert(editor)).toBe(false);
    expect(rootShape(editor)).toEqual([['list', ['listitem', 'one']]]);
    expect(editor.read($anchor)).toEqual(['one', 1]);
  });
});

describe('Enter in an item that holds blocks', () => {
  test('at the end of the head: a new item after the item, which keeps its blocks', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 7);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    type(editor, 'then');
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'install'], TABLE_1X1],
        ['listitem', ['paragraph', 'then']],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
  });

  test('in the middle of the head: the item is split, its blocks after the caret', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 3);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'ins']],
        ['listitem', ['paragraph', 'tall'], TABLE_1X1],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['tall', 0]);
  });

  test('in the middle of the head, the item keeps its key, and the new item before it takes the text', () => {
    using editor = build();
    let key = '';
    update(editor, () => {
      $installRun();
      key = $getRoot()
        .getAllTextNodes()[0]
        .getParentOrThrow()
        .getParentOrThrow()
        .getKey();
      $caretIn('install', 3);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    editor.read(() => {
      const items = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getChildren();
      expect(items[1].getKey()).toBe(key);
    });
  });

  test('RangeSelection.insertParagraph at the end of the head gives a new item, as the command does', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 7);
      ($getSelection() as RangeSelection).insertParagraph();
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'install'], TABLE_1X1],
        ['listitem', ['paragraph']],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
  });

  test('at the start of the head: a new empty item before it', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('run', 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'install'], TABLE_1X1],
        ['listitem', ['paragraph']],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['run', 0]);
  });

  test('in an empty item: leaves the list, as in any list', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('')));
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getLastChildOrThrow() as ListItemNode;
      $getListItemHead(item)!.select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a']]],
      ['paragraph'],
    ]);
  });

  test('in an empty nested item: outdents it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b')));
      $caretIn('b', 1);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a']],
        ['listitem', ['list', ['listitem', ['paragraph', 'b']]]],
        ['listitem', ['paragraph']],
      ],
    ]);
  });

  test('in an item with an empty head and blocks: a new item after it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('', $p('note'))));
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      $getListItemHead(item)!.select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph'], ['paragraph', 'note']],
        ['listitem', ['paragraph']],
      ],
    ]);
  });

  test('in the empty last paragraph of an item: a new item after it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('number').append(
            $li('a', $p('note'), $createParagraphNode()),
            $li('b'),
          ),
        );
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      (item.getLastChildOrThrow() as ElementNode).select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a'], ['paragraph', 'note']],
        ['listitem', ['paragraph']],
        ['listitem', ['paragraph', 'b']],
      ],
    ]);
  });

  test('in a paragraph after the head: splits it, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a', $p('note'))));
      $caretIn('note', 2);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'a'],
          ['paragraph', 'no'],
          ['paragraph', 'te'],
        ],
      ],
    ]);
  });

  test('in a check list: the item before keeps its check, the rest is unchecked', () => {
    using editor = build({check: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('check').append($li('done it')));
      (
        (
          $getRoot().getFirstChildOrThrow() as ListNode
        ).getFirstChildOrThrow() as ListItemNode
      ).setChecked(true);
      $caretIn('done it', 4);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    editor.read(() => {
      const items = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getChildren() as ListItemNode[];
      expect(items.map(i => [i.getTextContent(), i.getChecked()])).toEqual([
        ['done', true],
        [' it', false],
      ]);
    });
  });
});

describe('the boundary between the head and the blocks after it', () => {
  test('Backspace at the start of the paragraph after the head joins it to the head', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('a', $p('note'), $createTableNodeWithDimensions(1, 1, false)),
          ),
        );
      $caretIn('note', 0);
    });
    backspace(editor);
    const [[, item]] = rootShape(editor) as [[string, unknown[]]];
    expect(item.length).toBe(3);
    expect(item[1]).toEqual(['paragraph', 'anote']);
    expect(editor.read($anchor)).toEqual(['anote', 1]);
  });

  test('so does RangeSelection.deleteCharacter', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a', $p('note'))));
      $caretIn('note', 0);
    });
    withDOM(editor, () =>
      update(editor, () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'expected a range selection');
        selection.deleteCharacter(true);
      }),
    );
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'anote']]],
    ]);
  });

  test('Backspace in an empty paragraph after the head removes it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('a', $createParagraphNode())),
        );
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      (item.getLastChildOrThrow() as ElementNode).select(0, 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a']]],
    ]);
    expect(editor.read($anchor)).toEqual(['a', 1]);
  });

  test('Backspace in a paragraph after another block merges them, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('a', $p('one'), $p('two'))),
        );
      $caretIn('two', 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a'], ['paragraph', 'onetwo']]],
    ]);
  });

  test('Delete at the end of the head joins the next paragraph to it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a', $p('note'))));
      $caretIn('a', 1);
    });
    del(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'anote']]],
    ]);
    expect(editor.read($anchor)).toEqual(['anote', 1]);
  });

  test('Delete at the end of the head before a table moves the caret into its first cell', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 7);
    });
    const before = rootShape(editor);
    del(editor);
    expect(rootShape(editor)).toEqual(before);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(
        $findMatchingParent(
          selection.anchor.getNode(),
          n => n.getType() === 'tablecell',
        ),
      ).not.toBe(null);
    });
  });

  test('Delete at the end of the head before an empty paragraph removes it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('a', $createParagraphNode(), $p('b')),
          ),
        );
      $caretIn('a', 1);
    });
    del(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a'], ['paragraph', 'b']]],
    ]);
  });

  test('the Backspace keydown handles the boundary (iOS, where no command follows)', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('label', $p('note'))));
      $caretIn('note', 0);
    });
    const event = new KeyboardEvent('keydown', {
      cancelable: true,
      key: 'Backspace',
    });
    withDOM(editor, () =>
      update(editor, () => {
        editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
      }),
    );
    expect(event.defaultPrevented).toBe(true);
    expect(editor.read($anchor)).toEqual(['labelnote', 5]);
  });
});

describe('joining an item and the block next to its list', () => {
  test('Backspace at the start of a block after a list joins it to the last item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('item')),
          $createHeadingNode('h1').append($t('Heading')),
        );
      $caretIn('Heading', 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'itemHeading']]],
    ]);
    expect(editor.read($anchor)).toEqual(['itemHeading', 4]);
  });

  test('Delete at the end of a block before a list joins the first item to it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($p('para'), $createListNode('bullet').append($li('item')));
      $caretIn('para', 4);
    });
    del(editor);
    expect(rootShape(editor)).toEqual([['paragraph', 'paraitem']]);
    expect(editor.read($anchor)).toEqual(['paraitem', 4]);
  });

  test('Delete at the end of a block before an item made in the same update joins it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $p('para'),
          $createListNode('bullet').append($createListItemNode(), $li('b')),
        );
      $caretIn('para', 4);
      ($getSelection() as RangeSelection).deleteCharacter(false);
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'para'],
      ['list', ['listitem', ['paragraph', 'b']]],
    ]);
  });

  test('Delete at the end of a block before an item with blocks moves the caret to its head', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $p('para'),
          $createListNode('bullet').append($li('item', $p('more'))),
        );
      $caretIn('para', 4);
    });
    const before = rootShape(editor);
    del(editor);
    expect(rootShape(editor)).toEqual(before);
    expect(editor.read($anchor)).toEqual(['item', 0]);
  });

  test('Delete at the end of an item joins the next item to it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b', $p('n'))));
      $caretIn('a', 1);
    });
    del(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'ab'], ['paragraph', 'n']]],
    ]);
  });
});

describe('joins next to an item that holds blocks move no text into its blocks', () => {
  test('Delete at the end of the last block of an item: the next item joins it as blocks', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('a', $p('body')),
            $li('b', $p('n')),
          ),
        );
      $caretIn('body', 4);
    });
    del(editor);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'a'],
          ['paragraph', 'body'],
          ['paragraph', 'b'],
          ['paragraph', 'n'],
        ],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['body', 4]);
  });

  test('Backspace at the start of a paragraph after a list whose last item holds blocks: the caret moves to the item end', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('a', $p('body'))),
          $p('after'),
        );
      $caretIn('after', 0);
    });
    const before = rootShape(editor);
    backspace(editor);
    expect(rootShape(editor)).toEqual(before);
    expect(editor.read($anchor)).toEqual(['body', 4]);
  });

  test('… and an empty paragraph there goes', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('a', $p('body'))),
          $createParagraphNode(),
        );
      ($getRoot().getLastChildOrThrow() as ParagraphNode).select();
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a'], ['paragraph', 'body']]],
    ]);
  });
});

test('inline content an item is given goes into its head, an OverflowNode included', () => {
  using editor = build();
  update(editor, () => {
    $getRoot()
      .clear()
      .append(
        $createListNode('bullet').append(
          $createListItemNode().append(
            $t('abc '),
            $createOverflowNode().append($t('over')),
            $t(' end'),
          ),
        ),
      );
  });
  expect(rootShape(editor)).toEqual([
    ['list', ['listitem', ['paragraph', 'abc ', ['overflow', 'over'], ' end']]],
  ]);
});

describe('list commands from a block after the head', () => {
  test.each([
    ['a caret in the block', false],
    ['a selection over the whole list', true],
  ])('%s: the list changes type, and the item keeps its blocks', (_, all) => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a', $p('a2')), $li('b')));
      if (all) {
        const selection = $getRoot().getAllTextNodes()[0].select(0, 0);
        selection.focus.set(
          $getRoot().getAllTextNodes()[2].getKey(),
          1,
          'text',
        );
      } else {
        $caretIn('a2', 1);
      }
    });
    editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a'], ['paragraph', 'a2']],
        ['listitem', ['paragraph', 'b']],
      ],
    ]);
    expect(
      editor.read(() =>
        ($getRoot().getFirstChildOrThrow() as ListNode).getListType(),
      ),
    ).toBe('number');
  });
});

describe('list commands on an item that holds blocks', () => {
  test('Backspace at the start of the head of an item that holds blocks: the head leaves the list, the item keeps its blocks', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      [
        'list',
        ['listitem', ['paragraph'], TABLE_1X1],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['install', 0]);
  });

  test('… after an item that holds blocks, it joins that item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('a', $p('a2')),
            $li('b', $p('b2')),
          ),
        );
      $caretIn('b', 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'a'],
          ['paragraph', 'a2'],
          ['paragraph', 'b'],
          ['paragraph', 'b2'],
        ],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['b', 0]);
  });

  test('… with an empty head, the caret moves to the end of what comes before', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $p('before'),
          $createListNode('bullet').append(
            $createListItemNode().splice(0, 0, [
              $createParagraphNode(),
              $p('n'),
            ]),
          ),
        );
      (
        (
          (
            $getRoot().getLastChildOrThrow() as ListNode
          ).getFirstChildOrThrow() as ListItemNode
        ).getFirstChildOrThrow() as ParagraphNode
      ).select();
    });
    const before = rootShape(editor);
    backspace(editor);
    expect(rootShape(editor)).toEqual(before);
    expect(editor.read($anchor)).toEqual(['before', 6]);
  });

  test('… at the start of the document, an empty paragraph before the list takes the caret', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().splice(0, 0, [
              $createParagraphNode(),
              $p('n'),
            ]),
          ),
        );
      (
        (
          (
            $getRoot().getFirstChildOrThrow() as ListNode
          ).getFirstChildOrThrow() as ListItemNode
        ).getFirstChildOrThrow() as ParagraphNode
      ).select();
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['paragraph'],
      ['list', ['listitem', ['paragraph'], ['paragraph', 'n']]],
    ]);
    expect(
      editor.read(() => $getRoot().getFirstChildOrThrow().is($anchorNode())),
    ).toBe(true);
  });

  test('Backspace at the start of the head of an item without blocks turns it out of the list, as without blocks', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b'), $li('c')));
      $caretIn('b', 0);
    });
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a']]],
      ['paragraph', 'b'],
      ['list', ['listitem', ['paragraph', 'c']]],
    ]);
  });

  test('Backspace at the start of a nested head outdents the item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b', $p('n'))));
      $caretIn('b', 0);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    backspace(editor);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a']],
        ['listitem', ['paragraph', 'b'], ['paragraph', 'n']],
      ],
    ]);
  });

  test('Tab and Shift+Tab in the head move the item with its blocks', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('first'),
            $li('install', $p('note')),
          ),
        );
      $caretIn('install', 2);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'first']],
        [
          'listitem',
          [
            'list',
            ['listitem', ['paragraph', 'install'], ['paragraph', 'note']],
          ],
        ],
      ],
    ]);
    editor.dispatchCommand(OUTDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'first']],
        ['listitem', ['paragraph', 'install'], ['paragraph', 'note']],
      ],
    ]);
  });

  test('Tab in a block after the head indents that block, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li('first'),
            $li('install', $p('note')),
          ),
        );
      $caretIn('note', 2);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    editor.read(() => {
      const note = $getRoot()
        .getAllTextNodes()
        .find(n => n.getTextContent() === 'note')!
        .getParentOrThrow();
      expect(note.getIndent()).toBe(1);
      expect(note.getParentOrThrow().getIndexWithinParent()).toBe(1);
    });
  });

  test('removing the list: each item its head as a paragraph, its blocks after it', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
    });
    editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      TABLE_1X1,
      ['paragraph', 'run'],
    ]);
  });

  test('removing the list from a block after the head removes it too', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('install', $p('note'))));
      $caretIn('note', 1);
      $removeList();
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      ['paragraph', 'note'],
    ]);
  });

  test('changing the list type keeps the items and their blocks', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
    });
    editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'install'], TABLE_1X1],
        ['listitem', ['paragraph', 'run']],
      ],
    ]);
    expect(
      editor.read(() =>
        ($getRoot().getFirstChildOrThrow() as ListNode).getListType(),
      ),
    ).toBe('number');
  });

  test('making a list of paragraphs makes each one the head of an item, keeping its key', () => {
    using editor = build();
    let key = '';
    update(editor, () => {
      $getRoot().clear().append($p('one'), $p('two'));
      key = $getRoot().getFirstChildOrThrow().getKey();
      const [one, two] = $getRoot().getAllTextNodes();
      const selection = one.select(0, 0);
      selection.focus.set(two.getKey(), 3, 'text');
    });
    editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'one']],
        ['listitem', ['paragraph', 'two']],
      ],
    ]);
    editor.read(() => {
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      expect($getListItemHead(item)!.getKey()).toBe(key);
    });
  });

  test('turning the item into a heading: the heading takes its text, its blocks follow', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      $setBlocksType(selection, () => $createHeadingNode('h2'));
    });
    expect(rootShape(editor)).toEqual([
      ['heading', 'install'],
      TABLE_1X1,
      ['list', ['listitem', ['paragraph', 'run']]],
    ]);
  });

  test('wrapping items in a quote wraps the items, as for items that hold their text', () => {
    const run = (blocks: boolean) => {
      using editor = build({blocks});
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              blocks ? $li('one') : $createListItemNode().append($t('one')),
              blocks ? $li('two') : $createListItemNode().append($t('two')),
            ),
          );
        const [one, two] = $getRoot().getAllTextNodes();
        const selection = one.select(1, 1);
        selection.focus.set(two.getKey(), 1, 'text');
        $wrapNodes(selection, () => $createQuoteNode());
      });
      return editor.read(() =>
        $getRoot()
          .getChildren()
          .map(n => [n.getType(), n.getTextContent()]),
      );
    };
    expect(run(true)).toEqual(run(false));
  });

  test('turning a block after the head into a heading keeps it in the item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('install', $p('note'))));
      $caretIn('note', 1);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      $setBlocksType(selection, () => $createHeadingNode('h2'));
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'install'], ['heading', 'note']]],
    ]);
  });
});

describe('inserting a block from the head', () => {
  test('at the end of the head: after it, with a paragraph for the caret', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a'), $li('b')));
      $caretIn('a', 1);
    });
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {columns: '1', rows: '1'});
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a'], TABLE_1X1, ['paragraph']],
        ['listitem', ['paragraph', 'b']],
      ],
    ]);
  });

  test('in the middle of the head: after it, and the head stays whole', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('abcd')));
      $caretIn('abcd', 2);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createTableNodeWithDimensions(1, 1, false));
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'abcd'], TABLE_1X1, ['paragraph']]],
    ]);
  });

  test('blocks inserted one by one from the same place keep their order', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('ab', $p('note'))));
    });
    update(editor, () => {
      for (const text of ['one', 'two']) {
        $caretIn('ab', 1);
        $insertNodeToNearestRoot($createHeadingNode('h2').append($t(text)));
      }
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'ab'],
          ['heading', 'one'],
          ['heading', 'two'],
          ['paragraph', 'note'],
        ],
      ],
    ]);
  });

  test('at the start of the head: before the item, splitting the list', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($li('a'), $li('head', $p('note'))),
        );
      $caretIn('head', 0);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createHorizontalRuleNode());
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', ['paragraph', 'a']]],
      'horizontalrule',
      ['list', ['listitem', ['paragraph', 'head'], ['paragraph', 'note']]],
    ]);
  });

  test('pasting a table in the middle of the head of an item with blocks: the first paragraph joins the head', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('head tail', $p('note'))));
      $caretIn('head tail', 4);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $p('pasted'),
        $createTableNodeWithDimensions(1, 1, false),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'headpasted tail'],
          TABLE_1X1,
          ['paragraph', 'note'],
        ],
      ],
    ]);
  });

  test('pasting blocks into the head of an item without blocks: all of them after the head, which stays as it is', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('a b')));
      $caretIn('a b', 1);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $p('P'),
        $createTableNodeWithDimensions(1, 1, false),
        $p('Q'),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          ['paragraph', 'a b'],
          ['paragraph', 'P'],
          TABLE_1X1,
          ['paragraph', 'Q'],
        ],
      ],
    ]);
  });

  test('pasting paragraphs alone into a head: new items, as in any list', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($li('head tail')));
      $caretIn('head tail', 4);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([$p('one'), $p('two'), $p('three')]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'headone']],
        ['listitem', ['paragraph', 'two']],
        ['listitem', ['paragraph', 'three tail']],
      ],
    ]);
    expect(editor.read($anchor)).toEqual(['three tail', 5]);
  });
});

describe('the normalization keeps a nested list in an item of its own (D31)', () => {
  test('a list after the head goes into an item of its own after the item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $li(
              'a',
              $createListNode('bullet').append($li('sub')),
              $createHeadingNode('h2').append($t('H')),
            ),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['paragraph', 'a']],
        ['listitem', ['list', ['listitem', ['paragraph', 'sub']]]],
        ['listitem', ['paragraph'], ['heading', 'H']],
      ],
    ]);
  });

  test.each([false, true])(
    'with NodeStructureExtension %s, a block in an item stays in it',
    structure => {
      using editor = build({structure});
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $li('a', $createHeadingNode('h2').append($t('H'))),
            ),
          );
      });
      expect(rootShape(editor)).toEqual([
        ['list', ['listitem', ['paragraph', 'a'], ['heading', 'H']]],
      ]);
      void $isParagraphNode;
      void $isElementNode;
    },
  );
});
