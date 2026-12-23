/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Pastes into a list item's head, and Enter before an inline decorator in
// it, against the same edit on items that hold their text directly.

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  DecoratorNode,
  defineExtension,
  ElementNode,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type RangeSelection,
} from 'lexical';
import {describe, expect, test} from 'vitest';

class InlineImageNode extends DecoratorNode<null> {
  $config() {
    return this.config('test_inline_image', {extends: DecoratorNode});
  }
  isInline(): true {
    return true;
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): false {
    return false;
  }
  decorate(): null {
    return null;
  }
}

function build(blocks: boolean): LexicalEditor & Disposable {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        TableExtension,
        blocks ? ListItemBlocksExtension : ListExtension,
      ],
      name: 'block-list-item-paste',
      nodes: () => [InlineImageNode],
      onError: e => {
        throw e;
      },
    }),
  );
}

const update = (editor: LexicalEditor, fn: () => void) =>
  editor.update(fn, {discrete: true});

/** The tree, an item's lone head shown as the item's own content. */
function shape(node: LexicalNode): unknown {
  if (node instanceof ElementNode) {
    if (node.getType() === 'table') {
      return 'table';
    }
    const children = node.getChildren().map(shape);
    if (node.getType() === 'listitem') {
      const [only] = children;
      return children.length === 1 &&
        Array.isArray(only) &&
        only[0] === 'paragraph'
        ? ['li', ...only.slice(1)]
        : ['li', ...children];
    }
    return [node.getType(), ...children];
  }
  return $isTextNode(node) ? node.getTextContent() : node.getType();
}

const rootShape = (editor: LexicalEditor) =>
  editor.read(() => $getRoot().getChildren().map(shape));

function $selection(): RangeSelection {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    throw new Error('expected a range selection');
  }
  return selection;
}

const anchorOf = (editor: LexicalEditor) =>
  editor.read(() => {
    const {anchor} = $selection();
    return [anchor.getNode().getTextContent(), anchor.offset];
  });

/** An item holding `text`, in either shape. */
function $item(blocks: boolean, text: string, ...more: LexicalNode[]) {
  const item = $createListItemNode();
  return blocks
    ? item.splice(0, 0, [
        $createParagraphNode().append($createTextNode(text)),
        ...more,
      ])
    : item.append($createTextNode(text));
}

