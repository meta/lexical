/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// List items that hold something after a nested list, edited by one of two
// people: the other one's editor shows the same, which is what the shared
// document holds, and writes nothing itself.

import {
  $createListItemNode,
  $createListNode,
  $isBlockListItemNode,
  $isListItemNode,
  $removeList,
  type ListItemNode,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  DELETE_CHARACTER_COMMAND,
  type LexicalNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {Network, type Peer} from './utils/listItemBlocksPeers';

/** With ListItemBlocksExtension, text goes in a paragraph (`append` adds it). */
const $li = (...content: (string | LexicalNode)[]): ListItemNode => {
  const item = $createListItemNode();
  const nodes = content.map(c =>
    typeof c === 'string' ? $createTextNode(c) : c,
  );
  return $isBlockListItemNode(item)
    ? item.append(...nodes)
    : item.splice(0, 0, nodes);
};
const $ul = (...items: ListItemNode[]) =>
  $createListNode('bullet').append(...items);
const $ol = (...items: ListItemNode[]) =>
  $createListNode('number').append(...items);

const DOCUMENTS: [string, () => LexicalNode[]][] = [
  [
    'two items with two lists each',
    () => [
      $ul(
        $li($ul($li('w1')), $ol($li('w2'))),
        $li('w3'),
        $li($ul($li('w4')), $ol($li('w5'))),
        $li('w6'),
      ),
    ],
  ],
  [
    'lists of the same type next to the item between them',
    () => [
      $ul(
        $li($ol($li('w1')), $ul($li('w2'))),
        $li('w3'),
        $li($ul($li('w4')), $ol($li('w5'))),
        $li('w6'),
      ),
    ],
  ],
  [
    'text after the nested lists',
    () => [
      $ul(
        $li($ul($li('w1')), 'w2'),
        $li('w3'),
        $li($ul($li('w4')), 'w5'),
        $li('w6'),
      ),
    ],
  ],
  [
    'two top-level lists',
    () => [
      $ul($li('w1'), $li($ul($li('w2')), $ol($li('w3')))),
      $createParagraphNode().append($createTextNode('w4')),
      $ul($li($ul($li('w5')), $ol($li('w6')))),
    ],
  ],
];
const WORDS = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'];

const $itemOf = (word: string): ListItemNode | null => {
  let node: LexicalNode | null = $textOf(word);
  while (node !== null && !$isListItemNode(node)) {
    node = node.getParent();
  }
  return node;
};
const $textOf = (word: string) =>
  $getRoot()
    .getAllTextNodes()
    .find(node => node.getTextContent() === word)!;
const $indentBy = (word: string, by: number) => {
  const item = $itemOf(word);
  if (item !== null) {
    item.setIndent(Math.max(0, item.getIndent() + by));
  }
};

const EDITS: [string, (peer: Peer, word: string) => void][] = [
  ['Tab', (peer, word) => peer.update(() => $indentBy(word, 1))],
  [
    'turning the list off',
    (peer, word) =>
      peer.update(() => {
        $textOf(word).select(0, 0);
        $removeList();
      }),
  ],
  ['Shift+Tab', (peer, word) => peer.update(() => $indentBy(word, -1))],
  [
    'Backspace',
    (peer, word) => {
      peer.update(() => void $textOf(word).select(0, 0));
      peer.editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
      peer.flush();
    },
  ],
];

/** `describe()` and `shared()` in one form. */
const plain = (tree: string) => tree.replace(/ \/ /g, ' ');
const root = (tree: string) => tree.replace(/^root\((.*)\)$/, '$1');

describe.each([
  {structure: false, version: 1},
  {structure: true, version: 1},
  {blocks: true, structure: true, version: 1},
  {structure: false, version: 2},
  {structure: true, version: 2},
  {blocks: true, structure: true, version: 2},
] as {blocks?: boolean; structure: boolean; version: 1 | 2}[])(
  '%o',
  ({blocks = false, structure, version}) => {
    describe.each(DOCUMENTS)('%s', (name, $init) => {
      test.each(EDITS)('%s in any item', (edit, run) => {
        for (const word of WORDS) {
          // Backspace deletes there, and needs the DOM for it.
          if (
            edit === 'Backspace' &&
            name === 'text after the nested lists' &&
            (word === 'w2' || word === 'w5')
          ) {
            continue;
          }
          const net = new Network(version);
          onTestFinished(() => net.dispose());
          const author = net.add('author', {blocks, structure});
          author.editor.update(
            () =>
              void $getRoot()
                .clear()
                .append(...$init()),
            {discrete: true, skipTransforms: true},
          );
          author.flush();
          const a = net.add('a', {blocks, structure});
          const b = net.add('b', {blocks, structure});
          net.sync();
          const written = b.localYjsUpdates;
          run(a, word);
          net.sync();
          const tree = plain(b.describe());
          expect(tree, word).toBe(plain(a.describe()));
          if (!blocks) {
            // An item's head is stored as its text, without the paragraph.
            expect(tree, word).toBe(root(b.shared()));
          }
          expect(b.localYjsUpdates - written, word).toBe(0);
          expect(tree.match(/w\d/g)!.sort(), `${word}: ${tree}`).toEqual(WORDS);
        }
      });
    });
  },
);
