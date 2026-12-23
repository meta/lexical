/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A typed character changes one text node: the update that types a key
// after a local edit, the node structure normalization the binding
// registers included, steps over as many siblings in a document of 5,000
// blocks as in one of 200. Before, that normalization checked every
// top-level block for an inline child to wrap in every update, so the cost
// of a key grew with the document. The first key after a collaborator's
// change was read, or after any update without transforms, still checks
// every top-level block once (the read's state is not known to be
// normalized): the keys measured here are the ones after a local edit.
// Counts, not time.

import {$createListItemNode, $createListNode} from '@lexical/list';
import {
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  ElementNode,
  type LexicalNode,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {afterEach, expect, test, vi} from 'vitest';

import {$p, setup} from '../utils/harness';

afterEach(() => {
  vi.restoreAllMocks();
});

function $doc(blocks: number) {
  const root = $getRoot();
  for (let i = 0; i < blocks; i++) {
    if (i % 50 === 25) {
      root.append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode(`item ${i} a`)),
          $createListItemNode().append($createTextNode(`item ${i} b`)),
        ),
      );
    } else {
      root.append($p(`line ${i} of text`));
    }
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
 * The sibling steps of the next update of `client`: each node a walk over
 * a parent's children reaches (getNextSibling, getPreviousSibling, and each
 * child getChildren returns).
 */
function siblingSteps(client: Client, update: () => void): number {
  let n = 0;
  // LexicalNode's prototype (the class is exported as a type).
  const proto = Object.getPrototypeOf(ElementNode.prototype) as Record<
    string,
    (this: LexicalNode, ...args: unknown[]) => unknown
  >;
  for (const name of ['getNextSibling', 'getPreviousSibling']) {
    const original = proto[name];
    vi.spyOn(proto, name).mockImplementation(function (this: LexicalNode) {
      n++;
      return original.call(this);
    });
  }
  const elementProto = ElementNode.prototype as unknown as {
    getChildren: (this: ElementNode) => LexicalNode[];
  };
  const getChildren = elementProto.getChildren;
  vi.spyOn(elementProto, 'getChildren').mockImplementation(function (
    this: ElementNode,
  ) {
    const children = getChildren.call(this);
    n += children.length;
    return children;
  });
  client.update(update);
  vi.restoreAllMocks();
  return n;
}

async function count(blocks: number, remote: boolean) {
  const t = await setup(() => $doc(blocks));
  const keyAt = (i: number) =>
    t.b.read(() =>
      ($getRoot().getChildAtIndex(i) as ElementNode)
        .getFirstChildOrThrow()
        .getKey(),
    );
  const middle = keyAt(Math.floor(blocks / 2) + 1);
  // A first key after the load, and a structural edit near the top: the
  // keys measured below are the ones that follow.
  t.b.update(() => $type(middle, 4, 'x'));
  t.b.update(() => {
    ($getRoot().getFirstChild() as ElementNode).selectEnd();
    const s = $getSelection();
    if ($isRangeSelection(s)) {
      s.insertParagraph();
    }
  });
  if (remote) {
    // A collaborator types near the end, read by this client.
    const end = t.a.read(() =>
      ($getRoot().getChildAtIndex(blocks - 3) as ElementNode)
        .getFirstChildOrThrow()
        .getKey(),
    );
    await t.sync();
    t.a.update(() => $type(end, 2, 'peer'));
    await t.sync();
    // The first local key after a read checks every top-level block once
    // (see the header) and is not measured; the key measured below is the
    // one after it.
    t.b.update(() => $type(middle, 5, 'y'));
  }
  // A selection change between two keys, as the browser reports one.
  t.b.update(() => ($getNodeByKey(middle) as TextNode).select(0, 0));
  const before = t.b.read(() => $getRoot().getTextContentSize());
  const n = siblingSteps(t.b, () => $type(middle, 6, 'k'));
  expect(t.b.read(() => $getRoot().getTextContentSize())).toBe(before + 1);
  await t.sync();
  expect(t.a.describe()).toBe(t.b.describe());
  expect(t.a.warnings).toEqual([]);
  expect(t.b.warnings).toEqual([]);
  return n;
}

for (const remote of [false, true]) {
  test(`a typed character${remote ? ', after a collaborator typed elsewhere' : ''}: the update's walks over children do not grow with the document`, async () => {
    const small = await count(200, remote);
    const big = await count(5000, remote);
    expect(small).toBeGreaterThan(0);
    expect(big).toBe(small);
  }, 120_000);
}
