/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The lifetime of the gate on blocks in list items: creating a binding
// rewrites nothing, and tearing it down (destroyBinding__EXPERIMENTAL, or v1's
// binding.root.destroy) stops the gate, also when a second binding of the
// editor was created and dropped.

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $isListItemNode,
  ListItemBlocksExtension,
} from '@lexical/list';
import {$createQuoteNode, RichTextExtension} from '@lexical/rich-text';
import {
  type BaseBinding,
  createBindingV2__EXPERIMENTAL,
  createYjsBinding,
  destroyBinding__EXPERIMENTAL,
  registerBinding__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, test} from 'vitest';
import {Doc} from 'yjs';

import {$describe} from './utils/listItemBlocksPeers';

function createEditor() {
  return buildEditorFromExtensions({
    $initialEditorState: null,
    dependencies: [RichTextExtension, ListItemBlocksExtension],
    name: '[gate]',
    onError: error => {
      throw error;
    },
  });
}

function describeEditor(editor: LexicalEditor): string {
  return editor.read(() => $getRoot().getChildren().map($describe).join(' / '));
}

function $seedItemWithBlock(): void {
  $getRoot()
    .clear()
    .append(
      $createListNode('bullet').append(
        $createListItemNode().append(
          $createParagraphNode().append($createTextNode('a')),
          $createQuoteNode().append($createTextNode('q')),
        ),
      ),
    );
}

function $addQuote(text: string): void {
  const list = $getRoot().getFirstChild();
  const item = $isElementNode(list) ? list.getFirstChild() : null;
  if (!$isListItemNode(item)) {
    throw new Error('Expected an item');
  }
  $getListItemHead(item)!.insertAfter(
    $createQuoteNode().append($createTextNode(text)),
  );
}

function createBinding(
  version: 1 | 2,
  editor: LexicalEditor,
  doc: Doc,
): BaseBinding {
  const docMap = new Map([['main', doc]]);
  return version === 1
    ? createYjsBinding({doc, docMap, editor, id: 'main'})
    : createBindingV2__EXPERIMENTAL(editor, 'main', doc, docMap);
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: the lifetime of the gate on blocks in items`, () => {
    test('creating a binding rewrites nothing the editor already holds', () => {
      const editor = createEditor();
      editor.update($seedItemWithBlock, {discrete: true});
      const before = describeEditor(editor);
      expect(before).toBe('list(listitem(paragraph("a") quote("q")))');
      const binding = createBinding(version, editor, new Doc());
      editor.update(() => {}, {discrete: true});
      expect(describeEditor(editor)).toBe(before);
      destroyBinding__EXPERIMENTAL(binding);
      editor.dispose();
    });

    test('after the binding is torn down, blocks added to items stay there', () => {
      const editor = createEditor();
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('one')),
              ),
            );
        },
        {discrete: true},
      );
      const binding = createBinding(version, editor, new Doc());
      // While the binding is live (the document is not marked), a new block
      // moves out of the item.
      editor.update(() => $addQuote('in collab'), {discrete: true});
      expect(describeEditor(editor)).toBe(
        'list(listitem(paragraph("one"))) / quote("in collab")',
      );
      destroyBinding__EXPERIMENTAL(binding);
      editor.update(() => $addQuote('local'), {discrete: true});
      expect(describeEditor(editor)).toBe(
        'list(listitem(paragraph("one") quote("local"))) / quote("in collab")',
      );
      editor.dispose();
    });

    test('after a teardown and a remount, the first update is gated', () => {
      const editor = createEditor();
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('one')),
              ),
            );
        },
        {discrete: true},
      );
      const binding = createBinding(version, editor, new Doc());
      // A remount (React's StrictMode in development): torn down, then set
      // up again before anything syncs.
      destroyBinding__EXPERIMENTAL(binding);
      registerBinding__EXPERIMENTAL(binding);
      editor.update(() => $addQuote('q'), {discrete: true});
      expect(describeEditor(editor)).toBe(
        'list(listitem(paragraph("one"))) / quote("q")',
      );
      destroyBinding__EXPERIMENTAL(binding);
      editor.dispose();
    });

    test('a second binding created and torn down leaves the first one gating', () => {
      const editor = createEditor();
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('one')),
              ),
            );
        },
        {discrete: true},
      );
      const doc = new Doc();
      const first = createBinding(version, editor, doc);
      const second = createBinding(version, editor, doc);
      destroyBinding__EXPERIMENTAL(second);
      editor.update(() => $addQuote('q'), {discrete: true});
      expect(describeEditor(editor)).toBe(
        'list(listitem(paragraph("one"))) / quote("q")',
      );
      destroyBinding__EXPERIMENTAL(first);
      editor.update(() => $addQuote('local'), {discrete: true});
      expect(describeEditor(editor)).toBe(
        'list(listitem(paragraph("one") quote("local"))) / quote("q")',
      );
      editor.dispose();
    });
  });
}

test('collab v1: binding.root.destroy tears the gate down too', () => {
  const editor = createEditor();
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('one')),
          ),
        );
    },
    {discrete: true},
  );
  const binding = createYjsBinding({
    doc: new Doc(),
    docMap: new Map(),
    editor,
    id: 'main',
  });
  binding.root.destroy(binding);
  editor.update(() => $addQuote('local'), {discrete: true});
  expect(describeEditor(editor)).toBe(
    'list(listitem(paragraph("one") quote("local")))',
  );
  editor.dispose();
});
