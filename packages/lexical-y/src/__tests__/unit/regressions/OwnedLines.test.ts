/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A block in a list item names its item (`owner`, the item's `headId`, D149,
// D150): what readers show where an item, a block or a name is gone, what an
// undo brings back, and who may open and seed such a document.

import {$createListItemNode, $createListNode} from '@lexical/list';
import {$createTableNodeWithDimensions} from '@lexical/table';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type ElementNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {REQUIRE_PREFIX} from '../../../internal/constants';
import {
  OWNED_LINES,
  OWNED_LINES_KEY,
  readRequirements,
} from '../../../internal/Layouts';
import {createYServerLayoutUpgrade} from '../../../internal/LayoutUpgrade';
import {checkYSession, describeYRoom} from '../../../server';
import {
  expectConverged,
  freshReader,
  NODES,
  type Peer,
  setup,
} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {$textOf, $type} from '../../utils/listItemOps';

const IDS: [number, number][] = [
  [11, 22],
  [22, 11],
];
const GATE = 'lexical-y-require:owned-lines-v1';

const $p = (s: string) => $createParagraphNode().append($createTextNode(s));
const $li = (s: string, ...blocks: ElementNode[]) =>
  $createListItemNode().splice(0, 0, [$p(s), ...blocks]);
const $item = (i = 1) =>
  ($getRoot().getFirstChildOrThrow() as ElementNode).getChildAtIndex(
    i,
  ) as ElementNode;
const $seed =
  (...blocks: string[]) =>
  () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $li('First'),
        $li('Note', ...blocks.map($p)),
        $li('Next'),
      ),
    );
const li = (...s: string[]) =>
  `listitem(${s.map(x => `paragraph(${JSON.stringify(x)})`).join(' ')})`;
const list = (...items: string[]) => `list[bullet](${items.join(' ')})`;
const $room = (ids: [number, number], ...blocks: string[]) =>
  setup($seed(...blocks), {ids, nodes: BLOCK_ITEM_NODES});
const root = (peer: Peer) => peer.doc.get('lexical-y') as Y.Node;

describe.each(IDS)('blocks that name their item (ids %o)', (...ids) => {
  test('two people each add the first extra paragraph: both stay in the item', async () => {
    const t = await $room(ids);
    t.offline();
    t.a.update(() => $item().append($p('one')));
    t.b.update(() => $item().append($p('two')));
    await t.sync();
    await expectConverged(t.peers);
    expect([
      list(li('First'), li('Note', 'one', 'two'), li('Next')),
      list(li('First'), li('Note', 'two', 'one'), li('Next')),
    ]).toContain(t.a.describe());
  });

  test('a paragraph added while a collaborator adds an item right after: it stays in its item', async () => {
    const t = await $room(ids);
    t.offline();
    t.a.update(() => $item().append($p('book')));
    t.b.update(() => $item().insertAfter($li('New')));
    await t.sync();
    await expectConverged(
      t.peers,
      list(li('First'), li('Note', 'book'), li('New'), li('Next')),
    );
    // A later edit of the item keeps both, and what is typed in the block.
    t.offline();
    t.a.update(() => $item().append($p('more')));
    t.b.update(() => $type('book', 2));
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe()).toContain(li('Note', 'bo!ok', 'more'));
  });

  test('an item deleted while a collaborator adds a paragraph to it: undo gives it back with the paragraph', async () => {
    const t = await $room(ids);
    t.offline();
    t.a.update(() => $item().remove());
    t.b.update(() => $item().append($p('book')));
    await t.sync();
    await expectConverged(
      t.peers,
      `${list(li('First'))} / paragraph("book") / ${list(li('Next'))}`,
    );
    t.a.undo();
    await t.sync();
    await expectConverged(
      t.peers,
      list(li('First'), li('Note', 'book'), li('Next')),
    );
  });

  test('the same, where the paragraph arrives only after the undo', async () => {
    const t = await $room(ids);
    t.offline();
    t.b.update(() => $item().append($p('book')));
    t.a.update(() => $item().remove());
    t.a.undo();
    await t.sync();
    await expectConverged(
      t.peers,
      list(li('First'), li('Note', 'book'), li('Next')),
    );
  });

  test('an item deleted while a collaborator types in its block: undo restores the item, and the typing is kept', async () => {
    const t = await $room(ids, 'book');
    t.offline();
    t.a.update(() => $item().remove());
    t.b.update(() => $type('book', 2));
    await t.sync();
    await expectConverged(t.peers);
    t.a.undo();
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe()).toContain('"Note"');
    expect(t.a.describe().split('!').length).toBe(2);
  });

  test('joining an item into the one before keeps the blocks of both, and what is typed in them', async () => {
    const t = await $room(ids, 'book');
    t.offline();
    t.a.update(() => {
      const [prev, item] = [$item(0), $item(1)];
      prev.append(...item.getChildren());
      item.remove();
    });
    t.b.update(() => $type('book', 2));
    await t.sync();
    await expectConverged(
      t.peers,
      list(li('First', 'Note', 'bo!ok'), li('Next')),
    );
  });

  test('a table and the paragraph after it stay in the item through a join of its first paragraph', async () => {
    const t = await setup(
      () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('First'),
            $li('Note', $p('one'), $createTableNodeWithDimensions(1, 1, false)),
          ),
        ),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    t.offline();
    t.a.update(() => {
      const head = $item().getFirstChildOrThrow() as ElementNode;
      const one = head.getNextSibling() as ElementNode;
      head.append(...one.getChildren());
      one.remove();
    });
    t.b.update(() => $item().append($p('after')));
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe()).toMatch(
      /listitem\(paragraph\("Noteone"\) table\(.*\) paragraph\("after"\)\)/,
    );
  });

  // Known limit (D153): the merge takes the marker the new block names.
  test('two items merged while a collaborator adds a block to the second: no text is lost', async () => {
    const t = await $room(ids);
    t.offline();
    t.a.update(() => {
      const [prev, item] = [$item(0), $item(1)];
      (prev.getFirstChildOrThrow() as ElementNode).append(
        ...(item.getFirstChildOrThrow() as ElementNode).getChildren(),
      );
      item.remove();
    });
    t.b.update(() => $item().append($p('book')));
    await t.sync();
    await expectConverged(t.peers);
    const text = t.a.read(() => $getRoot().getTextContent());
    for (const s of ['First', 'Note', 'book', 'Next']) {
      expect(text.split(s).length).toBe(2);
    }
  });

  test('items removed and joined leave nothing that comes back later', async () => {
    const t = await $room(ids, 'book');
    t.a.update(() => $item().remove());
    await t.sync();
    t.b.update(() => $textOf('Next').select(0, 0).insertText('?'));
    await t.sync();
    await expectConverged(t.peers, list(li('First'), li('?Next')));
    t.b.undo();
    t.a.undo();
    await t.sync();
    await expectConverged(
      t.peers,
      list(li('First'), li('Note', 'book'), li('Next')),
    );
  });
});

