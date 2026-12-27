/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A collaborator joins two blocks, which gives the marker they keep the block
// id of the first, and the change arrives while a local update of the second
// waits to commit. The binding took the new id for that block before it read
// the join: two blocks showed one id, BlockIdExtension renamed one, the
// rename was not written but read back, and so on until the cap on such reads.

import {$getBlockId} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
} from '@lexical/list';
import {$findMatchingParent} from '@lexical/utils';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {afterEach, describe, expect, test, vi} from 'vitest';

import {
  expectConverged,
  type NodeEntry,
  NODES,
  type Peer,
  setup,
} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {$textOf} from '../../utils/listItemOps';

const $li = (s: string) => $createListItemNode().append($createTextNode(s));
const $p = (s: string) => $createParagraphNode().append($createTextNode(s));
/** The list item `s` is in, else its paragraph. */
const $blockOf = (s: string): ElementNode => {
  const line = $textOf(s).getParentOrThrow();
  const item = $findMatchingParent(line, $isListItemNode);
  return item ?? line;
};
/** Join the text of the block of `s` to the end of the one before it. */
const $join = (s: string) => {
  const item = $blockOf(s);
  const line = $textOf('First').getParentOrThrow();
  line.append(...$textOf(s).getParentOrThrow().getChildren());
  item.remove();
};
/** The ids more than one block of the document shows. */
const $repeatedIds = (): string[] => {
  const seen = new Set<string>();
  const repeated: string[] = [];
  const visit = (node: ElementNode) => {
    for (const child of node.getChildren()) {
      const id = $getBlockId(child);
      if (id) {
        if (seen.has(id)) {
          repeated.push(id);
        }
        seen.add(id);
      }
      if ($isElementNode(child)) {
        visit(child);
      }
    }
  };
  visit($getRoot());
  return repeated;
};

const $items = () =>
  $createListNode('number').append($li('First'), $li('Note'), $li('Next'));
const EDITS: [string, readonly NodeEntry[], () => LexicalNode[], () => void][] =
  [
    [
      'list items: types in the second',
      NODES,
      () => [$items()],
      () => void $textOf('Note').spliceText(4, 0, '!'),
    ],
    [
      'list items: adds one after them',
      NODES,
      () => [$items()],
      () => void $blockOf('Note').insertAfter($li('b')),
    ],
    [
      'list items: adds a block to the second',
      BLOCK_ITEM_NODES,
      () => [$items()],
      () => void $blockOf('Note').append($p('b')),
    ],
    [
      'paragraphs: types in the second',
      NODES,
      () => [$p('First'), $p('Note'), $p('Next')],
      () => void $textOf('Note').spliceText(4, 0, '!'),
    ],
  ];

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([[[1, 2]], [[2, 1]]])('ids %j', ids => {
  test.each(EDITS)(
    'a join of two blocks applied before a local update commits is read once (%s)',
    async (_name, nodes, $blocks, $edit) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await setup(() => void $getRoot().append(...$blocks()), {
        ids,
        nodes,
        withBlockIds: true,
      });
      const repeated: string[] = [];
      const repairs: Peer[] = [];
      for (const peer of t.peers) {
        peer.editor.registerUpdateListener(({editorState, tags}) => {
          repeated.push(...editorState.read($repeatedIds));
          if (tags.has('block-id-repair')) {
            repairs.push(peer);
          }
        });
      }
      t.offline();
      t.a.update(() => $join('Note'));
      // Committed only once the change has been applied to the document.
      t.b.editor.update($edit);
      await t.sync();
      await expectConverged(t.peers);
      expect(repeated).toEqual([]);
      expect(repairs).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    },
  );
});
