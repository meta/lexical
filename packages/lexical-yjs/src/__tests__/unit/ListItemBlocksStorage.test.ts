/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $isListItemNode,
  $isListNode,
  type ListItemNode,
} from '@lexical/list';
import {$createQuoteNode} from '@lexical/rich-text';
import {
  allowListItemBlocks__EXPERIMENTAL,
  areListItemBlocksAllowed__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {Network, type Peer} from './utils/listItemBlocksPeers';

let network: Network | null = null;
function createNetwork(version: 1 | 2): Network {
  network = new Network(version);
  return network;
}
afterEach(() => {
  if (network !== null) {
    network.dispose();
    network = null;
  }
});

function $text(text: string): TextNode {
  const node = $getRoot()
    .getAllTextNodes()
    .find(t => t.getTextContent().includes(text));
  if (node === undefined) {
    throw new Error(`No text node holds ${JSON.stringify(text)}`);
  }
  return node;
}

function $typeAt(text: string, at: number, insert: string): void {
  $text(text).select(at, at).insertText(insert);
}

function $items(): ListItemNode[] {
  const out: ListItemNode[] = [];
  const walk = (node: LexicalNode) => {
    if ($isListItemNode(node)) {
      out.push(node);
    }
    if ($isElementNode(node)) {
      node.getChildren().forEach(walk);
    }
  };
  walk($getRoot());
  return out;
}

/** The item whose own text starts with `text` (not a nesting item). */
function $item(text: string): ListItemNode {
  const item = $items().find(
    i => i.getTextContent().startsWith(text) && !$isListNode(i.getFirstChild()),
  );
  if (item === undefined) {
    throw new Error(`No item starts with ${JSON.stringify(text)}`);
  }
  return item;
}

/** A block-item peer adds `block` right after the head of item `text`. */
function $addBlock(text: string, block: LexicalNode): void {
  const head = $getListItemHead($item(text));
  if (head === null) {
    throw new Error('No head');
  }
  head.insertAfter(block);
}

function seedList(peer: Peer, texts = ['one', 'two', 'three']): void {
  peer.update(() => {
    $getRoot()
      .clear()
      .append(
        $createListNode('bullet').append(
          ...texts.map(t => $createListItemNode().append($createTextNode(t))),
        ),
      );
  });
}

function sharedOf(version: 1 | 2, list: string): string {
  return version === 1 ? list : `root(${list})`;
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: blocks in list items`, () => {
    describe('a document not marked for blocks in items', () => {
      test('a block added to an item moves out of the list, after the item', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        seedList(old);
        const b = net.add('b', {blocks: true});
        net.sync();
        expect(areListItemBlocksAllowed__EXPERIMENTAL(b.sharedRoot)).toBe(
          false,
        );
        b.update(() =>
          $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
        );
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("one")) listitem(paragraph("two"))) / quote("q") / list(listitem(paragraph("three")))',
        );
        expect(old.describe()).toBe(
          'list(listitem("one") listitem("two")) / quote("q") / list(listitem("three"))',
        );
        expect(b.shared()).toBe(old.shared());
        expect(old.reactiveYjsUpdates).toBe(0);
      });

      test('a block added to the last item, or to a nested item, moves out of every list', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        old.update(() => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('outer')),
                $createListItemNode().append(
                  $createListNode('bullet').append(
                    $createListItemNode().append($createTextNode('inner')),
                    $createListItemNode().append($createTextNode('next')),
                  ),
                ),
                $createListItemNode().append($createTextNode('last')),
              ),
            );
        });
        const b = net.add('b', {blocks: true});
        net.sync();
        b.update(() =>
          $addBlock('last', $createQuoteNode().append($createTextNode('q1'))),
        );
        b.update(() =>
          $addBlock('inner', $createQuoteNode().append($createTextNode('q2'))),
        );
        net.sync();
        expect(old.describe()).toBe(
          'list(listitem("outer") listitem(list(listitem("inner")))) / quote("q2") / list(listitem(list(listitem("next"))) listitem("last")) / quote("q1")',
        );
        expect(b.describe()).toBe(
          'list(listitem(paragraph("outer")) listitem(list(listitem(paragraph("inner"))))) / quote("q2") / list(listitem(list(listitem(paragraph("next")))) listitem(paragraph("last"))) / quote("q1")',
        );
        expect(b.shared()).toBe(old.shared());
        const fresh = net.add('p', {blocks: true});
        net.sync();
        expect(fresh.describe()).toBe(b.describe());
      });

      test('a paragraph added right after the head joins it as a new line', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        seedList(old);
        const b = net.add('b', {blocks: true});
        net.sync();
        b.update(() =>
          $addBlock('two', $createParagraphNode().append($createTextNode('x'))),
        );
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("one")) listitem(paragraph("two" br "x")) listitem(paragraph("three")))',
        );
        expect(old.describe()).toBe(
          'list(listitem("one") listitem("two" br "x") listitem("three"))',
        );
        expect(b.shared()).toBe(old.shared());
      });

      test('blocks another client stored in an item are read and left alone', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        seedList(old);
        // An inline-item client can put a block in an item (splice does not
        // flatten it).
        old.update(() =>
          $item('two').splice(1, 0, [
            $createQuoteNode().append($createTextNode('quote')),
          ]),
        );
        const b = net.add('b', {blocks: true});
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("one")) listitem(paragraph("two") quote("quote")) listitem(paragraph("three")))',
        );
        expect(b.localYjsUpdates).toBe(0);
        old.online = false;
        b.online = false;
        old.update(() => $typeAt('quote', 5, '!'));
        b.update(() => $typeAt('two', 3, '?'));
        old.online = true;
        b.online = true;
        net.sync();
        expect(old.describe()).toBe(
          'list(listitem("one") listitem("two?" quote("quote!")) listitem("three"))',
        );
        expect(b.describe()).toBe(
          'list(listitem(paragraph("one")) listitem(paragraph("two?") quote("quote!")) listitem(paragraph("three")))',
        );
        expect(b.shared()).toBe(old.shared());
      });

      test("a paragraph stored as an item's first child reads as its head", () => {
        const net = createNetwork(version);
        const old = net.add('o');
        seedList(old, ['one']);
        old.update(() => {
          const item = $item('one');
          item.clear();
          item.splice(0, 0, [
            $createParagraphNode().append($createTextNode('para')),
          ]);
        });
        expect(old.shared()).toBe(
          sharedOf(version, 'list(listitem(paragraph("para")))'),
        );
        const b = net.add('b', {blocks: true});
        net.sync();
        expect(b.describe()).toBe('list(listitem(paragraph("para")))');
        expect(b.localYjsUpdates).toBe(0);
        b.update(() => $typeAt('para', 4, '!'));
        net.sync();
        // The head stays the paragraph the document stores.
        expect(b.shared()).toBe(
          sharedOf(version, 'list(listitem(paragraph("para!")))'),
        );
        expect(old.shared()).toBe(b.shared());
      });

      test('text after a block reads as another paragraph, edited in place', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        seedList(old, ['a']);
        old.update(() =>
          $item('a').append(
            $createQuoteNode().append($createTextNode('q')),
            $createTextNode('b'),
          ),
        );
        const b = net.add('b', {blocks: true});
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("a") quote("q") paragraph("b")))',
        );
        expect(b.localYjsUpdates).toBe(0);
        old.online = false;
        b.online = false;
        old.update(() => $typeAt('a', 0, '<'));
        b.update(() => $typeAt('b', 1, '!'));
        old.online = true;
        b.online = true;
        net.sync();
        expect(old.describe()).toBe('list(listitem("<a" quote("q") "b!"))');
        expect(b.describe()).toBe(
          'list(listitem(paragraph("<a") quote("q") paragraph("b!")))',
        );
        expect(b.shared()).toBe(old.shared());
      });

      test('nested lists: an item that only nests a list has no head', () => {
        const net = createNetwork(version);
        const old = net.add('o');
        old.update(() => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('outer')),
                $createListItemNode().append(
                  $createListNode('bullet').append(
                    $createListItemNode().append($createTextNode('inner')),
                  ),
                ),
              ),
            );
        });
        const b = net.add('b', {blocks: true});
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("outer")) listitem(list(listitem(paragraph("inner")))))',
        );
        expect(b.localYjsUpdates).toBe(0);
        b.update(() => $typeAt('inner', 5, '!'));
        net.sync();
        expect(old.describe()).toBe(
          'list(listitem("outer") listitem(list(listitem("inner!"))))',
        );
        expect(b.shared()).toBe(old.shared());
      });
    });

    describe('a document marked for blocks in items', () => {
      function markedRoom() {
        const net = createNetwork(version);
        const b = net.add('b', {blocks: true});
        seedList(b);
        allowListItemBlocks__EXPERIMENTAL(b.sharedRoot);
        const c = net.add('c', {blocks: true});
        net.sync();
        return {b, c, net};
      }

      test("blocks after the head are stored after the item's text and read back", () => {
        const {b, c, net} = markedRoom();
        expect(areListItemBlocksAllowed__EXPERIMENTAL(c.sharedRoot)).toBe(true);
        b.update(() =>
          $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
        );
        b.update(() =>
          $addBlock('two', $createParagraphNode().append($createTextNode('p'))),
        );
        net.sync();
        expect(b.shared()).toBe(
          sharedOf(
            version,
            'list(listitem("one") listitem("two" paragraph("p") quote("q")) listitem("three"))',
          ),
        );
        const blocks =
          'list(listitem(paragraph("one")) listitem(paragraph("two") paragraph("p") quote("q")) listitem(paragraph("three")))';
        expect(b.describe()).toBe(blocks);
        expect(c.describe()).toBe(blocks);
        const d = net.add('d', {blocks: true});
        net.sync();
        expect(d.describe()).toBe(blocks);
        expect(d.localYjsUpdates).toBe(0);
        // The mark survives every client's writes.
        c.update(() => $typeAt('two', 3, '!'));
        net.sync();
        expect(areListItemBlocksAllowed__EXPERIMENTAL(b.sharedRoot)).toBe(true);
        // The root does not take the mark as a property.
        expect(
          b.editor.read(() =>
            Object.prototype.hasOwnProperty.call(
              $getRoot().getLatest(),
              '__listItemBlocks',
            ),
          ),
        ).toBe(false);
      });

      if (version === 1) {
        test('a remote edit keeps the text key of a flat list item head', () => {
          const {b, c, net} = markedRoom();
          b.update(() =>
            $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
          );
          net.sync();
          const key = c.editor.read('latest', () => $text('two').getKey());

          b.update(() => $typeAt('two', 3, '!'));
          net.sync();
          expect(c.describe()).toContain(
            'listitem(paragraph("two!") quote("q"))',
          );
          expect(c.editor.read('latest', () => $text('two!').getKey())).toBe(
            key,
          );
        });
      }

      for (const order of ['b first', 'c first'] as const) {
        test(`concurrent typing in a head and in its item's block is kept (client ids: ${order})`, () => {
          const {b, c, net} = markedRoom();
          b.update(() =>
            $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
          );
          net.sync();
          if (order === 'c first') {
            b.doc.clientID = 9001;
            c.doc.clientID = 9000;
          }
          b.online = false;
          c.online = false;
          b.update(() => $typeAt('two', 3, '!'));
          c.update(() => $typeAt('q', 1, '?'));
          c.update(() => $typeAt('two', 0, '<'));
          b.online = true;
          c.online = true;
          net.sync();
          const expected =
            'list(listitem(paragraph("one")) listitem(paragraph("<two!") quote("q?")) listitem(paragraph("three")))';
          expect(b.describe()).toBe(expected);
          expect(c.describe()).toBe(expected);
        });

        test(`two clients add a first block to one item concurrently (client ids: ${order})`, () => {
          const {b, c, net} = markedRoom();
          if (order === 'c first') {
            b.doc.clientID = 9001;
            c.doc.clientID = 9000;
          }
          b.online = false;
          c.online = false;
          b.update(() =>
            $addBlock('two', $createQuoteNode().append($createTextNode('qb'))),
          );
          c.update(() =>
            $addBlock('two', $createQuoteNode().append($createTextNode('qc'))),
          );
          b.online = true;
          c.online = true;
          net.sync();
          expect(b.describe()).toBe(c.describe());
          expect(b.describe()).toMatch(
            /listitem\(paragraph\("two"\) quote\("q[bc]"\) quote\("q[bc]"\)\)/,
          );
          const d = net.add('d', {blocks: true});
          net.sync();
          expect(d.describe()).toBe(b.describe());
        });
      }

      test('undo and redo of an added block', () => {
        const {b, c, net} = markedRoom();
        b.update(() =>
          $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
        );
        net.sync();
        c.update(() => $typeAt('one', 3, '!'));
        net.sync();
        b.undo();
        net.sync();
        const without =
          'list(listitem(paragraph("one!")) listitem(paragraph("two")) listitem(paragraph("three")))';
        expect(b.describe()).toBe(without);
        expect(c.describe()).toBe(without);
        b.redo();
        net.sync();
        const withBlock =
          'list(listitem(paragraph("one!")) listitem(paragraph("two") quote("q")) listitem(paragraph("three")))';
        expect(b.describe()).toBe(withBlock);
        expect(c.describe()).toBe(withBlock);
      });

      test('removing the last block leaves the plain item old clients store', () => {
        const {b, c, net} = markedRoom();
        b.update(() =>
          $addBlock('two', $createQuoteNode().append($createTextNode('q'))),
        );
        net.sync();
        c.update(() => {
          $item('two').getLastChildOrThrow().remove();
        });
        net.sync();
        expect(b.shared()).toBe(
          sharedOf(
            version,
            'list(listitem("one") listitem("two") listitem("three"))',
          ),
        );
        expect(b.describe()).toBe(c.describe());
      });
    });
  });
}
