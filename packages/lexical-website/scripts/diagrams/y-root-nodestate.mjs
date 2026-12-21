/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// docs/collaboration/y.md, "Document metadata on the root": NodeState set on
// the root node is stored as attributes of the root type, one per key (a set
// one per member), beside the binding's records and before the content.

/** @type {import('./draw.mjs').Diagram} */
export default {
  description:
    "In the editor, $setState on the root node sets document-level values, such as a title and a set of tags. @lexical/y stores them on the root type, lexical-y, as attributes beside the binding's own records (lexical-y:4, lexical-y-schema:1 and the k: storage kinds): one attribute per key, s:title, and for a set-valued state one per member, s:tags followed by U+001F and the member. Each attribute merges on its own. The content, text with its ¶ markers and nested nodes, is the root's sequence.",
  narrow: {
    height: 444,
    place(d) {
      d.box(0, 0, 350, 52, 'In the editor', [
        "$setState($getRoot(), titleState, 'Q3')",
      ]);
      d.arrow(
        [
          [175, 52],
          [175, 92],
        ],
        {at: [183, 76], text: 'one attribute per key'},
      );
      d.group(0, 94, 350, 350, 'The root type, lexical-y');
      d.box(
        14,
        130,
        322,
        88,
        'Root NodeState',
        [
          's:title: "Q3"',
          's:tags\\u001furgent: true',
          's:tags\\u001fdraft: true',
        ],
        {accent: true},
      );
      d.box(14, 232, 322, 88, 'Records', [
        'lexical-y:4: true',
        'lexical-y-schema:1: true',
        'k:heading: "line", …',
      ]);
      d.box(14, 334, 322, 96, 'Content', [
        'the root’s sequence: text, ¶ markers',
        'and nodes, in order',
        'Plan¶ Ship the beta¶ …',
      ]);
    },
    width: 350,
  },
  title: 'Root NodeState, stored as attributes of the root type',
  wide: {
    height: 216,
    place(d) {
      d.box(180, 0, 340, 52, 'In the editor', [
        "$setState($getRoot(), titleState, 'Q3')",
      ]);
      d.arrow(
        [
          [350, 52],
          [350, 106],
        ],
        {at: [358, 66], text: 'one attribute per key'},
      );
      d.group(0, 72, 700, 144, 'The root type, lexical-y');
      d.box(14, 108, 216, 88, 'Records', [
        'lexical-y:4: true',
        'lexical-y-schema:1: true',
        'k:heading: "line", …',
      ]);
      d.box(
        242,
        108,
        216,
        88,
        'Root NodeState',
        [
          's:title: "Q3"',
          's:tags\\u001furgent: true',
          's:tags\\u001fdraft: true',
        ],
        {accent: true},
      );
      d.box(470, 108, 216, 88, 'Content', [
        'the root’s sequence: text,',
        '¶ markers and nodes',
        'Plan¶ Ship the beta¶ …',
      ]);
    },
    width: 700,
  },
};
