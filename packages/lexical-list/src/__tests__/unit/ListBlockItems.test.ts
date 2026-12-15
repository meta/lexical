/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createCodeNode, CodeNode} from '@lexical/code-core';
import {
  buildEditorFromExtensions,
  configExtension,
  getExtensionDependencyFromEditor,
  NodeStructureExtension,
} from '@lexical/extension';
import {$generateHtmlFromNodes, DOMImportExtension} from '@lexical/html';
import {
  $createListItemNode,
  $createListNode,
  $isBlockListItem,
  $isListItemNode,
  $isListNode,
  ListExtension,
  type ListItemNode,
  type ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getSelection,
  $getSlot,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  $setSlot,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  INDENT_CONTENT_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  OUTDENT_CONTENT_COMMAND,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {findCheckListItemSibling} from '../../checkList';
import {$handleIndent, $handleOutdent} from '../../formatList';

function buildEditor(blockItemTypes: readonly string[]) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(ListExtension, {blockItemTypes}),
        TableExtension,
        NodeStructureExtension,
      ],
      name: 'list-block-items',
      nodes: [CodeNode],
      onError: e => {
        throw e;
      },
    }),
  );
}

/** Lists as `{listType: items}`, items as arrays of their children's types
 *  or text. */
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

function shape(editor: LexicalEditor): unknown {
  return editor.read(() => $getRoot().getChildren().map($shape));
}

function $item(text: string): ListItemNode {
  return $createListItemNode().append($createTextNode(text));
}

/** An item holding `text` and then a 2×2 table, as Markdown writes one. */
function $itemWithTable(text: string): ListItemNode {
  return $createListItemNode().append(
    $createParagraphNode().append($createTextNode(text)),
    $createTableNodeWithDimensions(2, 2, false),
  );
}

describe('list block items', () => {
  test('a table in an item becomes a block item after it, in the same list', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([{number: [['one'], ['table'], ['two']]}]);
    editor.read(() => {
      const list = $getRoot().getFirstChildOrThrow();
      if (!$isListNode(list)) {
        throw new Error('expected a list');
      }
      const items = list.getChildren() as ListItemNode[];
      expect(items.map(item => $isBlockListItem(item))).toEqual([
        false,
        true,
        false,
      ]);
      // The block item takes no number: "two" is 2.
      expect(items.map(item => item.getValue())).toEqual([1, 2, 2]);
    });
  });

  test('a code block alone in an item stays there', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('one'),
              $createListItemNode().append($createCodeNode()),
            ),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([{bullet: [['one'], ['code']]}]);
  });

  test('without blockItemTypes, a table is lifted out of the list as before', () => {
    const editor = buildEditor([]);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {number: [['one']]},
      'table',
      {number: [['two']]},
    ]);
  });

  test('a type not named is lifted out', () => {
    const editor = buildEditor(['code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('bullet').append($itemWithTable('one')));
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([{bullet: [['one']]}, 'table']);
  });

  test('a block item gets the nested item class, like a nested list wrapper', () => {
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(ListExtension, {blockItemTypes: ['table']}),
          TableExtension,
          NodeStructureExtension,
        ],
        name: 'list-block-items-dom',
        onError: e => {
          throw e;
        },
        theme: {list: {listitem: 'li', nested: {listitem: 'nested'}}},
      }),
    );
    const root = document.createElement('div');
    editor.setRootElement(root);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('number').append($itemWithTable('one')));
      },
      {discrete: true},
    );
    expect(
      Array.from(root.querySelectorAll('li')).map(li => li.className),
    ).toEqual(['li', 'li nested']);
    editor.setRootElement(null);
  });
});

describe('editing around a block item', () => {
  function $setup() {
    $getRoot()
      .clear()
      .append(
        $createListNode('number').append($itemWithTable('one'), $item('two')),
      );
  }

  test('Backspace at the start of the item after a block item', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update($setup, {discrete: true});
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        (list.getLastChildOrThrow() as ListItemNode).selectStart();
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    // As after any item: the last item becomes a paragraph after the list,
    // and the block item stays with the item it belongs to.
    expect(shape(editor)).toEqual([
      {number: [['one'], ['table']]},
      'paragraph',
    ]);
  });

  test('Enter at the end of the item before a block item', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update($setup, {discrete: true});
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        const one = list.getFirstChildOrThrow() as ListItemNode;
        one.selectEnd();
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          throw new Error('expected a range selection');
        }
        selection.insertParagraph();
      },
      {discrete: true},
    );
    // As before a nested list's wrapper item: the new item goes before the
    // block item, which then belongs to it.
    expect(shape(editor)).toEqual([
      {number: [['one'], [], ['table'], ['two']]},
    ]);
  });
});

