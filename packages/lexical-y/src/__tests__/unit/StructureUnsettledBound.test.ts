/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The nodes a structural write must look at again (State#unsettled) stay
// bounded by the document: a container a collaborator removed takes its
// entry with it, a container stored under a new key takes its entry along,
// and a node a collaborator removed is no longer noted once no unit stores
// it. Before, a client that read a table inserted and removed 50 times kept
// an entry for every removed table cell, and the root's set kept the keys of
// every block a collaborator removed. A removed block also takes the notes
// of the elements it held that no unit stores (a link, a nested list):
// before, each paragraph with a link or list with a nested list a
// collaborator inserted and removed left their keys in the root's set on a
// client that only types.

import {$createLinkNode} from '@lexical/link';
import {$createListItemNode, $createListNode} from '@lexical/list';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import {
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {expect, test} from 'vitest';

import {$p, type Peer, setup} from '../utils/harness';

type Inner = {
  state: {
    unsettled: Map<NodeKey, Set<NodeKey>>;
    unitByKey: Map<NodeKey, unknown>;
    yByKey: Map<NodeKey, unknown>;
  };
};

/**
 * The entries of `peer`'s unsettled map for a container the editor no longer
 * holds, and the keys noted for nodes that neither the editor nor a unit
 * holds.
 */
function stale(peer: Peer): {containers: number; keys: number} {
  const state = (peer.binding as unknown as Inner).state;
  let containers = 0;
  let keys = 0;
  peer.read(() => {
    for (const [container, noted] of state.unsettled) {
      const node = $getNodeByKey(container);
      if (container !== 'root' && (node === null || !node.isAttached())) {
        containers++;
      }
      for (const key of noted) {
        const held = $getNodeByKey(key);
        if (
          (held === null || !held.isAttached()) &&
          !state.unitByKey.has(key) &&
          !state.yByKey.has(key)
        ) {
          keys++;
        }
      }
    }
  });
  return {containers, keys};
}

const $enterInFirst = () => {
  ($getRoot().getFirstChild() as ElementNode).selectEnd();
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertParagraph();
  }
};

for (const gc of [false, true]) {
  test(`removed containers and blocks are not kept noted, gc ${gc}`, async () => {
    const t = await setup(
      () => {
        for (let i = 0; i < 20; i++) {
          $getRoot().append($p(`line ${i}`));
        }
      },
      {gc},
    );
    for (let round = 0; round < 50; round++) {
      t.b.update(() => {
        $getRoot()
          .getChildAtIndex(5)!
          .insertAfter(
            $createTableNode().append(
              $createTableRowNode().append(
                $createTableCellNode().append($p(`cell ${round} a`)),
                $createTableCellNode().append($p(`cell ${round} b`)),
              ),
            ),
          );
      });
      await t.sync();
      t.b.update(() => {
        $getRoot().getChildAtIndex(6)!.remove();
      });
      await t.sync();
      t.b.update(() => {
        $getRoot()
          .getChildAtIndex(10)!
          .insertAfter($p(`added ${round}`));
      });
      await t.sync();
      t.b.update(() => {
        $getRoot().getChildAtIndex(11)!.remove();
      });
      await t.sync();
    }
    expect(stale(t.a)).toEqual({containers: 0, keys: 0});
    t.a.update($enterInFirst);
    await t.sync();
    expect(stale(t.a)).toEqual({containers: 0, keys: 0});
    expect(t.b.describe()).toBe(t.a.describe());
    const first = t.a.read(
      () => $getRoot().getFirstDescendant() as TextNode | null,
    );
    expect(first === null ? null : t.a.read(() => first.getTextContent())).toBe(
      'line 0',
    );
  }, 120_000);
}

const $typeInFirst = () => {
  ($getRoot().getFirstChild() as ElementNode).selectEnd();
  $getSelection()?.insertText('x');
};

for (const gc of [false, true]) {
  test(`elements a removed block held are not kept noted, gc ${gc}`, async () => {
    const t = await setup(
      () => {
        for (let i = 0; i < 20; i++) {
          $getRoot().append($p(`line ${i}`));
        }
      },
      {gc},
    );
    for (let round = 0; round < 50; round++) {
      t.b.update(() => {
        $getRoot()
          .getChildAtIndex(5)!
          .insertAfter(
            $p(`before ${round} `).append(
              $createLinkNode('https://example.com').append(
                $createTextNode(`link ${round}`),
              ),
            ),
          );
      });
      await t.sync();
      t.b.update(() => {
        $getRoot().getChildAtIndex(6)!.remove();
      });
      await t.sync();
      t.b.update(() => {
        $getRoot()
          .getChildAtIndex(10)!
          .insertAfter(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode(`item ${round}`)),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $createListItemNode().append(
                    $createTextNode(`nested ${round}`),
                  ),
                ),
              ),
            ),
          );
      });
      await t.sync();
      t.b.update(() => {
        $getRoot().getChildAtIndex(11)!.remove();
      });
      await t.sync();
      // This client only types: no structural write settles the root.
      t.a.update($typeInFirst);
      await t.sync();
    }
    expect(stale(t.a)).toEqual({containers: 0, keys: 0});
    t.a.update($enterInFirst);
    await t.sync();
    expect(stale(t.a)).toEqual({containers: 0, keys: 0});
    expect(t.b.describe()).toBe(t.a.describe());
  }, 120_000);
}
