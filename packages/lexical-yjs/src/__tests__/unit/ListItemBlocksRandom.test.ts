/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Randomized edits by inline-item and block-item clients in one document:
// after every exchange, every client holds the same document as a fresh
// client of its kind reads, both kinds hold the same text in the same items,
// and no client writes in reaction to another's change.

import {
  $createListItemNode,
  $createListNode,
  ListItemNode,
} from '@lexical/list';
import {$createQuoteNode} from '@lexical/rich-text';
import {$getNearestNodeOfType} from '@lexical/utils';
import {allowListItemBlocks__EXPERIMENTAL} from '@lexical/yjs';
import {
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isTextNode,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {Network, type Peer} from './utils/listItemBlocksPeers';

let network: Network | null = null;
afterEach(() => {
  if (network !== null) {
    network.dispose();
    network = null;
  }
});

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The tree as an inline-item client holds it: a head's content inline. */
function $inlineShape(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return JSON.stringify(node.getTextContent());
  }
  if ($isLineBreakNode(node)) {
    return 'br';
  }
  if ($isElementNode(node)) {
    let children = node.getChildren();
    if (node.getType() === 'listitem' && $isParagraphNode(children[0])) {
      children = [...children[0].getChildren(), ...children.slice(1)];
    }
    // Adjacent text nodes of one format read as one run either way.
    return `${node.getType()}(${children.map($inlineShape).join(' ')})`;
  }
  return node.getType();
}

function inlineShape(peer: Peer): string {
  peer.flush();
  return peer.editor.read(() =>
    $getRoot().getChildren().map($inlineShape).join(' / '),
  );
}

function randomEdit(peer: Peer, random: () => number): void {
  const pick = random();
  peer.update(() => {
    const texts = $getRoot().getAllTextNodes();
    if (texts.length === 0) {
      return;
    }
    const text = texts[Math.floor(random() * texts.length)];
    const offset = Math.floor(random() * (text.getTextContentSize() + 1));
    text.select(offset, offset);
    const selection = text.select(offset, offset);
    if (pick < 0.7) {
      selection.insertText(String.fromCharCode(97 + Math.floor(random() * 26)));
    } else if (pick >= 0.93) {
      // Remove the item, keeping at least one.
      const item = $getNearestNodeOfType(text, ListItemNode);
      if (item !== null && item.getParentOrThrow().getChildrenSize() > 1) {
        item.remove();
      }
    } else if (pick >= 0.85 && offset > 0) {
      text.spliceText(offset - 1, 1, '', true);
    }
  });
  if (pick >= 0.7 && pick < 0.85) {
    peer.editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
  }
  peer.flush();
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: random edits by both kinds of client`, () => {
    for (let seed = 1; seed <= 16; seed++) {
      test(`seed ${seed}`, () => {
        network = new Network(version);
        const net = network;
        const random = mulberry32(seed);
        const old = net.add('o', {clientID: 10 + (seed % 2)});
        old.update(() => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('alpha beta')),
                $createListItemNode().append($createTextNode('gamma')),
                $createListItemNode().append($createTextNode('delta epsilon')),
              ),
            );
        });
        const b = net.add('b', {blocks: true, clientID: 11 - (seed % 2)});
        const c = net.add('c', {blocks: true, clientID: 12});
        net.sync();
        const peers = [old, b, c];
        for (let round = 0; round < 12; round++) {
          for (const peer of peers) {
            peer.online = random() < 0.6;
          }
          for (let i = 0; i < 3; i++) {
            const peer = peers[Math.floor(random() * peers.length)];
            if (peer === old) {
              randomEdit(peer, random);
            } else {
              // Blocks a block-item client adds to an item move out of it:
              // the document is not marked.
              randomBlockEdit(peer, random);
            }
          }
          for (const peer of peers) {
            peer.online = true;
          }
          net.sync();
          const shape = inlineShape(old);
          for (const peer of peers) {
            expect(peer.shared()).toBe(old.shared());
            expect(inlineShape(peer)).toBe(shape);
            expect(peer.reactiveYjsUpdates).toBe(0);
          }
        }
        const freshOld = net.add('p');
        const freshB = net.add('q', {blocks: true});
        net.sync();
        expect(freshOld.describe()).toBe(old.describe());
        expect(freshB.describe()).toBe(b.describe());
        expect(c.describe()).toBe(b.describe());
        expect(freshOld.localYjsUpdates + freshB.localYjsUpdates).toBe(0);
      });
    }
  });
}

function randomBlockEdit(peer: Peer, random: () => number): void {
  const pick = random();
  if (pick < 0.75) {
    randomEdit(peer, random);
    return;
  }
  peer.update(() => {
    const items = $getRoot()
      .getAllTextNodes()
      .map(t => $getNearestNodeOfType(t, ListItemNode))
      .filter((item): item is ListItemNode => item !== null);
    if (items.length === 0) {
      return;
    }
    const item = items[Math.floor(random() * items.length)];
    if (pick < 0.9 || item.getChildrenSize() < 2) {
      // Add a block after the head or at the end of the item.
      const quote = $createQuoteNode().append($createTextNode('q'));
      if (random() < 0.5) {
        item.getFirstChildOrThrow().insertAfter(quote);
      } else {
        item.append(quote);
      }
    } else {
      item.getLastChildOrThrow().remove();
    }
  });
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: random edits with blocks in items (marked document)`, () => {
    for (let seed = 1; seed <= 12; seed++) {
      test(`seed ${seed}`, () => {
        network = new Network(version);
        const net = network;
        const random = mulberry32(1000 + seed);
        const b = net.add('b', {blocks: true, clientID: 20 + (seed % 2)});
        b.update(() => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append($createTextNode('alpha beta')),
                $createListItemNode().append($createTextNode('gamma')),
              ),
            );
        });
        allowListItemBlocks__EXPERIMENTAL(b.sharedRoot);
        const c = net.add('c', {
          blocks: true,
          clientID: 21 - (seed % 2),
          structure: true,
        });
        net.sync();
        const peers = [b, c];
        let sawItemBlocks = false;
        for (let round = 0; round < 12; round++) {
          for (const peer of peers) {
            peer.online = random() < 0.6;
          }
          for (let i = 0; i < 3; i++) {
            randomBlockEdit(peers[Math.floor(random() * peers.length)], random);
          }
          for (const peer of peers) {
            peer.online = true;
          }
          net.sync();
          expect(c.shared()).toBe(b.shared());
          expect(c.describe()).toBe(b.describe());
          sawItemBlocks =
            sawItemBlocks || /listitem\([^/]*quote\(/.test(b.describe());
        }
        expect(sawItemBlocks).toBe(true);
        const fresh = net.add('d', {blocks: true});
        net.sync();
        expect(fresh.describe()).toBe(b.describe());
        expect(fresh.localYjsUpdates).toBe(0);
      });
    }
  });
}