describe('numbering when an item stops being a block item', () => {
  test('removing the block renumbers the items after it', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    const $values = () =>
      ($getRoot().getFirstChildOrThrow() as ListNode)
        .getChildren()
        .map(item => (item as ListItemNode).getValue());
    expect(editor.read($values)).toEqual([1, 2, 2]);
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        (list.getChildAtIndex(1) as ListItemNode)
          .getFirstChildOrThrow()
          .remove();
      },
      {discrete: true},
    );
    // The emptied item is an item again, with a number: "two" is 3.
    expect(editor.read($values)).toEqual([1, 2, 3]);
  });
});

describe('block items in HTML', () => {
  test('a block item is written inside the item before it, and read back', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    const html = editor.read(() => $generateHtmlFromNodes(editor));
    const dom = new DOMParser().parseFromString(html, 'text/html');
    // Two <li>s: the table is inside the first.
    expect(dom.querySelectorAll('li').length).toBe(2);
    expect(dom.querySelector('li > table')).not.toBeNull();
    const reader = buildEditor(['table', 'code']);
    reader.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...getExtensionDependencyFromEditor(
              $getEditor(),
              DOMImportExtension,
            ).output.$generateNodesFromDOM(dom),
          );
      },
      {discrete: true},
    );
    expect(shape(reader)).toEqual([{number: [['one'], ['table'], ['two']]}]);
  });
});

describe('block items, review cases', () => {
  test('HTML import keeps the order of text around a block in one <li>', () => {
    const editor = buildEditor(['table', 'code']);
    const dom = new DOMParser().parseFromString(
      '<ol><li><p>intro</p><table><tbody><tr><td>x</td></tr></tbody></table><p>outro</p></li></ol>',
      'text/html',
    );
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...getExtensionDependencyFromEditor(
              $getEditor(),
              DOMImportExtension,
            ).output.$generateNodesFromDOM(dom),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {number: [['intro'], ['table'], ['outro']]},
    ]);
  });

  test('a block item in a check list has no checkbox', () => {
    const editor = buildEditor(['table', 'code']);
    const root = document.createElement('div');
    editor.setRootElement(root);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('check').append($itemWithTable('one')));
      },
      {discrete: true},
    );
    expect(
      Array.from(root.querySelectorAll('li')).map(li =>
        li.getAttribute('role'),
      ),
    ).toEqual(['checkbox', null]);
    editor.setRootElement(null);
  });

  test('indenting an item moves its block items with it', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('zero'),
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        $handleIndent(list.getChildAtIndex(1) as ListItemNode);
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], [{bullet: [['one'], ['table']]}], ['two']]},
    ]);
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        const inner = (
          list.getChildAtIndex(1) as ListItemNode
        ).getFirstChildOrThrow() as ListNode;
        $handleOutdent(inner.getFirstChildOrThrow() as ListItemNode);
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], ['one'], ['table'], ['two']]},
    ]);
  });
});

describe('a block item after a nested list', () => {
  test('keeps the item before the nested list as its owner', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('a'),
              $createListItemNode().append(
                $createListNode('bullet').append($item('b')),
              ),
              $createListItemNode().append(
                $createCodeNode().append($createTextNode('x')),
              ),
              $item('c'),
            ),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {bullet: [['a'], [{bullet: [['b']]}], ['code'], ['c']]},
    ]);
  });

  function $nested() {
    $getRoot()
      .clear()
      .append(
        $createListNode('bullet').append(
          $item('a'),
          $createListItemNode().append(
            $createListNode('bullet').append($item('b')),
          ),
          $createListItemNode().append(
            $createCodeNode().append($createTextNode('x')),
          ),
          $item('c'),
        ),
      );
  }

  test('Backspace at the start of its owner keeps it after the nested list', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update($nested, {discrete: true});
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        (list.getFirstChildOrThrow() as ListItemNode).selectStart();
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    // `a` is a paragraph; the code block keeps its place after `b`, owned by
    // an empty item, so the order and the numbers are what they were.
    expect(shape(editor)).toEqual([
      'paragraph',
      {bullet: [[{bullet: [['b']]}], [], ['code'], ['c']]},
    ]);
  });

  test('removing the nested item it follows keeps it in place', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('a'),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $item('b'),
                  $createListItemNode().append(
                    $createListNode('bullet').append($item('y')),
                  ),
                  $createListItemNode().append(
                    $createCodeNode().append($createTextNode('x')),
                  ),
                  $item('d'),
                ),
              ),
              $item('e'),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const b = $getRoot()
          .getAllTextNodes()
          .find(t => t.getTextContent() === 'b')!;
        b.getParentOrThrow().remove();
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {
        bullet: [
          ['a'],
          [{bullet: [[{bullet: [['y']]}], [], ['code'], ['d']]}],
          ['e'],
        ],
      },
    ]);
  });
});

