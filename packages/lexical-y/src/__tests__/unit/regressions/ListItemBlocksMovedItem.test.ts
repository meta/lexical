/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Two people move one list item at once, which leaves two copies of it, both
// under one name (D150). Readers give a block that names it to the later copy.
// Where a block is stored past another item, and one of the two moves a copy
// again, that person kept showing the block in the copy it was in, and
// everyone else, and a reload, in the other one. Now the list is read again
// after such an edit, and nothing else is stored than before.

import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  type ListItemNode,
  ListNode,
  registerList,
} from '@lexical/list';
import {$createQuoteNode} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $nodesOfType,
  $setCompositionKey,
  type LexicalNode,
} from 'lexical';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

import {YBinding} from '../../../internal/Binding';
import {expectConverged, type Peer, setup} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {$textOf, countLocalWrites, storedJSON} from '../../utils/listItemOps';

const $p = (s: string) => $createParagraphNode().append($createTextNode(s));
const $li = (s: string) => $createListItemNode().append($createTextNode(s));
const $items = () =>
  $nodesOfType(ListNode)
    .flatMap(list => list.getChildren())
    .filter($isListItemNode);
const $itemOf = (s: string) =>
  $textOf(s).getParentOrThrow().getParentOrThrow() as ListItemNode;
const $noteOf = () => $textOf('note').getParentOrThrow();
const li = (...s: string[]) =>
  `listitem(${s.map(x => `paragraph(${JSON.stringify(x)})`).join(' ')})`;

