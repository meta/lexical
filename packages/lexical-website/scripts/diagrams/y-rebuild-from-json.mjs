/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// docs/collaboration/y-storage.md, "Why JSON is not a backup": a tab that
// holds unsent edits reconnects to a room loaded from its Yjs state, and to
// one rebuilt from its JSON, with and without a new incarnation. Pinned by
// packages/lexical-y/src/__tests__/unit/StoragePage.test.ts.

/** @type {import('./draw.mjs').Diagram} */
export default {
  description:
    "An offline tab holds a copy of a room and an edit the room never received. If the room is loaded from its stored Yjs state, it holds the same items with the same ids, and when the tab syncs it sends only what the room lacks: its own edit, which merges. If the room is rebuilt from a JSON snapshot instead, seedYState writes the same text as new items, under the seed's own client id. The tab's copy then holds items the room lacks, every one of them: with no fence, its sync sends them all, and the content shows twice. With a new incarnation, the server's handshake answers the tab as stale; it hands its edits off instead of syncing, and the offline layer replays them by block id.",
  narrow: {
    height: 684,
    place(d) {
      d.group(0, 0, 350, 300, 'Loaded from its Yjs state');
      d.store(14, 36, 322, 70, 'The stored state', [
        "Ana's and Bo's items, by id",
      ]);
      d.arrow(
        [
          [175, 106],
          [175, 140],
        ],
        {at: [183, 128], inside: true, text: 'createYDoc(stored)'},
      );
      d.box(14, 142, 322, 52, 'The room', [
        'the same items, with the same ids',
      ]);
      d.arrow(
        [
          [175, 194],
          [175, 228],
        ],
        {at: [183, 216], inside: true, text: "the offline tab's sync"},
      );
      d.box(
        14,
        230,
        322,
        56,
        'Merged',
        ["only what the room lacks: the tab's edit"],
        {accent: true},
      );

      d.group(0, 320, 350, 364, 'Rebuilt from its JSON');
      d.store(14, 356, 322, 70, 'A JSON snapshot', [
        'the same text, and no item ids',
      ]);
      d.arrow(
        [
          [175, 426],
          [175, 460],
        ],
        {at: [183, 448], inside: true, text: 'seedYState(json)'},
      );
      d.box(14, 462, 322, 52, 'The room', [
        "new items, under the seed's client id",
      ]);
      d.arrow(
        [
          [92, 514],
          [92, 556],
        ],
        {at: [100, 540], inside: true, text: 'no fence'},
      );
      d.arrow(
        [
          [258, 514],
          [258, 556],
        ],
        {at: [266, 540], inside: true, text: 'fenced'},
      );
      d.box(14, 558, 156, 112, 'The text twice', [
        'it sends all its',
        'items, as the room',
        'lacks every one',
      ]);
      d.box(
        180,
        558,
        156,
        112,
        'Stale, not synced',
        [
          'a new incarnation:',
          'it hands its edits',
          'off; they replay',
          'by block id',
        ],
        {accent: true},
      );
    },
    width: 350,
  },
  title:
    'A tab with unsent edits, on a room loaded from Yjs state and on one rebuilt from JSON',
  wide: {
    height: 364,
    place(d) {
      d.group(0, 0, 336, 364, 'Loaded from its Yjs state');
      d.store(14, 36, 308, 70, 'The stored state', [
        "Ana's and Bo's items, by id",
      ]);
      d.arrow(
        [
          [168, 106],
          [168, 144],
        ],
        {at: [176, 130], inside: true, text: 'createYDoc(stored)'},
      );
      d.box(14, 146, 308, 52, 'The room', [
        'the same items, with the same ids',
      ]);
      d.arrow(
        [
          [168, 198],
          [168, 236],
        ],
        {at: [176, 222], inside: true, text: "the offline tab's sync"},
      );
      d.box(
        14,
        238,
        308,
        56,
        'Merged',
        ["only what the room lacks: the tab's edit"],
        {accent: true},
      );

      d.group(364, 0, 336, 364, 'Rebuilt from its JSON');
      d.store(378, 36, 308, 70, 'A JSON snapshot', [
        'the same text, and no item ids',
      ]);
      d.arrow(
        [
          [532, 106],
          [532, 144],
        ],
        {at: [540, 130], inside: true, text: 'seedYState(json)'},
      );
      d.box(378, 146, 308, 52, 'The room', [
        "new items, under the seed's client id",
      ]);
      d.arrow(
        [
          [453, 198],
          [453, 236],
        ],
        {at: [461, 222], inside: true, text: 'no fence'},
      );
      d.arrow(
        [
          [611, 198],
          [611, 236],
        ],
        {at: [619, 222], inside: true, text: 'fenced'},
      );
      d.box(378, 238, 150, 112, 'The text twice', [
        'it sends all its',
        'items, as the room',
        'lacks every one',
      ]);
      d.box(
        536,
        238,
        150,
        112,
        'Stale, not synced',
        [
          'a new incarnation:',
          'it hands its edits',
          'off; they replay',
          'by block id',
        ],
        {accent: true},
      );
    },
    width: 700,
  },
};