describe('a block item in a list that is a named slot', () => {
  test('removing the item before it gives it an empty owner', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        const host = $createParagraphNode();
        $getRoot().clear().append(host);
        $setSlot(
          host,
          'items',
          $createListNode('number').append(
            $item('one'),
            $createListItemNode().append(
              $createCodeNode().append($createTextNode('x')),
            ),
            $item('two'),
          ),
        );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const host = $getRoot().getFirstChildOrThrow();
        const list = $getSlot(host, 'items') as ListNode;
        list.getFirstChildOrThrow().remove();
      },
      {discrete: true},
    );
    expect(
      editor.read(() => {
        const host = $getRoot().getFirstChildOrThrow();
        return $shape($getSlot(host, 'items') as ListNode);
      }),
    ).toEqual({number: [[], ['code'], ['two']]});
  });
});

describe('$isBlockListItem outside an active editor', () => {
  test('is false in a bare editorState.read, and true in editor.read', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createListNode('number').append($itemWithTable('one')));
      },
      {discrete: true},
    );
    const $kinds = () =>
      ($getRoot().getFirstChildOrThrow() as ListNode)
        .getChildren()
        .map(item => $isBlockListItem(item));
    expect(editor.getEditorState().read($kinds)).toEqual([false, false]);
    expect(editor.read($kinds)).toEqual([false, true]);
  });
});

describe('a block item always has an item before it', () => {
  /** `1. one` / `2.` (empty) with a code block / `3. three`, as imported. */
  function $setup() {
    $getRoot()
      .clear()
      .append(
        $createListNode('number').append(
          $item('one'),
          $createListItemNode(),
          $createListItemNode().append(
            $createCodeNode().append($createTextNode('x')),
          ),
          $item('three'),
        ),
      );
  }

  function $selectEmptyItem() {
    const list = $getRoot().getFirstChildOrThrow() as ListNode;
    (list.getChildAtIndex(1) as ListItemNode).select();
  }

  test('Backspace in the empty item takes the block out of the list with it', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update($setup, {discrete: true});
    editor.update($selectEmptyItem, {discrete: true});
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    // As Backspace in any empty item: it becomes a paragraph between two
    // lists, and the block it owned goes with it.
    expect(shape(editor)).toEqual([
      {number: [['one']]},
      'paragraph',
      'code',
      {number: [['three']]},
    ]);
  });

  test('Enter in the empty item takes the block out of the list with it', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update($setup, {discrete: true});
    editor.update($selectEmptyItem, {discrete: true});
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(shape(editor)).toEqual([
      {number: [['one']]},
      'paragraph',
      'code',
      {number: [['three']]},
    ]);
  });

  test('Backspace at the start of a first item that owns a block', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        (list.getFirstChildOrThrow() as ListItemNode).selectStart();
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(shape(editor)).toEqual(['paragraph', 'table', {number: [['two']]}]);
  });

  test('removing the list keeps the block as a block, not inside a paragraph', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $itemWithTable('one'),
              $item('two'),
            ),
          );
        $getRoot().selectStart();
      },
      {discrete: true},
    );
    editor.update(() => $getRoot().select(0, $getRoot().getChildrenSize()), {
      discrete: true,
    });
    editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    expect(shape(editor)).toEqual(['paragraph', 'table', 'paragraph']);
  });
});

describe('block items, fifth review', () => {
  test('an <li> holding only a block keeps its number', () => {
    const editor = buildEditor(['table', 'code']);
    const dom = new DOMParser().parseFromString(
      '<ol><li>one</li><li><table><tbody><tr><td>x</td></tr></tbody></table></li><li>three</li></ol>',
      'text/html',
    );
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...getExtensionDependencyFromEditor(
              $getEditor(),
              DOMImportExtension,
            ).output.$generateNodesFromDOM(dom),
          );
      },
      {discrete: true},
    );
    expect(shape(editor)).toEqual([
      {number: [['one'], [], ['table'], ['three']]},
    ]);
  });

  test('indenting keeps a selection that ends in a block item', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('zero'),
              $item('one'),
              $createListItemNode().append(
                $createCodeNode().append($createTextNode('code')),
              ),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const texts = $getRoot().getAllTextNodes();
        const one = texts.find(t => t.getTextContent() === 'one')!;
        const code = texts.find(t => t.getTextContent() === 'code')!;
        const selection = $createRangeSelection();
        selection.anchor.set(one.getKey(), 1, 'text');
        selection.focus.set(code.getKey(), 2, 'text');
        $setSelection(selection);
      },
      {discrete: true},
    );
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], [{bullet: [['one'], ['code']]}]]},
    ]);
    editor.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        throw new Error('expected a range selection');
      }
      expect(selection.focus.getNode().getTextContent()).toBe('code');
      expect(selection.focus.offset).toBe(2);
    });
  });
});