// The self-check reads what shows something else again. It is off by default
// in an app.
beforeEach(() => {
  vi.stubEnv('LEXICAL_Y_BENCH', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Counts the times an editor reads again what it wrote. */
const countRereads = () =>
  vi.spyOn(
    YBinding.prototype as unknown as {$rereadRefused: () => unknown},
    '$rereadRefused',
  ).mock.calls;

const WHERE: [string, (list: ListNode) => LexicalNode][] = [
  ['the root', list => list],
  [
    'a shadow-root quote',
    list => $createQuoteNode({shadowRoot: true}).append(list),
  ],
];
const IDS = [
  [1, 2],
  [2, 1],
];
const CASES = WHERE.flatMap(([where, $in]) =>
  IDS.flatMap(ids =>
    [false, true].map(blockIds => ({$in, blockIds, ids, where})),
  ),
);

describe.each(CASES)('a list in $where (ids $ids, block ids $blockIds)', c => {
  const shown = (...items: string[]) => {
    const list = `list[bullet](${items.join(' ')})`;
    return c.where === 'the root' ? list : `quote(${list})`;
  };
  /** Two copies of `B`, the later one with a block stored past `new`. */
  async function twoCopies() {
    const t = await setup(
      () =>
        void $getRoot().append(
          c.$in($createListNode('bullet').append($li('A'), $li('B'))),
        ),
      {
        ids: c.ids,
        nodes: BLOCK_ITEM_NODES,
        prepare: editor => void registerList(editor),
        withBlockIds: c.blockIds,
      },
    );
    const crossing = t.peers.find(peer => peer.doc.clientID === 2)!;
    const other = t.peers.find(peer => peer !== crossing)!;
    t.offline();
    crossing.update(() => void $itemOf('B').append($p('note')));
    other.update(() => void $itemOf('B').insertAfter($li('new')));
    await t.sync();
    await expectConverged(t.peers, shown(li('A'), li('B', 'note'), li('new')));
    t.offline();
    for (const peer of t.peers) {
      peer.update(() => void $itemOf('A').insertBefore($itemOf('B')));
    }
    await t.sync();
    await expectConverged(
      t.peers,
      shown(li('B'), li('B', 'note'), li('A'), li('new')),
    );
    t.offline();
    return t;
  }
  const $swap = () => {
    const [first, second] = $items();
    second.insertAfter(first);
  };

  const BEFORE = [li('B'), li('B', 'note'), li('A'), li('new')];

  test.each([0, 1])(
    'peer %i moves the first copy after the second: everyone sees the block in the same copy',
    async who => {
      const t = await twoCopies();
      const rereads = countRereads();
      const writes = countLocalWrites(t.peers[who]);
      t.peers[who].update($swap);
      // At once, before anyone else has the move, with one read and one write.
      expect(t.peers[who].describe()).toBe(shown(...BEFORE));
      await t.sync();
      await expectConverged(t.peers, shown(...BEFORE));
      expect(rereads.length).toBe(1);
      expect(writes()).toBe(1);
      const names = (peer: Peer) =>
        storedJSON(peer).match(/"(headId|owner)":"[^"]*"/g)!;
      // Both copies and the block keep the one name.
      expect(names(t.a).length).toBe(3);
      expect(new Set(names(t.a).map(s => s.split(':"')[1])).size).toBe(1);
      t.peers[who].undo();
      await t.sync();
      await expectConverged(t.peers, shown(...BEFORE));
      t.peers[who].binding.redo();
      await t.sync();
      await expectConverged(t.peers, shown(...BEFORE));
      expect(rereads.length).toBe(1);
    },
  );

  test('a copy that holds a block of its own comes between: both blocks show in it, for everyone', async () => {
    for (const who of [0, 1]) {
      const t = await twoCopies();
      t.a.update(() => void $items()[0].append($p('own')));
      await t.sync();
      await expectConverged(
        t.peers,
        shown(li('B', 'own'), li('B', 'note'), li('A'), li('new')),
      );
      t.peers[who].update($swap);
      await t.sync();
      await expectConverged(
        t.peers,
        shown(li('B'), li('B', 'own', 'note'), li('A'), li('new')),
      );
      t.peers[who].undo();
      await t.sync();
      await expectConverged(
        t.peers,
        shown(li('B', 'own'), li('B', 'note'), li('A'), li('new')),
      );
    }
  });

  const MEANWHILE: [string, (peer: Peer) => void, string[]][] = [
    [
      'types in the block',
      peer => peer.update(() => $textOf('note').spliceText(4, 0, '!')),
      [li('B'), li('B', 'note!'), li('A'), li('new')],
    ],
    [
      'adds a block to its item',
      peer => peer.update(() => void $noteOf().insertAfter($p('more'))),
      [li('B'), li('B', 'note', 'more'), li('A'), li('new')],
    ],
    [
      'moves the block to another item',
      peer => peer.update(() => void $itemOf('A').append($noteOf())),
      [li('B'), li('B'), li('A', 'note'), li('new')],
    ],
    [
      'makes the same move',
      peer => peer.update($swap),
      [li('B'), li('B'), li('B', 'note'), li('A'), li('new')],
    ],
  ];
  test.each(MEANWHILE)(
    'someone else %s at the same time: nothing is lost or repeated by the move',
    async (_name, $meanwhile, items) => {
      for (const who of [0, 1]) {
        const t = await twoCopies();
        const rereads = countRereads();
        t.peers[who].update($swap);
        $meanwhile(t.peers[1 - who]);
        await t.sync();
        await expectConverged(t.peers, shown(...items));
        expect(rereads.length).toBeLessThanOrEqual(2);
        rereads.length = 0;
      }
    },
  );

  test('the change of someone else arrives before the move commits: it is read once', async () => {
    for (const who of [0, 1]) {
      const t = await twoCopies();
      const rereads = countRereads();
      t.peers[1 - who].update(() => $textOf('note').spliceText(4, 0, '!'));
      t.peers[who].editor.update($swap);
      await t.sync();
      await expectConverged(
        t.peers,
        shown(li('B'), li('B', 'note!'), li('A'), li('new')),
      );
      expect(rereads.length).toBeLessThanOrEqual(1);
      rereads.length = 0;
    }
  });

  test('the caret stays in the block that goes to the other copy, and typing goes on there', async () => {
    const t = await twoCopies();
    t.a.update(() => {
      $textOf('note').select(2, 3);
      $swap();
    });
    const selected = () =>
      t.a.read(() => {
        const selection = $getSelection();
        return $isRangeSelection(selection)
          ? [
              selection.anchor.getNode().getTextContent(),
              selection.anchor.offset,
              selection.focus.offset,
            ]
          : null;
      });
    expect(t.a.describe()).toBe(shown(...BEFORE));
    expect(selected()).toEqual(['note', 2, 3]);
    t.a.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertText('T');
      }
    });
    await t.sync();
    const typed = shown(li('B'), li('B', 'noTe'), li('A'), li('new'));
    await expectConverged(t.peers, typed);
    expect(selected()).toEqual(['noTe', 3, 3]);
  });

  test('a composition in the block goes on, and is written once', async () => {
    const t = await twoCopies();
    let composed = '';
    t.a.update(() => {
      const text = $textOf('note');
      text.select(4, 4);
      composed = text.getKey();
      $setCompositionKey(composed);
    });
    t.a.update($swap);
    expect(t.a.describe()).toBe(shown(...BEFORE));
    expect(t.a.editor._compositionKey).toBe(composed);
    const writes = countLocalWrites(t.a);
    t.a.update(() => {
      const text = $textOf('note');
      text.setTextContent('noteX').select(5, 5);
    });
    t.a.update(() => $setCompositionKey(null));
    expect(writes()).toBe(1);
    await t.sync();
    await expectConverged(
      t.peers,
      shown(li('B'), li('B', 'noteX'), li('A'), li('new')),
    );
  });
});

