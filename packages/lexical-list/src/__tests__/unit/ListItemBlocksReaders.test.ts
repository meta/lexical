/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {$generateNodesFromDOM} from '@lexical/html';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
  ListItemBlocksExtension,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $insertNodes,
  $isTextNode,
  createEditor,
  ElementNode,
  type LexicalNode,
} from 'lexical';
import {afterEach, describe, expect, test, vi} from 'vitest';

function build(blocks: boolean) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListExtension,
        ...(blocks ? [ListItemBlocksExtension] : []),
      ],
      name: `readers-${blocks}`,
      onError: e => {
        throw e;
      },
    }),
  );
}

function $shape(node: LexicalNode): string {
  if (node instanceof ElementNode) {
    return `${node.getType()}(${node.getChildren().map($shape).join(' ')})`;
  }
  return $isTextNode(node)
    ? JSON.stringify(node.getTextContent())
    : node.getType();
}

/** JSON an editor with ListItemBlocksExtension writes. */
function writeBlocksJSON(withHeading: boolean): string {
  using writer = build(true);
  writer.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().splice(0, 0, [
              $createParagraphNode().append($createTextNode('Install')),
              $createParagraphNode().append($createTextNode('then run it')),
              ...(withHeading
                ? [$createHeadingNode('h2').append($createTextNode('Notes'))]
                : []),
            ]),
            $createListItemNode().append($createTextNode('Ship')),
          ),
        );
    },
    {discrete: true},
  );
  return JSON.stringify(writer.getEditorState().toJSON());
}

function read(json: string): string {
  using reader = build(false);
  reader.setEditorState(reader.parseEditorState(json));
  return reader.read(() => $getRoot().getChildren().map($shape).join(' / '));
}

describe('JSON of list items that hold blocks, read by an editor without ListItemBlocksExtension', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('each paragraph of an item stays a line of its own', () => {
    expect(read(writeBlocksJSON(false))).toBe(
      'list(listitem("Install" linebreak "then run it") listitem("Ship"))',
    );
  });

  test('a block stays in the item as it is, with a warning in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(read(writeBlocksJSON(true))).toBe(
      'list(listitem("Install" linebreak "then run it" heading("Notes")) listitem("Ship"))',
    );
    const calls = warn.mock.calls.map(args => String(args[0]));
    expect(calls.filter(m => m.includes('ListItemBlocksExtension'))).toEqual([
      expect.stringContaining('This document has list items that hold blocks'),
    ]);
  });

  test('an item written by an editor without blocks reads as before', () => {
    using writer = build(false);
    writer.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('plain')),
            ),
          );
      },
      {discrete: true},
    );
    expect(read(JSON.stringify(writer.getEditorState().toJSON()))).toBe(
      'list(listitem("plain"))',
    );
  });

  test.each([
    [
      '<ul><li><p>one</p><p>two</p></li></ul>',
      'list(listitem("one" linebreak "two"))',
    ],
    [
      '<ul><li><p>a</p><ul><li>b</li></ul><p>c</p></li></ul>',
      'list(listitem("a") listitem(list(listitem("b"))) listitem("c"))',
    ],
    [
      '<ul><li>a<blockquote>q</blockquote></li></ul>',
      'list(listitem("a" quote("q")))',
    ],
  ])('HTML import of %s is as before, without a warning', (html, expected) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    using reader = build(false);
    reader.update(
      () => {
        $getRoot().clear().select();
        $insertNodes(
          $generateNodesFromDOM(
            reader,
            new DOMParser().parseFromString(html, 'text/html'),
          ),
        );
      },
      {discrete: true},
    );
    const shape = reader.read(() =>
      $getRoot().getChildren().map($shape).join(' / '),
    );
    expect(shape).toBe(expected);
    expect(warn).not.toHaveBeenCalled();
  });

  test('a paragraph appended to an item that holds text starts a line; after a nested list or in an empty item it does not', () => {
    using editor = build(false);
    editor.update(
      () => {
        const withText = $createListItemNode().append($createTextNode('a'));
        withText.append($createParagraphNode().append($createTextNode('b')));
        const empty = $createListItemNode();
        empty.append($createParagraphNode().append($createTextNode('c')));
        const nested = $createListItemNode().append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('n')),
          ),
        );
        nested.append($createParagraphNode().append($createTextNode('d')));
        $getRoot()
          .clear()
          .append($createListNode('bullet').append(withText, empty, nested));
      },
      {discrete: true},
    );
    expect(
      editor.read(() => $getRoot().getChildren().map($shape).join(' / ')),
    ).toBe(
      'list(listitem("a" linebreak "b") listitem("c") listitem(list(listitem("n")) "d"))',
    );
  });

  test.each([
    [
      '<ul><li><p>one</p><p>two</p></li></ul>',
      'list(listitem("one" linebreak "two"))',
    ],
    ['<ul><li>a<p>b</p></li></ul>', 'list(listitem("a" linebreak "b"))'],
    [
      '<ul><li><p>a</p><ul><li>b</li></ul><p>c</p></li></ul>',
      'list(listitem("a") listitem(list(listitem("b"))) listitem("c"))',
    ],
  ])('legacy importDOM of %s', (html, expected) => {
    const editor = createEditor({
      nodes: [ListNode, ListItemNode],
      onError: e => {
        throw e;
      },
    });
    editor.update(
      () => {
        $getRoot().clear().select();
        $insertNodes(
          $generateNodesFromDOM(
            editor,
            new DOMParser().parseFromString(html, 'text/html'),
          ),
        );
      },
      {discrete: true},
    );
    expect(
      editor.read(() => $getRoot().getChildren().map($shape).join(' / ')),
    ).toBe(expected);
  });
});