describe('a list pasted into an item', () => {
  test.each([0, 1, 2])(
    'at offset %i of the item text: its items become items of the list, as without blocks',
    offset => {
      const run = (blocks: boolean) => {
        using editor = build(blocks);
        update(editor, () => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $item(blocks, 'ab'),
                $item(blocks, 'z'),
              ),
            );
        });
        update(editor, () => {
          $getRoot().getAllTextNodes()[0].select(offset, offset);
          $selection().insertNodes([
            $createListNode('bullet').append(
              $item(blocks, 'X'),
              $item(blocks, 'Y'),
            ),
          ]);
        });
        return [rootShape(editor), anchorOf(editor)];
      };
      expect(run(true)).toEqual(run(false));
    },
  );

  test.each([
    [
      0,
      [
        ['li', 'x'],
        ['li', ['list', ['li', 'n']]],
        ['li', 'abcd'],
      ],
      ['abcd', 0],
    ],
    [
      2,
      [
        ['li', 'ab'],
        ['li', 'x'],
        ['li', ['list', ['li', 'n']]],
        ['li', 'cd'],
      ],
      ['cd', 0],
    ],
  ] as const)(
    'a list whose last item only nests a list, at offset %i: the item keeps the text after the caret',
    (offset, items, anchor) => {
      using editor = build(true);
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item(true, 'abcd'),
              $item(true, 'next'),
            ),
          );
      });
      update(editor, () => {
        $getRoot().getAllTextNodes()[0].select(offset, offset);
        $selection().insertNodes([
          $createListNode('bullet').append(
            $item(true, 'x'),
            $createListItemNode().append(
              $createListNode('bullet').append($item(true, 'n')),
            ),
          ),
        ]);
      });
      expect(rootShape(editor)).toEqual([['list', ...items, ['li', 'next']]]);
      expect(anchorOf(editor)).toEqual(anchor);
    },
  );

  test.each([0, 1])(
    'into a nested item at offset %i: the items stay at its depth, as without blocks',
    offset => {
      const run = (blocks: boolean) => {
        using editor = build(blocks);
        update(editor, () => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $item(blocks, 'top'),
                $createListItemNode().append(
                  $createListNode('bullet').append($item(blocks, 'ab')),
                ),
              ),
            );
        });
        update(editor, () => {
          $getRoot().getAllTextNodes()[1].select(offset, offset);
          $selection().insertNodes([
            $createListNode('bullet').append($item(blocks, 'X')),
          ]);
        });
        return [rootShape(editor), anchorOf(editor)];
      };
      expect(run(true)).toEqual(run(false));
    },
  );

  test('at the end of the item text, the item keeps its text and key, the pasted items after it', () => {
    using editor = build(true);
    let key = '';
    update(editor, () => {
      const item = $item(true, 'xy');
      key = item.getKey();
      $getRoot().clear().append($createListNode('bullet').append(item));
      $getRoot().getAllTextNodes()[0].select(2, 2);
      $selection().insertNodes([
        $createListNode('bullet').append($item(true, 'L1'), $item(true, 'L2')),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['li', 'xy'], ['li', 'L1'], ['li', 'L2']],
    ]);
    expect(
      editor.read(() =>
        ($getRoot().getFirstChildOrThrow() as ElementNode)
          .getFirstChildOrThrow()
          .getKey(),
      ),
    ).toBe(key);
    expect(anchorOf(editor)).toEqual(['L2', 2]);
  });

  test('the item keeps its blocks and the text after the caret, which the last pasted item joins', () => {
    using editor = build(true);
    let key = '';
    update(editor, () => {
      const item = $item(
        true,
        'ab',
        $createParagraphNode().append($createTextNode('n')),
      );
      key = item.getKey();
      $getRoot().clear().append($createListNode('bullet').append(item));
      $getRoot().getAllTextNodes()[0].select(1, 1);
      $selection().insertNodes([
        $createListNode('bullet').append($item(true, 'X')),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['li', 'a'], ['li', ['paragraph', 'Xb'], ['paragraph', 'n']]],
    ]);
    expect(
      editor.read(() =>
        ($getRoot().getFirstChildOrThrow() as ElementNode)
          .getLastChildOrThrow()
          .getKey(),
      ),
    ).toBe(key);
    expect(anchorOf(editor)).toEqual(['Xb', 1]);
  });
});

describe('blocks pasted at the start of an item text', () => {
  test.each<[string, () => LexicalNode[], boolean]>([
    [
      'a heading and a paragraph',
      () => [
        $createHeadingNode('h1').append($createTextNode('H')),
        $createParagraphNode().append($createTextNode('b')),
      ],
      false,
    ],
    [
      'a paragraph and a table',
      () => [
        $createParagraphNode().append($createTextNode('P')),
        $createTableNodeWithDimensions(1, 1, false),
      ],
      false,
    ],
    [
      'a table, into an item that holds a block',
      () => [$createTableNodeWithDimensions(1, 1, false)],
      true,
    ],
  ])(
    '%s: go before the list, the caret staying in the item',
    (_, make, more) => {
      using editor = build(true);
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              more
                ? $item(
                    true,
                    'x',
                    $createParagraphNode().append($createTextNode('note')),
                  )
                : $item(true, 'x'),
            ),
          );
      });
      update(editor, () => {
        $getRoot().getAllTextNodes()[0].select(0, 0);
        $selection().insertNodes(make());
      });
      const shapes = rootShape(editor) as unknown[];
      expect(shapes[shapes.length - 1]).toEqual([
        'list',
        more ? ['li', ['paragraph', 'x'], ['paragraph', 'note']] : ['li', 'x'],
      ]);
      expect(
        shapes.slice(0, -1).map(node => (node as unknown[] | string)[0]),
      ).not.toContain('list');
      expect(anchorOf(editor)).toEqual(['x', 0]);
    },
  );

  test('into an empty item, a heading and a paragraph go into the item, after its head', () => {
    using editor = build(true);
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(true, 'a'),
            $createListItemNode(),
            $item(true, 'z'),
          ),
        );
    });
    update(editor, () => {
      const empty = (
        $getRoot().getFirstChildOrThrow() as ElementNode
      ).getChildAtIndex(1) as ElementNode;
      (empty.getFirstChildOrThrow() as ElementNode).select();
      $selection().insertNodes([
        $createHeadingNode('h2').append($createTextNode('H')),
        $createParagraphNode().append($createTextNode('p')),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['li', 'a'],
        ['li', ['paragraph'], ['heading', 'H'], ['paragraph', 'p']],
        ['li', 'z'],
      ],
    ]);
    expect(anchorOf(editor)).toEqual(['p', 1]);
  });

  test('two paragraphs: the first joins the item text, the second is a new item, as without blocks', () => {
    using editor = build(true);
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item(true, 'x')));
      $getRoot().getAllTextNodes()[0].select(0, 0);
      $selection().insertNodes([
        $createParagraphNode().append($createTextNode('P')),
        $createParagraphNode().append($createTextNode('Q')),
      ]);
    });
    expect(rootShape(editor)).toEqual([['list', ['li', 'P'], ['li', 'Qx']]]);
    expect(anchorOf(editor)).toEqual(['Qx', 1]);
  });
});

