/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  buildEditorFromExtensions,
  configExtension,
  defineExtension,
  NestedEditorExtension,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  $isListNode,
  ListExtension,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_NORMAL,
  DELETE_CHARACTER_COMMAND,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type PointType,
  UNDO_COMMAND,
} from 'lexical';
import {
  $createTestDecoratorNode,
  TestDecoratorNode,
} from 'lexical/src/__tests__/utils';
import {assert, describe, expect, test} from 'vitest';

const testExtension = defineExtension({
  dependencies: [
    configExtension(HistoryExtension, {delay: 0}),
    LinkExtension,
    ListExtension,
    RichTextExtension,
  ],
  name: '[root]',
  nodes: [TestDecoratorNode],
});

// Each setup builds the document and puts a collapsed caret where Backspace
// is pressed.
const LIST_CASES: {
  name: string;
  $setup: () => void;
  rootTypes: string[];
}[] = [
  {
    $setup: () => {
      const text = $createTextNode('cd');
      const second = $createListItemNode().append(text);
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('ab')),
          second,
        ),
      );
      text.select(0, 0);
    },
    name: 'second item',
    rootTypes: ['list', 'paragraph'],
  },
  {
    $setup: () => {
      const text = $createTextNode('cd');
      const second = $createListItemNode().append(text);
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('x')),
          $createListItemNode().append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
              second,
            ),
          ),
        ),
      );
      text.select(0, 0);
    },
    name: 'second item of a nested list',
    rootTypes: ['list'],
  },
  {
    $setup: () => {
      const text = $createTextNode('ab');
      const first = $createListItemNode().append(text);
      $getRoot().append(
        $createParagraphNode().append($createTextNode('p')),
        $createListNode('number').append(
          first,
          $createListItemNode().append($createTextNode('cd')),
        ),
      );
      text.select(0, 0);
    },
    name: 'first item after a paragraph',
    rootTypes: ['paragraph', 'paragraph', 'list'],
  },
  {
    $setup: () => {
      const empty = $createListItemNode();
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('ab')),
          empty,
          $createListItemNode().append($createTextNode('ef')),
        ),
      );
      empty.select(0, 0);
    },
    name: 'empty middle item',
    rootTypes: ['list', 'paragraph', 'list'],
  },
  {
    $setup: () => {
      const empty = $createListItemNode();
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('ab')),
          empty,
        ),
      );
      empty.select(0, 0);
    },
    name: 'empty last item',
    rootTypes: ['list', 'paragraph'],
  },
  {
    $setup: () => {
      const text = $createTextNode('cd');
      const link = $createLinkNode('https://lexical.dev').append(text);
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('ab')),
          $createListItemNode().append(link),
        ),
      );
      text.select(0, 0);
    },
    name: 'item that starts with a link',
    rootTypes: ['list', 'paragraph'],
  },
  {
    $setup: () => {
      const text = $createTextNode('cd');
      const checked = $createListItemNode(true).append(text);
      $getRoot().append(
        $createListNode('check').append(
          $createListItemNode(false).append($createTextNode('ab')),
          checked,
        ),
      );
      text.select(0, 0);
    },
    name: 'checked check list item',
    rootTypes: ['list', 'paragraph'],
  },
  {
    $setup: () => {
      const text = $createTextNode('ab');
      const first = $createListItemNode().append(text);
      $getRoot().append(
        $createTestDecoratorNode().setIsInline(false),
        $createListNode('bullet').append(
          first,
          $createListItemNode().append($createTextNode('cd')),
        ),
      );
      text.select(0, 0);
    },
    name: 'first item after a block decorator',
    rootTypes: ['test_decorator', 'paragraph', 'list'],
  },
];

function $clearAndSetup($setup: () => void) {
  $getRoot().clear();
  $setup();
}

function deleteBackward(
  editor: LexicalEditor,
  $setup: () => void,
  path: 'Backspace' | 'DELETE_CHARACTER_COMMAND',
): string {
  editor.update(() => $clearAndSetup($setup), {discrete: true});
  if (path === 'Backspace') {
    editor.dispatchCommand(
      KEY_BACKSPACE_COMMAND,
      new KeyboardEvent('keydown', {cancelable: true, key: 'Backspace'}),
    );
  } else {
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
  }
  // editor.read() commits the update the command started before reading.
  return editor.read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    return JSON.stringify({
      anchor: $describePoint(selection.anchor),
      focus: $describePoint(selection.focus),
      state: editor.getEditorState().toJSON(),
    });
  });
}

