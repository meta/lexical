/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The binding finds the nodes a commit replaced without marking them
// ($replacedNodes) by reading the node maps' nurseries, which hold every key
// written since the map was last compacted: after a large edit, about one
// per block. A commit that writes no node (a caret move) does not read
// them, and a typed character reads them once, not once for the unsettled
// keys of a structural write (State#unsettled) and once more for the write.
// A collaborator's change the binding reads marks every node it writes, so
// its commit does not read them either.
// Counted as lookups in the committed state's node map, after an edit that
// wrote every block.

import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type TextNode,
} from 'lexical';
import {expect, test} from 'vitest';

import {$p, setup} from '../utils/harness';

type Counted = {
  get: (key: string) => unknown;
  _nursery?: Map<string, unknown>;
};

async function lookups(blocks: number) {
  const t = await setup(() => {
    for (let i = 0; i < blocks; i++) {
      $getRoot().append($p(`line ${i} of text`));
    }
  });
  // A large edit: every line is written, so the nursery holds them.
  t.a.update(() => {
    for (const p of $getRoot().getChildren() as ElementNode[]) {
      (p.getFirstChild() as TextNode).toggleFormat('bold');
    }
  });
  await t.sync();
  const count = (fn: () => unknown) => {
    const map = t.a.editor.getEditorState()._nodeMap as unknown as Counted;
    const nursery = map._nursery === undefined ? 0 : map._nursery.size;
    let n = 0;
    const get = map.get;
    map.get = function (this: Counted, key: string) {
      n++;
      return get.call(this, key);
    };
    try {
      fn();
    } finally {
      delete (map as {get?: unknown}).get;
    }
    return {lookups: n, nursery};
  };
  /** count, for a read this client makes while `fn`'s promise runs. */
  const countAsync = async (fn: () => Promise<void>) => {
    const map = t.a.editor.getEditorState()._nodeMap as unknown as Counted;
    const nursery = map._nursery === undefined ? 0 : map._nursery.size;
    let n = 0;
    const get = map.get;
    map.get = function (this: Counted, key: string) {
      n++;
      return get.call(this, key);
    };
    try {
      await fn();
    } finally {
      delete (map as {get?: unknown}).get;
    }
    return {lookups: n, nursery};
  };
  const caret = count(() =>
    t.a.update(() => {
      ($getRoot().getChildAtIndex(blocks >> 1) as ElementNode).selectEnd();
    }),
  );
  const key = count(() =>
    t.a.update(() => {
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertText('x');
      }
    }),
  );
  await t.sync();
  // A collaborator's typed character, then its Enter, read by this client.
  const $middleText = () =>
    (
      $getRoot().getChildAtIndex(blocks >> 1) as ElementNode
    ).getFirstChild() as TextNode;
  const remoteKey = await countAsync(() => {
    t.b.update(() => $middleText().select(2, 2).insertText('y'));
    return t.sync();
  });
  const remoteEnter = await countAsync(() => {
    t.b.update(() => {
      $middleText().select(4, 4);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertParagraph();
      }
    });
    return t.sync();
  });
  expect(t.b.describe()).toBe(t.a.describe());
  return {caret, key, remoteEnter, remoteKey};
}

test("a caret move reads no nursery, a typed character reads it once, and a read of a collaborator's change reads none", async () => {
  const small = await lookups(200);
  const big = await lookups(5000);
  expect(big.key.nursery).toBeGreaterThan(4000);
  // A caret move: no read of the nurseries, at any length.
  expect(big.caret.lookups).toBe(small.caret.lookups);
  // A typed character: one read of the nurseries (the previous map's and
  // its clone's, which hold the same keys: two lookups per key), and the
  // lookups of the write itself, a few dozen.
  expect(big.key.lookups).toBeLessThan(2 * big.key.nursery + 100);
  // A collaborator's key and Enter, read: no read of the nurseries, only
  // the read's own lookups, a few dozen at any length.
  expect(big.remoteKey.nursery).toBeGreaterThan(4000);
  expect(big.remoteKey.lookups).toBeLessThan(100);
  expect(big.remoteEnter.lookups).toBeLessThan(100);
  expect(small.remoteKey.lookups).toBeLessThan(100);
}, 120_000);