test('Enter before an inline decorator at the start of an item text gives an empty item before it, as without blocks', () => {
  const run = (blocks: boolean) => {
    using editor = build(blocks);
    update(editor, () => {
      const item = $createListItemNode();
      const image = new InlineImageNode();
      if (blocks) {
        item.append($createParagraphNode().append(image));
      } else {
        item.append(image);
      }
      $getRoot().clear().append($createListNode('bullet').append(item));
      image.selectPrevious();
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    return rootShape(editor);
  };
  expect(run(true)).toEqual(run(false));
  expect(run(true)).toEqual([['list', ['li'], ['li', 'test_inline_image']]]);
});

describe('deleting a range that ends in an item text', () => {
  test.each([
    ['one', 1, 'three', 2],
    ['one', 3, 'two', 0],
    ['two', 1, 'three', 2],
    ['two', 1, 'after', 2],
    ['one', 1, 'after', 2],
  ] as const)(
    'from %s:%i to %s:%i joins the ends, as without blocks',
    (anchorText, anchorOffset, focusText, focusOffset) => {
      const run = (blocks: boolean) => {
        using editor = build(blocks);
        update(editor, () => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append($createTextNode('one')),
              $createListNode('bullet').append(
                $item(blocks, 'two'),
                $item(blocks, 'three'),
              ),
              $createParagraphNode().append($createTextNode('after')),
            );
        });
        update(editor, () => {
          const texts = $getRoot().getAllTextNodes();
          const anchor = texts.find(t => t.getTextContent() === anchorText)!;
          const focus = texts.find(t => t.getTextContent() === focusText)!;
          const selection = anchor.select(anchorOffset, anchorOffset);
          selection.focus.set(focus.getKey(), focusOffset, 'text');
          selection.removeText();
        });
        return rootShape(editor);
      };
      expect(run(true)).toEqual(run(false));
    },
  );

  test('into the text of an item that holds blocks: the rest of its text stays in it', () => {
    using editor = build(true);
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(true, 'two'),
            $item(
              true,
              'three',
              $createParagraphNode().append($createTextNode('note')),
            ),
          ),
        );
      const texts = $getRoot().getAllTextNodes();
      const selection = texts[0].select(1, 1);
      selection.focus.set(texts[1].getKey(), 2, 'text');
      selection.removeText();
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['li', 't'],
        ['li', ['paragraph', 'ree'], ['paragraph', 'note']],
      ],
    ]);
  });

  test('into a block of an item whose text it removes: the block stays in the item, under an empty head', () => {
    using editor = build(true);
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(
              true,
              'ab',
              $createParagraphNode().append($createTextNode('xy')),
            ),
            $item(
              true,
              'cd',
              $createParagraphNode().append($createTextNode('ef')),
            ),
          ),
        );
      const texts = $getRoot().getAllTextNodes();
      const selection = texts[0].select(1, 1);
      selection.focus.set(texts[3].getKey(), 1, 'text');
      selection.removeText();
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['li', 'a'], ['li', ['paragraph'], ['paragraph', 'f']]],
    ]);
  });

  test('from a paragraph into the text of an item that holds blocks: the rest of the item text stays in the item', () => {
    using editor = build(true);
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('one')),
          $createListNode('bullet').append(
            $item(
              true,
              'three',
              $createParagraphNode().append($createTextNode('note')),
            ),
          ),
        );
      const texts = $getRoot().getAllTextNodes();
      const selection = texts[0].select(1, 1);
      selection.focus.set(texts[1].getKey(), 2, 'text');
      selection.removeText();
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'o'],
      ['list', ['li', ['paragraph', 'ree'], ['paragraph', 'note']]],
    ]);
  });
});
