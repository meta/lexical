/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Review findings on list items that hold blocks in collab v1 and v2: an
// empty head before a paragraph block, flat lines in a document not marked
// for blocks, typing racing a first block, and the mark set in the same tick
// as an edit.

import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $isListItemNode,
  $isListNode,
  type ListItemNode,
} from '@lexical/list';
import {$createQuoteNode, $isQuoteNode} from '@lexical/rich-text';
import {allowListItemBlocks__EXPERIMENTAL} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isParagraphNode,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';
import {Map as YMap, type XmlText} from 'yjs';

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

function $item(text: string): ListItemNode {
  const item = $items().find(
    i => i.getTextContent().startsWith(text) && !$isListNode(i.getFirstChild()),
  );
  if (item === undefined) {
    throw new Error(`No item starts with ${JSON.stringify(text)}`);
  }
  return item;
}

function seedList(peer: Peer, texts: string[]): void {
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

const ORDERS = [
  ['b', 'c'],
  ['c', 'b'],
] as const;

/** Two block-item peers in a marked document; `first` has the lower id. */
function markedRoom(version: 1 | 2, texts: string[], first: 'b' | 'c') {
  const net = createNetwork(version);
  const b = net.add('b', {blocks: true, clientID: first === 'b' ? 10 : 11});
  seedList(b, texts);
  allowListItemBlocks__EXPERIMENTAL(b.sharedRoot);
  const c = net.add('c', {blocks: true, clientID: first === 'b' ? 11 : 10});
  net.sync();
  return {b, c, net};
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: list items that hold blocks, edge cases`, () => {
    for (const [first] of ORDERS) {
      test(`an empty head before a paragraph block reads back as an empty head (lower id: ${first})`, () => {
        const {b, c, net} = markedRoom(version, ['a'], first);
        b.update(() => {
          $getListItemHead($item('a'))!.insertAfter(
            $createParagraphNode().append($createTextNode('b')),
          );
        });
        net.sync();
        b.update(() => {
          $text('a').remove();
        });
        net.sync();
        const expected = 'list(listitem(paragraph() paragraph("b")))';
        expect(b.describe()).toBe(expected);
        expect(c.describe()).toBe(expected);
        const fresh = net.add('d', {blocks: true});
        net.sync();
        expect(fresh.describe()).toBe(expected);
        expect(fresh.localYjsUpdates).toBe(0);
        // Typing in the empty head again.
        c.update(() => {
          $getListItemHead($items()[0])!.select(0, 0).insertText('x');
        });
        net.sync();
        const typed = 'list(listitem(paragraph("x") paragraph("b")))';
        expect(b.describe()).toBe(typed);
        expect(c.describe()).toBe(typed);
      });
    }

    describe('a document not marked for blocks in items', () => {
      function textAfterBlock() {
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
        return {b, net, old};
      }

      test('removing the block between the head and a line joins the line to the head, no block stored', () => {
        const {b, net, old} = textAfterBlock();
        b.update(() => {
          $item('a').getChildren().find($isQuoteNode)!.remove();
        });
        net.sync();
        expect(b.describe()).toBe('list(listitem(paragraph("a" br "b")))');
        expect(old.describe()).toBe('list(listitem("a" br "b"))');
        expect(b.shared()).toBe(
          version === 1
            ? 'list(listitem("a" linebreak "b"))'
            : 'root(list(listitem("a" linebreak() "b")))',
        );
        expect(old.shared()).toBe(b.shared());
        const structured = net.add('p', {structure: true});
        net.sync();
        expect(structured.describe()).toBe('list(listitem("a" br "b"))');
        expect(structured.localYjsUpdates).toBe(0);
      });

      // A limit (see HeadHolderGate.ts): the join or move copies the line,
      // so a concurrent edit of it is displaced, lost or duplicated; the
      // clients still converge.
      for (const edit of ['both join', 'join and type', 'move and type']) {
        for (const ids of [
          [10, 11],
          [11, 10],
        ]) {
          test(`a concurrent edit of a line that is joined or moved converges (${edit}, ids ${ids})`, () => {
            const net = createNetwork(version);
            const old = net.add('o');
            seedList(old, ['a']);
            old.update(() =>
              $item('a').append(
                $createQuoteNode().append($createTextNode('q')),
                $createTextNode('bee'),
              ),
            );
            const b = net.add('b', {blocks: true, clientID: ids[0]});
            const c = net.add('c', {blocks: true, clientID: ids[1]});
            net.sync();
            for (const peer of net.peers) {
              peer.online = false;
            }
            const $removeQuote = () =>
              $item('a').getChildren().find($isQuoteNode)!.remove();
            const $type = () => $text('bee').select(3, 3).insertText('!');
            if (edit === 'both join') {
              b.update($removeQuote);
              c.update($removeQuote);
            } else if (edit === 'join and type') {
              b.update($removeQuote);
              c.update($type);
            } else {
              b.update(() => {
                const line = $item('a').getLastChildOrThrow();
                if ($isParagraphNode(line)) {
                  line.setFormat('center');
                }
              });
              c.update($type);
            }
            for (const peer of net.peers) {
              peer.online = true;
            }
            net.sync();
            expect(c.describe()).toBe(b.describe());
            expect(c.shared()).toBe(b.shared());
            expect(old.shared()).toBe(b.shared());
            const freshBlocks = net.add('d', {blocks: true});
            const freshInline = net.add('e');
            net.sync();
            expect(freshBlocks.describe()).toBe(b.describe());
            expect(freshInline.describe()).toBe(old.describe());
            expect(freshBlocks.localYjsUpdates).toBe(0);
            expect(freshInline.localYjsUpdates).toBe(0);
          });
        }
      }

      test('a line given its own alignment moves out of the list, no block stored', () => {
        const {b, net, old} = textAfterBlock();
        b.update(() => {
          const line = $item('a').getLastChildOrThrow();
          if (!$isParagraphNode(line)) {
            throw new Error('Expected the line');
          }
          line.setFormat('center');
        });
        net.sync();
        expect(b.describe()).toBe(
          'list(listitem(paragraph("a") quote("q"))) / paragraph("b")',
        );
        expect(old.describe()).toBe(
          'list(listitem("a" quote("q"))) / paragraph("b")',
        );
        expect(b.shared()).toBe(
          sharedOf(version, 'list(listitem("a" quote("q"))) paragraph("b")'),
        );
        expect(old.shared()).toBe(b.shared());
        expect(
          old.editor.read(() => {
            const last = $getRoot().getLastChild();
            return $isElementNode(last) ? last.getFormatType() : null;
          }),
        ).toBe('center');
      });
    });

    for (const [first] of ORDERS) {
      // A range from a head into a block of the next item, past that item's
      // head: the item keeps its blocks under a new empty head, so its
      // first block is not merged into the first item's head (a copy, which
      // lost a collaborator's typing in that block).
      for (const [name, at, rest] of [
        ['after the range in the block', 2, 'f!'],
        ['inside the block, in the range', 1, '!f'],
      ] as const) {
        test(`a range from a head into a block past the next item's head, while a peer types ${name} (lower id: ${first})`, () => {
          const {b, c, net} = markedRoom(version, ['ab', 'cd'], first);
          b.update(() => {
            $getListItemHead($item('ab'))!.insertAfter(
              $createParagraphNode().append($createTextNode('xy')),
            );
            $getListItemHead($item('cd'))!.insertAfter(
              $createParagraphNode().append($createTextNode('ef')),
            );
          });
          net.sync();
          b.online = false;
          c.online = false;
          b.update(() => {
            const s = $text('ab').select(1, 1);
            s.focus.set($text('ef').getKey(), 1, 'text');
            s.removeText();
          });
          c.update(() => {
            $text('ef').select(at, at).insertText('!');
          });
          b.online = true;
          c.online = true;
          net.sync();
          const expected = `list(listitem(paragraph("a")) listitem(paragraph() paragraph(${JSON.stringify(rest)})))`;
          expect(b.describe()).toBe(expected);
          expect(c.describe()).toBe(expected);
          const fresh = net.add('d', {blocks: true});
          net.sync();
          expect(fresh.describe()).toBe(expected);
          expect(fresh.localYjsUpdates).toBe(0);
        });
      }

      test(`typing at the end of an item's text while a peer gives it its first block is kept (lower id: ${first})`, () => {
        const {b, c, net} = markedRoom(version, ['first', 'second'], first);
        b.online = false;
        c.online = false;
        b.update(() => {
          $item('first').append(
            $createParagraphNode().append($createTextNode('A block')),
          );
        });
        c.update(() => {
          $text('first').select(5, 5).insertText('!');
        });
        b.online = true;
        c.online = true;
        net.sync();
        expect(b.describe()).toBe(c.describe());
        expect(b.describe()).toContain('!');
        const fresh = net.add('d', {blocks: true});
        net.sync();
        expect(fresh.describe()).toBe(b.describe());
        expect(fresh.localYjsUpdates).toBe(0);
        // v1 orders the block before the typing for one order of client
        // ids: the typing is then a line after the block.
        expect(b.describe()).toBe(
          version === 1 && first === 'b'
            ? 'list(listitem(paragraph("first") paragraph("A block") paragraph("!")) listitem(paragraph("second")))'
            : 'list(listitem(paragraph("first!") paragraph("A block")) listitem(paragraph("second")))',
        );
        if (version === 1) {
          // No text node is left empty in the shared item.
          const list = (
            (b.sharedRoot as XmlText).toDelta() as {insert: XmlText}[]
          )[0].insert;
          const item = (list.toDelta() as {insert: XmlText}[])[0].insert;
          const delta = item.toDelta() as {insert: unknown}[];
          delta.forEach((op, i) => {
            if (op.insert instanceof YMap) {
              expect(typeof (delta[i + 1] || {}).insert).toBe('string');
            }
          });
        }
        // Both keep editing the item.
        c.update(() => {
          $text('A block').select(0, 0).insertText('>');
        });
        b.update(() => {
          $text('first').select(0, 0).insertText('<');
        });
        net.sync();
        expect(b.describe()).toBe(c.describe());
        expect(b.describe()).toContain('"<first');
        expect(b.describe()).toContain('">A block"');
      });
    }

    test('a block added in the same tick as the mark is stored', () => {
      const net = createNetwork(version);
      const b = net.add('b', {blocks: true});
      seedList(b, ['first', 'second']);
      net.add('c', {blocks: true});
      net.sync();
      allowListItemBlocks__EXPERIMENTAL(b.sharedRoot);
      b.editor.update(() => {
        $item('first').append(
          $createParagraphNode().append($createTextNode('A block')),
        );
      });
      b.flush();
      net.sync();
      const expected =
        'list(listitem(paragraph("first") paragraph("A block")) listitem(paragraph("second")))';
      expect(b.describe()).toBe(expected);
      expect(net.peers[1].describe()).toBe(expected);
    });
  });
}
