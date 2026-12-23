/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A typed character, after an earlier edit wrote many nodes (a format over
// many blocks, a find and replace, a paste, a collaborator's large edit):
// the binding's update listener checks for nodes the commit replaced without
// marking them dirty (a state set whole, see $replacedNodes) by looking only
// at the nodes the key's commit wrote, as many in a document of 5,000 blocks
// as in one of 1,000. Before, that check read every entry written to the
// node map since its last compaction, in the state before and the state
// after: up to half the document's nodes on each key. Counts, not time, and
// only the check's own: the rest of the update is not this test's.
//
// Both sizes are past 1,000 nodes, where Lexical's node map is
// copy-on-write (its GenMap); below that it is a plain Map that Lexical
// copies whole in every commit, and the listener reads it whole too.

import {
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  ElementNode,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {afterEach, expect, test, vi} from 'vitest';

import {$replacedNodes} from '../../internal/Binding';
import {$p, setup} from '../utils/harness';

afterEach(() => {
  vi.restoreAllMocks();
});

function $doc(blocks: number) {
  const root = $getRoot();
  for (let i = 0; i < blocks; i++) {
    root.append($p(`line ${i} of text`));
  }
}

const $type = (key: NodeKey, offset: number, text: string) => {
  ($getNodeByKey(key) as TextNode).select(offset, offset);
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertText(text);
  }
};

type Client = Awaited<ReturnType<typeof setup>>['a'];

/**
 * The node map lookups (`get`, `has`) of the listener's check for replaced
 * nodes on the commit of the next update of `client`: `$replacedNodes`, run
 * again on that commit's states and dirty sets.
 */
function lookups(client: Client, update: () => void): number {
  let payload: Parameters<typeof $replacedNodes> | null = null;
  const unregister = client.editor.registerUpdateListener(
    ({dirtyElements, dirtyLeaves, prevEditorState, editorState}) => {
      payload = [dirtyElements, dirtyLeaves, prevEditorState, editorState];
    },
  );
  client.update(update);
  unregister();
  expect(payload).not.toBe(null);
  const commit = payload!;
  let n = 0;
  const map = commit[3]._nodeMap as Map<NodeKey, unknown>;
  const proto = Object.getPrototypeOf(map) as Record<
    string,
    (this: Map<NodeKey, unknown>, ...args: unknown[]) => unknown
  >;
  for (const name of ['get', 'has']) {
    const original = proto[name];
    vi.spyOn(proto, name).mockImplementation(function (
      this: Map<NodeKey, unknown>,
      ...a: unknown[]
    ) {
      n++;
      return original.apply(this, a);
    });
  }
  const replaced = client.read(() => $replacedNodes(...commit));
  vi.restoreAllMocks();
  // A typed character replaces nothing it did not mark dirty.
  expect(replaced).toBe(null);
  return n;
}

const keyAt = (client: Client, i: number) =>
  client.read(() =>
    ($getRoot().getChildAtIndex(i) as ElementNode)
      .getFirstChildOrThrow()
      .getKey(),
  );

async function count(blocks: number, remote: boolean) {
  const t = await setup(() => $doc(blocks));
  const middle = keyAt(t.b, Math.floor(blocks / 2) + 1);
  // An edit that writes a fifth of the blocks, here or by a collaborator.
  (remote ? t.a : t.b).update(() => {
    $getRoot()
      .getChildren()
      .forEach((block, i) => {
        if (i % 5 === 0 && block instanceof ElementNode) {
          const text = block.getFirstChild();
          if ($isTextNode(text)) {
            text.toggleFormat('bold');
          }
        }
      });
  });
  await t.sync();
  // A first key after it; the key measured is the one that follows.
  t.b.update(() => $type(middle, 4, 'x'));
  const n = lookups(t.b, () => $type(middle, 5, 'k'));
  await t.sync();
  expect(t.a.describe()).toBe(t.b.describe());
  expect(t.a.warnings).toEqual([]);
  expect(t.b.warnings).toEqual([]);
  return n;
}

for (const remote of [false, true]) {
  test(`a typed character, after ${remote ? 'a collaborator' : 'an edit'} wrote many blocks: the listener's check for replaced nodes makes as many node map lookups at any length`, async () => {
    const small = await count(1000, remote);
    const big = await count(5000, remote);
    expect(small).toBeGreaterThan(0);
    expect(big).toBe(small);
  }, 120_000);
}

// The listener still finds the nodes of a state set whole: a state saved
// earlier and set again after edits shares the node map's snapshot with the
// current one but is not a clone of it, so each of its nodes that differs is
// written.
test('a state saved earlier and set again after edits: the collaborator gets it', async () => {
  const t = await setup(() => $doc(1500));
  const keys = [10, 20, 700, 1400].map(i => keyAt(t.b, i));
  t.b.update(() => $type(keys[0], 2, 'before'));
  const saved = t.b.editor.getEditorState();
  const expected = t.b.describe();
  for (const key of keys.slice(1)) {
    t.b.update(() => $type(key, 3, 'after'));
  }
  await t.sync();
  expect(t.a.describe()).toBe(t.b.describe());
  t.b.editor.setEditorState(saved.clone());
  await t.sync();
  expect(t.b.describe()).toBe(expected);
  expect(t.a.describe()).toBe(expected);
  expect(t.a.warnings).toEqual([]);
  expect(t.b.warnings).toEqual([]);
});
