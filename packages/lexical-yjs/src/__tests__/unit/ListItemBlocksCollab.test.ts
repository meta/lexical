/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {$createListItemNode, $createListNode} from '@lexical/list';
import {
  $createTextNode,
  $getRoot,
  INSERT_PARAGRAPH_COMMAND,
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

/** The text node whose text contains `text`. */
function $text(text: string): TextNode {
  const node = $getRoot()
    .getAllTextNodes()
    .find(t => t.getTextContent().includes(text));
  if (node === undefined) {
    throw new Error(`No text node holds ${JSON.stringify(text)}`);
  }
  return node;
}

/** Type `insert` at offset `at` of the text node holding `text`. */
function $typeAt(text: string, at: number, insert: string): void {
  $text(text).select(at, at).insertText(insert);
}

/** An old (inline-item) peer seeds `ul > li("one"), li("two"), li("three")`. */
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

const INLINE3 = 'list(listitem("one") listitem("two") listitem("three"))';
const BLOCK3 =
  'list(listitem(paragraph("one")) listitem(paragraph("two")) listitem(paragraph("three")))';

function sharedList(version: 1 | 2, list: string): string {
  return version === 1 ? list : `root(${list})`;
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: inline-item and block-item clients in one doc`, () => {
    for (const structure of [false, true]) {
      describe(`block-item client ${structure ? 'with' : 'without'} NodeStructureExtension`, () => {
        test('opening an old doc writes nothing and reads every item as a head paragraph', () => {
          const net = createNetwork(version);
          const old = net.add('o');
          seedList(old);
          const updatesBefore = old.localYjsUpdates;
          const b = net.add('b', {blocks: true, structure});
          net.sync();
          expect(b.describe()).toBe(BLOCK3);
          expect(b.localYjsUpdates).toBe(0);
          expect(old.localYjsUpdates).toBe(updatesBefore);
          expect(b.shared()).toBe(sharedList(version, INLINE3));
        });

        test('an edit writes only the edited text: plain items keep the shape old clients store', () => {
          const net = createNetwork(version);
          const old = net.add('o');
          seedList(old);
          const b = net.add('b', {blocks: true, structure});
          net.sync();
          b.update(() => $typeAt('two', 3, '!'));
          net.sync();
          expect(b.shared()).toBe(
            sharedList(
              version,
              'list(listitem("one") listitem("two!") listitem("three"))',
            ),
          );
          expect(old.describe()).toBe(
            'list(listitem("one") listitem("two!") listitem("three"))',
          );
          expect(b.describe()).toBe(
            'list(listitem(paragraph("one")) listitem(paragraph("two!")) listitem(paragraph("three")))',
          );
          // The old client wrote nothing in reaction.
          expect(old.reactiveYjsUpdates).toBe(0);
          expect(b.reactiveYjsUpdates).toBe(0);
        });

        for (const order of ['old first', 'block-item first'] as const) {
          test(`concurrent typing in items survives the block-item client's edits (client ids: ${order})`, () => {
            const net = createNetwork(version);
            const ids = order === 'old first' ? [1, 2] : [2, 1];
            const old = net.add('o', {clientID: ids[0]});
            seedList(old);
            const b = net.add('b', {blocks: true, clientID: ids[1], structure});
            net.sync();
            old.online = false;
            b.online = false;
            // The old client types in an item the block-item client never
            // touches and in the one it edits; the block-item client edits
            // item two and splits item three.
            old.update(() => {
              $typeAt('one', 3, '1');
              $typeAt('two', 0, '<');
            });
            b.update(() => {
              $typeAt('two', 3, '>');
              $text('three').select(5, 5);
            });
            b.update(() => {
              $typeAt('three', 5, ' more');
            });
            old.online = true;
            b.online = true;
            net.sync();
            expect(old.describe()).toBe(
              'list(listitem("one1") listitem("<two>") listitem("three more"))',
            );
            expect(b.describe()).toBe(
              'list(listitem(paragraph("one1")) listitem(paragraph("<two>")) listitem(paragraph("three more")))',
            );
            // A fresh client of either kind reads the same document.
            const freshOld = net.add('p');
            const freshB = net.add('q', {blocks: true, structure});
            net.sync();
            expect(freshOld.describe()).toBe(old.describe());
            expect(freshB.describe()).toBe(b.describe());
            expect(freshOld.localYjsUpdates).toBe(0);
            expect(freshB.localYjsUpdates).toBe(0);
          });
        }

        test('an old client typing while the block-item client splits an item keeps both', () => {
          const net = createNetwork(version);
          const old = net.add('o');
          seedList(old, ['alpha beta']);
          const b = net.add('b', {blocks: true, structure});
          net.sync();
          old.online = false;
          b.online = false;
          old.update(() => $typeAt('alpha', 10, '!'));
          // Enter mid-text in the head: a new item before takes "alpha ".
          b.update(() => {
            $text('alpha').select(6, 6);
          });
          b.editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
          b.flush();
          expect(b.describe()).toBe(
            'list(listitem(paragraph("alpha ")) listitem(paragraph("beta")))',
          );
          old.online = true;
          b.online = true;
          net.sync();
          // v1 keeps the typing where it was: the text node left in the item
          // keeps its shared text. v2 diffs the list's children by position,
          // so the typing is kept in the first item, as when two inline-item
          // clients do the same.
          const [first, second] =
            version === 1 ? ['alpha ', 'beta!'] : ['alpha !', 'beta'];
          expect(old.describe()).toBe(
            `list(listitem("${first}") listitem("${second}"))`,
          );
          expect(b.describe()).toBe(
            `list(listitem(paragraph("${first}")) listitem(paragraph("${second}")))`,
          );
          expect(b.shared()).toBe(old.shared());
        });

        test('undo of a block-item edit restores the inline text', () => {
          const net = createNetwork(version);
          const old = net.add('o');
          seedList(old);
          const b = net.add('b', {blocks: true, structure});
          net.sync();
          b.update(() => $typeAt('two', 3, '!'));
          net.sync();
          old.update(() => $typeAt('one', 0, '>'));
          net.sync();
          b.undo();
          net.sync();
          expect(old.describe()).toBe(
            'list(listitem(">one") listitem("two") listitem("three"))',
          );
          expect(b.describe()).toBe(
            'list(listitem(paragraph(">one")) listitem(paragraph("two")) listitem(paragraph("three")))',
          );
          b.redo();
          net.sync();
          expect(old.describe()).toBe(
            'list(listitem(">one") listitem("two!") listitem("three"))',
          );
          expect(b.shared()).toBe(old.shared());
        });
      });
    }
  });
}