describe('block items, third review', () => {
  test('outdenting a range through a block item at depth 2 keeps it with its item', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('a'),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $item('b'),
                  $createListItemNode().append(
                    $createListNode('bullet').append(
                      $itemWithTable('one'),
                      $item('two'),
                    ),
                  ),
                ),
              ),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const texts = $getRoot()
          .getAllTextNodes()
          .filter(t => ['one', 'two'].includes(t.getTextContent()));
        const selection = $createRangeSelection();
        selection.anchor.set(texts[0].getKey(), 0, 'text');
        selection.focus.set(texts[1].getKey(), 1, 'text');
        $setSelection(selection);
      },
      {discrete: true},
    );
    editor.dispatchCommand(OUTDENT_CONTENT_COMMAND, undefined);
    expect(shape(editor)).toEqual([
      {
        bullet: [['a'], [{bullet: [['b'], ['one'], ['table'], ['two']]}]],
      },
    ]);
  });

  test('without blockItemTypes, a number code set is kept', () => {
    const editor = buildEditor([]);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $item('a'),
              $item('b'),
              $item('c'),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        (list.getFirstChildOrThrow() as ListItemNode).setValue(2);
      },
      {discrete: true},
    );
    expect(
      editor.read(() =>
        ($getRoot().getFirstChildOrThrow() as ListNode)
          .getChildren()
          .map(item => (item as ListItemNode).getValue()),
      ),
    ).toEqual([2, 2, 3]);
  });
});

describe('block items, second review', () => {
  test('indenting a range through a block item nests it once', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item('zero'),
              $itemWithTable('one'),
              $item('two'),
            ),
          );
      },
      {discrete: true},
    );
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow() as ListNode;
        const one = (list.getChildAtIndex(1) as ListItemNode).getFirstChild();
        const two = (list.getChildAtIndex(3) as ListItemNode).getFirstChild();
        if (!$isTextNode(one) || !$isTextNode(two)) {
          throw new Error('expected text');
        }
        const selection = $createRangeSelection();
        selection.anchor.set(one.getKey(), 0, 'text');
        selection.focus.set(two.getKey(), 1, 'text');
        $setSelection(selection);
      },
      {discrete: true},
    );
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], [{bullet: [['one'], ['table'], ['two']]}]]},
    ]);
  });

  test('an <li> that opens with a block keeps its number with an empty item', () => {
    const editor = buildEditor(['table', 'code']);
    const dom = new DOMParser().parseFromString(
      '<ol><li><table><tbody><tr><td>x</td></tr></tbody></table><p>outro</p></li><li>two</li></ol>',
      'text/html',
    );
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            ...getExtensionDependencyFromEditor(
              $getEditor(),
              DOMImportExtension,
            ).output.$generateNodesFromDOM(dom),
          );
      },
      {discrete: true},
    );
    // The empty item keeps the <li>'s number; the table belongs to it.
    expect(shape(editor)).toEqual([
      {number: [[], ['table'], ['outro'], ['two']]},
    ]);
  });

  test('the checklist arrow keys step past a block item that ends a nested list', () => {
    const editor = buildEditor(['table', 'code']);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('check').append(
              $item('a'),
              $createListItemNode().append(
                $createListNode('check').append(
                  $item('b'),
                  $createListItemNode().append($createCodeNode()),
                ),
              ),
              $item('d'),
            ),
          );
      },
      {discrete: true},
    );
    editor.read(() => {
      const list = $getRoot().getFirstChildOrThrow() as ListNode;
      const inner = (
        list.getChildAtIndex(1) as ListItemNode
      ).getFirstChildOrThrow() as ListNode;
      const b = inner.getFirstChildOrThrow() as ListItemNode;
      const d = list.getLastChildOrThrow() as ListItemNode;
      expect(findCheckListItemSibling(b, false)?.getTextContent()).toBe('d');
      expect(findCheckListItemSibling(d, true)?.getTextContent()).toBe('b');
    });
  });
});