describe('who may open and seed it', () => {
  test('plain items need nothing new; the first block closes the document to older readers, also after an undo', async () => {
    const t = await $room([11, 22]);
    expect(root(t.a).getAttr(GATE)).toBeUndefined();
    expect((await freshReader(t.a, NODES)).binding.status).toBe('active');
    t.a.update(() => $item().append($p('book')));
    await t.sync();
    const bytes = Y.encodeStateAsUpdate(t.a.doc);
    // A release that knows requirements but not this one.
    expect(readRequirements(root(t.a), new Set()).unknown).toEqual([
      'owned-lines-v1',
    ]);
    // This release, in an editor whose items cannot hold blocks.
    const inline = await freshReader(t.a, NODES);
    expect(inline.binding.status).toBe('readonly');
    expect(Y.encodeStateAsUpdate(inline.doc)).toEqual(bytes);
    expect((await freshReader(t.a)).binding.status).toBe('active');
    t.a.undo();
    await t.sync();
    await expectConverged(t.peers);
    expect(root(t.a).getAttr(GATE)).toBe(true);
  });

  test('the same content seeds the same bytes, and two seeds show it once', async () => {
    const a = await $room([11, 22], 'book');
    const b = await $room([33, 44], 'book');
    expect(Y.encodeStateAsUpdate(a.a.doc)).toEqual(
      Y.encodeStateAsUpdate(b.a.doc),
    );
    Y.applyUpdate(a.a.doc, Y.encodeStateAsUpdate(b.a.doc), 'load');
    await a.sync();
    await expectConverged(
      a.peers,
      list(li('First'), li('Note', 'book'), li('Next')),
    );
  });

  test('a never-seeded room whose content needs it refuses a client that would seed it another way', () => {
    const doc = new Y.Doc();
    const describe_ = (requires?: readonly string[]) =>
      describeYRoom(doc, {
        incarnation: 'inc-1',
        inherited: false,
        requires,
        seedContract: 4,
      });
    const current = createYServerLayoutUpgrade().handshake({
      generation: null,
      material: false,
    });
    const older = {...current, features: []};
    // Nothing recorded yet: both would be told to seed it.
    expect(checkYSession(describe_(), older)).toMatchObject({initialize: true});
    const needs = describe_(['owned-lines-v1']);
    expect(needs.pristine).toBe(true);
    expect(checkYSession(needs, older)).toEqual({
      reason: 'requires',
      verdict: 'refuse-layout',
    });
    expect(checkYSession(needs, current)).toMatchObject({initialize: true});
    expect(checkYSession(needs, null).verdict).toBe('legacy');
  });
});

test('the key of the requirement, written whole, is its prefix and name', () => {
  expect(OWNED_LINES_KEY).toBe(REQUIRE_PREFIX + OWNED_LINES);
});