// Node keys differ between runs, so a point is described by the child indices
// that lead to its node from the root.
function $describePoint(point: PointType): string {
  const indices: number[] = [];
  for (
    let node: LexicalNode = point.getNode(), parent = node.getParent();
    parent !== null;
    node = parent, parent = node.getParent()
  ) {
    indices.unshift(node.getIndexWithinParent());
  }
  return `${indices.join('.')} ${point.type} ${point.offset}`;
}

function rootTypes(editor: LexicalEditor): string[] {
  return editor.read(() =>
    $getRoot()
      .getChildren()
      .map(child => child.getType()),
  );
}

describe('Deleting backward at the start of a list item', () => {
  test.for(LIST_CASES)(
    '$name: DELETE_CHARACTER_COMMAND gives the Backspace result',
    ({$setup, rootTypes: expectedTypes}) => {
      using editor = buildEditorFromExtensions(testExtension);
      const fromKey = deleteBackward(editor, $setup, 'Backspace');
      const keyTypes = rootTypes(editor);
      const fromCommand = deleteBackward(
        editor,
        $setup,
        'DELETE_CHARACTER_COMMAND',
      );
      expect(rootTypes(editor)).toEqual(expectedTypes);
      expect(keyTypes).toEqual(expectedTypes);
      expect(fromCommand).toBe(fromKey);
    },
  );

  test('a LOW DELETE_CHARACTER_COMMAND handler that deletes does not merge the item', () => {
    // useCharacterLimit registers a handler like this one. Registering it
    // before ListExtension puts it ahead of any later LOW handler.
    const deletingLowHandler = defineExtension({
      name: 'deleting-low-handler',
      register: editor =>
        editor.registerCommand(
          DELETE_CHARACTER_COMMAND,
          isBackward => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection)) {
              return false;
            }
            selection.deleteCharacter(isBackward);
            return true;
          },
          COMMAND_PRIORITY_LOW,
        ),
    });
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [deletingLowHandler, testExtension],
        name: 'with-deleting-low-handler',
      }),
    );
    const {$setup} = LIST_CASES[0];
    const fromKey = deleteBackward(editor, $setup, 'Backspace');
    const fromCommand = deleteBackward(
      editor,
      $setup,
      'DELETE_CHARACTER_COMMAND',
    );
    expect(rootTypes(editor)).toEqual(['list', 'paragraph']);
    expect(fromCommand).toBe(fromKey);
  });

  test('one undo restores the list', () => {
    using editor = buildEditorFromExtensions(testExtension);
    const {$setup} = LIST_CASES[0];
    deleteBackward(editor, $setup, 'DELETE_CHARACTER_COMMAND');
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('ab\n\ncd');
  });

  test('forward deletion at the end of an item still merges the next item', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const first = $createListItemNode().append($createTextNode('ab'));
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              first,
              $createListItemNode().append($createTextNode('cd')),
            ),
          );
        first.selectEnd();
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('abcd');
  });

  test('forward deletion in an empty item merges the next item into it', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const empty = $createListItemNode();
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
              empty,
              $createListItemNode().append($createTextNode('ef')),
            ),
          );
        empty.select(0, 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('ab\n\nef');
  });

  test('a selection that is not collapsed deletes only the selected text', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const text = $createTextNode('cd');
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
              $createListItemNode().append(text),
            ),
          );
        text.select(0, 1);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('ab\n\nd');
  });

  test('a caret after an inline node in the item deletes that node, not the item', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const text = $createTextNode('cd');
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
              $createListItemNode().append($createTestDecoratorNode(), text),
            ),
          );
        text.select(0, 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('ab\n\ncd');
  });

  test('a caret after the first node of an item deletes that node, not the item', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const item = $createListItemNode().append(
          $createTestDecoratorNode(),
          $createTextNode('cd'),
        );
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
              item,
            ),
          );
        item.select(1, 1);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(editor)).toEqual(['list']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('ab\n\ncd');
  });

  test('a NodeSelection deletes the selected node', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const decorator = $createTestDecoratorNode().setIsInline(false);
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('ab')),
            ),
            decorator,
          );
        const selection = $createNodeSelection();
        selection.add(decorator.getKey());
        $setSelection(selection);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(editor)).toEqual(['list']);
  });

  test('a NORMAL DELETE_CHARACTER_COMMAND handler still runs first', () => {
    using editor = buildEditorFromExtensions(testExtension);
    let reachedNormalHandler = false;
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      () => {
        reachedNormalHandler = true;
        return false;
      },
      COMMAND_PRIORITY_NORMAL,
    );
    deleteBackward(editor, LIST_CASES[0].$setup, 'DELETE_CHARACTER_COMMAND');
    expect(reachedNormalHandler).toBe(true);
    expect(rootTypes(editor)).toEqual(['list', 'paragraph']);
  });

  test('an item that does not collapse leaves the command to later handlers', () => {
    using editor = buildEditorFromExtensions(testExtension);
    let reachedLowHandler = false;
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      () => {
        reachedLowHandler = true;
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    editor.update(
      () => {
        // A list item that only holds a nested list does not collapse at its
        // start (ListItemNode.collapseAtStart returns false).
        const holder = $createListItemNode().append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('ab')),
          ),
        );
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('x')),
              holder,
            ),
          );
        holder.select(0, 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(reachedLowHandler).toBe(true);
  });

  test('Backspace on an item that does not collapse is left to rich text', () => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const holder = $createListItemNode().append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('ab')),
          ),
        );
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('x')),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $createListItemNode().append($createTextNode('y')),
                  holder,
                ),
              ),
            ),
          );
        holder.select(0, 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(
      KEY_BACKSPACE_COMMAND,
      new KeyboardEvent('keydown', {cancelable: true, key: 'Backspace'}),
    );
    // Rich text outdents the nested list that the item holds.
    const listDepthOfAb = editor.read(() => {
      const text = $getRoot().getAllTextNodes()[2];
      expect(text.getTextContent()).toBe('ab');
      return text.getParents().filter($isListNode).length;
    });
    expect(listDepthOfAb).toBe(2);
  });

  test("a nested editor's deletion leaves the parent's list alone", () => {
    using parent = buildEditorFromExtensions(testExtension);
    parent.update(() => $clearAndSetup(LIST_CASES[0].$setup), {
      discrete: true,
    });
    using child = parent.read(() =>
      buildEditorFromExtensions(
        defineExtension({
          dependencies: [NestedEditorExtension, RichTextExtension],
          name: 'child',
        }),
      ),
    );
    child.update(
      () => {
        const text = $createTextNode('y');
        const second = $createParagraphNode().append(text);
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode('x')), second);
        text.select(0, 0);
      },
      {discrete: true},
    );
    child.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(parent)).toEqual(['list']);
    expect(child.read(() => $getRoot().getTextContent())).toBe('xy');
  });

  test("a nested editor's own list item collapses on its own deletion", () => {
    using parent = buildEditorFromExtensions(testExtension);
    parent.update(() => $clearAndSetup(LIST_CASES[0].$setup), {
      discrete: true,
    });
    using child = parent.read(() =>
      buildEditorFromExtensions(
        defineExtension({
          dependencies: [NestedEditorExtension, testExtension],
          name: 'child',
        }),
      ),
    );
    deleteBackward(child, LIST_CASES[0].$setup, 'DELETE_CHARACTER_COMMAND');
    expect(rootTypes(child)).toEqual(['list', 'paragraph']);
    expect(rootTypes(parent)).toEqual(['list']);
  });

  test.for([
    {$create: () => $createHeadingNode('h2'), name: 'heading'},
    {$create: () => $createQuoteNode(), name: 'quote'},
  ])('a $name after a paragraph still merges into it', ({$create}) => {
    using editor = buildEditorFromExtensions(testExtension);
    editor.update(
      () => {
        const text = $createTextNode('cd');
        const block = $create().append(text);
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode('ab')), block);
        text.select(0, 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    expect(rootTypes(editor)).toEqual(['paragraph']);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('abcd');
  });
});
