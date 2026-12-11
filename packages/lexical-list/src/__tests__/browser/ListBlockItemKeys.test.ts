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
  NodeStructureExtension,
  TabIndentationExtension,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  CheckListExtension,
  ListExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $setSelection,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

/*
 * Block items (ListConfig.blockItemTypes) under real key presses and focus,
 * which the jsdom unit suite cannot drive.
 */

function $item(text: string): ListItemNode {
  return $createListItemNode().append($createTextNode(text));
}

function $codeItem(text: string): ListItemNode {
  return $createListItemNode().append(
    $createCodeNode().append($createTextNode(text)),
  );
}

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

function mountEditor($initialEditorState: () => void) {
  const rootElement = document.createElement('div');
  rootElement.contentEditable = 'true';
  document.body.appendChild(rootElement);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState,
      dependencies: [
        RichTextExtension,
        configExtension(ListExtension, {blockItemTypes: ['code']}),
        CheckListExtension,
        NodeStructureExtension,
        TabIndentationExtension,
      ],
      name: 'list-block-item-keys',
      nodes: [CodeNode],
    }),
  );
  editor.setRootElement(rootElement);
  onTestFinished(() => {
    editor.setRootElement(null);
    rootElement.remove();
    editor.dispose();
  });
  rootElement.focus();
  return {editor, rootElement};
}

/** `1. one` / `2.` (empty) owning a code block / `3. three`, as imported. */
function $emptyOwner() {
  $getRoot()
    .clear()
    .append(
      $createListNode('number').append(
        $item('one'),
        $createListItemNode(),
        $codeItem('x'),
        $item('three'),
      ),
    );
}

function $selectEmptyOwner() {
  const list = $getRoot().getFirstChildOrThrow() as ListNode;
  (list.getChildAtIndex(1) as ListItemNode).select();
}

describe('Enter and Backspace in the empty item that owns a block', () => {
  test('Enter takes the block out of the list with the item', async () => {
    const {editor} = mountEditor($emptyOwner);
    editor.update($selectEmptyOwner, {discrete: true});
    await userEvent.keyboard('{Enter}');
    expect(shape(editor)).toEqual([
      {number: [['one']]},
      'paragraph',
      'code',
      {number: [['three']]},
    ]);
  });

  test('Backspace takes the block out of the list with the item', async () => {
    const {editor} = mountEditor($emptyOwner);
    editor.update($selectEmptyOwner, {discrete: true});
    await userEvent.keyboard('{Backspace}');
    expect(shape(editor)).toEqual([
      {number: [['one']]},
      'paragraph',
      'code',
      {number: [['three']]},
    ]);
  });
});

describe('the checklist arrow keys past a block item', () => {
  test('ArrowDown from a checkbox goes past a block item that ends a nested list', async () => {
    const {editor, rootElement} = mountEditor(() => {
      $getRoot()
        .clear()
        .append(
          $createListNode('check').append(
            $item('a'),
            $createListItemNode().append(
              $createListNode('check').append($item('b'), $codeItem('x')),
            ),
            $item('d'),
          ),
        );
    });
    const li = (text: string) =>
      Array.from(rootElement.querySelectorAll('li')).find(
        e => e.getAttribute('role') === 'checkbox' && e.textContent === text,
      )!;
    // Focus b's checkbox, as ArrowLeft at the start of its text does.
    editor.update(
      () => {
        const b = $getRoot()
          .getAllTextNodes()
          .find(t => t.getTextContent() === 'b')!;
        b.select(0, 0);
      },
      {discrete: true},
    );
    await userEvent.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(li('b'));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(li('d'));
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(li('b'));
  });
});

describe('select all, then delete', () => {
  test('leaves no block in a list without an item', async () => {
    const {editor} = mountEditor(() => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('before')),
          $createListNode('number').append(
            $item('one'),
            $codeItem('x'),
            $item('two'),
          ),
        );
    });
    editor.update(() => $getRoot().selectEnd(), {discrete: true});
    await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
    await userEvent.keyboard('{Backspace}');
    expect(shape(editor)).toEqual(['paragraph']);
  });
});

describe('Tab and Shift+Tab across a block item', () => {
  test('the block item moves with its item and comes back', async () => {
    const {editor} = mountEditor(() => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item('zero'),
            $item('one'),
            $codeItem('x'),
            $item('two'),
          ),
        );
    });
    editor.update(
      () => {
        const texts = $getRoot().getAllTextNodes();
        const one = texts.find(t => t.getTextContent() === 'one')!;
        const x = texts.find(t => t.getTextContent() === 'x')!;
        const selection = $createRangeSelection();
        selection.anchor.set(one.getKey(), 1, 'text');
        selection.focus.set(x.getKey(), 1, 'text');
        $setSelection(selection);
      },
      {discrete: true},
    );
    await userEvent.keyboard('{Tab}');
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], [{bullet: [['one'], ['code']]}], ['two']]},
    ]);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(shape(editor)).toEqual([
      {bullet: [['zero'], ['one'], ['code'], ['two']]},
    ]);
  });
});
