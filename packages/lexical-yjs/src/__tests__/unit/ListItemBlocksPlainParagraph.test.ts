/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// An edit can leave a paragraph in a list item that does not hold blocks (no
// ListItemBlocksExtension): Backspace at the start of a code block in it, say.
// Every other editor shows it as it is stored.

import {$createCodeNode, CodeExtension} from '@lexical/code-core';
import {
  $createListItemNode,
  $createListNode,
  type ListItemNode,
} from '@lexical/list';
import {$createHeadingNode, $createQuoteNode} from '@lexical/rich-text';
import {$setBlocksType} from '@lexical/selection';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  DELETE_CHARACTER_COMMAND,
  type ElementNode,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test} from 'vitest';

import {Network, type Peer} from './utils/listItemBlocksPeers';

const $text = (text: string) => $createTextNode(text);
const $textOf = (text: string): TextNode => {
  const node = $getRoot()
    .getAllTextNodes()
    .find(n => n.getTextContent() === text);
  assert(node !== undefined, text);
  return node;
};

const BLOCKS: [string, () => ElementNode][] = [
  ['a code block', () => $createCodeNode()],
  ['a quote', () => $createQuoteNode()],
  ['a heading', () => $createHeadingNode('h1')],
];

const ITEMS: [string, ($block: () => ElementNode) => LexicalNode[]][] = [
  ['text, then the block', $b => [$text('one'), $b().append($text('two'))]],
  ['the block alone', $b => [$b().append($text('two'))]],
  [
    'the block between texts',
    $b => [$text('one'), $b().append($text('two')), $text('three')],
  ],
];

const EDITS: [string, (peer: Peer) => void][] = [
  [
    'Backspace at its start',
    peer => {
      peer.update(() => void $textOf('two').select(0, 0));
      peer.editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    },
  ],
  [
    'turning it into a paragraph',
    peer =>
      peer.update(() => {
        $textOf('two').select(0, 0);
        $setBlocksType($getSelection(), () => $createParagraphNode());
      }),
  ],
  [
    'Enter at its end',
    peer => {
      peer.update(() => void $textOf('two').select(3, 3));
      peer.editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    },
  ],
];

/** `describe()` and `shared()` in one form. */
const tree = (text: string) =>
  text
    .replace(/ \/ /g, ' ')
    .replace(/linebreak(\(\))?/g, 'br')
    .replace(/^root\((.*)\)$/, '$1');

/** Two editors of one document that holds a list item of `$content`. */
function open(
  version: 1 | 2,
  structure: boolean,
  $content: () => LexicalNode[],
): [Network, Peer, Peer] {
  const net = new Network(version);
  onTestFinished(() => net.dispose());
  const add = (name: string) => {
    const peer = net.add(name, {extensions: [CodeExtension], structure});
    peer.editor.setRootElement(document.createElement('div'));
    return peer;
  };
  const a = add('a');
  a.editor.update(
    () => {
      const item: ListItemNode = $createListItemNode();
      $getRoot().clear().append($createListNode('bullet').append(item));
      item.splice(0, 0, $content());
    },
    {discrete: true, skipTransforms: true},
  );
  a.flush();
  const b = add('b');
  net.sync();
  return [net, a, b];
}

describe.each([
  [1, false],
  [1, true],
  [2, false],
  [2, true],
] as const)('V%i, NodeStructureExtension: %s', (version, structure) => {
  test('an item stored with a paragraph and then text: who opens it shows it so, and does not write it back otherwise', () => {
    const [net, a, b] = open(version, structure, () => [
      $createParagraphNode().append($text('x')),
      $text('y'),
    ]);
    const stored = 'list(listitem(paragraph("x") "y"))';
    expect(tree(b.describe())).toBe(stored);
    b.update(() => void $textOf('y').select(1, 1).insertText('!'));
    net.sync();
    // An edit in the item flattens it with NodeStructureExtension.
    const edited = structure
      ? 'list(listitem("x" br "y!"))'
      : 'list(listitem(paragraph("x") "y!"))';
    expect(tree(b.shared())).toBe(edited);
    expect(tree(a.describe())).toBe(edited);
  });

  describe.each(BLOCKS)('%s', (_block, $block) => {
    test.each(
      ITEMS.flatMap(([item, $content]) =>
        EDITS.map(([edit, run]) => ({$content, edit, item, run})),
      ),
    )('$item: $edit', ({$content, run}) => {
      const [net, a, b] = open(version, structure, () => $content($block));
      run(a);
      a.flush();
      net.sync();
      const shown = tree(a.describe());
      expect(tree(b.describe())).toBe(shown);
      expect(tree(b.shared())).toBe(shown);
      // Nor does someone who opens the document now see anything else.
      const c = net.add('c', {extensions: [CodeExtension], structure});
      net.sync();
      expect(tree(c.describe())).toBe(shown);
    });

    test('what both type in the line at the same moment is kept, and each can undo theirs', () => {
      const [net, a, b] = open(version, structure, () => ITEMS[0][1]($block));
      EDITS[1][1](a);
      net.sync();
      a.online = b.online = false;
      a.update(() => void $textOf('two').select(3, 3).insertText('A'));
      b.update(() => void $textOf('two').select(0, 0).insertText('B'));
      a.online = b.online = true;
      net.sync();
      const expectBoth = (text: string) => {
        expect(tree(b.describe())).toBe(tree(a.describe()));
        expect(a.describe()).toContain(text);
      };
      expectBoth('"BtwoA"');
      a.undo();
      net.sync();
      expectBoth('"Btwo"');
      b.undo();
      net.sync();
      expectBoth('"two"');
    });
  });
});