test('editing a list without copies of an item reads nothing again', async () => {
  const rereads = countRereads();
  const t = await setup(
    () =>
      void $getRoot().append(
        $createListNode('bullet').append($li('A'), $li('B'), $li('C')),
      ),
    {
      // The block is added by the higher id, so it is stored past the new item.
      ids: [2, 1],
      nodes: BLOCK_ITEM_NODES,
      prepare: editor => void registerList(editor),
    },
  );
  t.offline();
  t.a.update(() => void $itemOf('B').append($p('note')));
  t.b.update(() => void $itemOf('B').insertAfter($li('new')));
  await t.sync();
  expect(storedJSON(t.a)).toMatch(/new.*note/);
  // The item of the block is moved.
  t.a.update(() => void $itemOf('A').insertBefore($itemOf('B')));
  t.b.update(() => void $itemOf('C').insertAfter($itemOf('B')));
  t.a.update(() => void $itemOf('new').append($p('more')));
  t.a.undo();
  t.b.undo();
  await t.sync();
  await expectConverged(t.peers);
  expect(rereads.length).toBe(0);
});

test('a block stored past an item is moved to a list in another container: it leaves the first one, for everyone', async () => {
  const $cell = (...items: ListItemNode[]) =>
    $createTableNode().append(
      $createTableRowNode().append(
        $createTableCellNode().append(
          $createListNode('bullet').append(...items),
        ),
      ),
    );
  const t = await setup(
    () =>
      void $getRoot().append(
        $cell($li('A'), $li('B')),
        $cell($li('C'), $li('D').append($p('other')), $li('E')),
      ),
    {ids: [3, 2, 1], nodes: BLOCK_ITEM_NODES},
  );
  t.offline();
  t.a.update(() => void $itemOf('C').append($p('note')));
  t.b.update(() => {
    ($itemOf('C').getParentOrThrow() as ListNode).setListType('check');
  });
  t.peers[2].update(() => void $itemOf('C').insertAfter($li('new')));
  await t.sync();
  t.a.update(
    () => void $itemOf('A').append($textOf('other').getParentOrThrow()),
  );
  t.a.update(() => void $itemOf('B').append($noteOf()));
  await t.sync();
  await expectConverged(t.peers);
  expect(t.b.describe().split('"note"').length).toBe(2);
  expect(t.b.describe()).toContain(li('B', 'note'));
});
