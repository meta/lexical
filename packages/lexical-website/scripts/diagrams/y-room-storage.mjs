/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// docs/collaboration/y-storage.md, "Where a room lives": the editors, the
// relay's live document, the durable store of its Yjs state, and the JSON
// snapshot readers get, which never goes back into the room.

/** @type {import('./draw.mjs').Diagram} */
export default {
  description:
    "Editors, each with Lexical, @lexical/y and its own Y.Doc, and server edits made with editYState, exchange Yjs updates with the relay. The relay holds the room's live Y.Doc, made with createYDoc(stored), with Yjs's format cleanup off. It stores the room's Yjs state in a durable store, the source of truth, with the room's incarnation and generation, and loads it from there when the room opens. Now and then it reads a JSON snapshot of the content with readYState, for readers such as search, previews and exports. The snapshot never goes back into the room.",
  narrow: {
    height: 478,
    place(d) {
      d.group(0, 0, 350, 112, 'Clients');
      d.box(14, 34, 322, 66, 'Editors', [
        'Lexical with @lexical/y, each its',
        'own Y.Doc; server edits too',
      ]);
      d.arrow(
        [
          [140, 112],
          [140, 158],
        ],
        {at: [132, 140], end: true, text: 'updates'},
      );
      d.arrow(
        [
          [210, 160],
          [210, 114],
        ],
        {at: [218, 140], text: 'updates'},
      );
      d.box(
        0,
        160,
        350,
        70,
        'The relay',
        ["the room's live Y.Doc:", 'createYDoc(stored), cleanup off'],
        {accent: true},
      );

      d.store(0, 300, 168, 98, 'Durable store', [
        'the Yjs state, its',
        'incarnation and',
        'generation',
      ]);
      d.store(182, 300, 168, 98, 'JSON snapshot', [
        'Lexical JSON for',
        'readers, never a',
        'backup',
      ]);
      d.arrow(
        [
          [40, 230],
          [40, 298],
        ],
        {at: [48, 270], text: 'store'},
      );
      d.arrow(
        [
          [120, 298],
          [120, 232],
        ],
        {at: [128, 270], text: 'load'},
      );
      d.arrow(
        [
          [230, 230],
          [230, 298],
        ],
        {at: [238, 270], text: 'readYState'},
      );
      d.arrow(
        [
          [320, 298],
          [320, 232],
        ],
        {at: [312, 290], end: true, text: 'never in'},
        {dashed: true},
      );

      d.box(182, 412, 168, 66, 'Readers', [
        'search, previews,',
        'exports, agents',
      ]);
      d.line([
        [266, 398],
        [266, 412],
      ]);
    },
    width: 350,
  },
  title:
    'Where a room lives: the relay, the durable store and the JSON snapshot',
  wide: {
    height: 390,
    place(d) {
      d.group(0, 0, 700, 96, 'Clients');
      d.box(16, 34, 320, 52, 'An editor', [
        'Lexical with @lexical/y, its own Y.Doc',
      ]);
      d.box(364, 34, 320, 52, 'A server edit', [
        'editYState, under its own writer',
      ]);
      d.arrow(
        [
          [300, 96],
          [300, 148],
        ],
        {at: [292, 128], end: true, text: 'updates'},
      );
      d.arrow(
        [
          [400, 150],
          [400, 98],
        ],
        {at: [408, 128], text: 'updates'},
      );

      d.box(
        16,
        150,
        668,
        70,
        'The relay',
        [
          "the room's live Y.Doc, made with createYDoc(stored),",
          "with Yjs's format cleanup off",
        ],
        {accent: true},
      );

      d.store(16, 290, 320, 84, 'The durable store', [
        "the room's Yjs state, its incarnation",
        'and generation: the source of truth',
      ]);
      d.store(364, 290, 320, 84, 'A JSON snapshot', [
        'Lexical JSON for readers: search,',
        'previews, exports; never a backup',
      ]);
      d.arrow(
        [
          [176, 220],
          [176, 288],
        ],
        {at: [184, 258], text: 'store its Yjs state'},
      );
      d.arrow(
        [
          [96, 288],
          [96, 222],
        ],
        {at: [88, 258], end: true, text: 'load on open'},
      );
      d.arrow(
        [
          [524, 220],
          [524, 288],
        ],
        {at: [532, 258], text: 'readYState, now and then'},
      );
      d.arrow(
        [
          [444, 288],
          [444, 222],
        ],
        {at: [436, 258], end: true, text: 'never back in'},
        {dashed: true},
      );
    },
    width: 700,
  },
};
