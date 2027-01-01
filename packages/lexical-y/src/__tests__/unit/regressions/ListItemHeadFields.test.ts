/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

// The fields of a list item that holds blocks (BlockListItemNode) that its
// head sets (alignment, direction, NodeState, text format) are the item's:
// the head keeps the defaults and the item's line stores them (D149). A
// second value set on a head must replace the item's, on every client and
// for a reader that loads the document, which writes nothing. Before the
// list's fix, the item's transform (a pass after the head's) took a second
// value as not set on the head and dropped it: the author kept the first.

import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  createState,
  type ElementFormatType,
  IS_BOLD,
  IS_ITALIC,
  type ParagraphNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {freshReader, type Peer, setup} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';

const IDS: [number, number][] = [
  [1, 2],
  [2, 1],
];

const markState = createState('mark', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});

const $item = (): ListItemNode =>
  ($getRoot().getFirstChildOrThrow() as ListNode).getChildAtIndex(
    1,
  ) as ListItemNode;
const $head = (): ParagraphNode => $getListItemHead($item())!;

type Fields = {
  format: ElementFormatType;
  dir: string | null;
  mark: string;
  textFormat: number;
};

function fieldsOf(peer: Peer): {item: Fields; head: Fields} {
  return peer.read(() => {
    const of = (n: ListItemNode | ParagraphNode): Fields => ({
      dir: n.getDirection(),
      format: n.getFormatType(),
      mark: $getState(n, markState),
      textFormat: n.getTextFormat(),
    });
    return {head: of($head()), item: of($item())};
  });
}

const DEFAULTS: Fields = {dir: null, format: '', mark: '', textFormat: 0};

// FORMAT_ELEMENT_COMMAND with the caret in a head: the rich text handler
// sets the head's alignment (the item's transform moves it to the item);
// ListItemBlocksExtension's handler also sets the item's, which is what
// clears it for `''` (the head holds none to clear). The harness's editors
// register neither, so this does what they do.
const $formatElement = (format: ElementFormatType) => {
  $head().setFormat(format);
  if (format === '') {
    $item().setFormat(format);
  }
};

const CASES: [string, (() => void)[], (i: number) => Partial<Fields>][] = [
  [
    'alignment center, right, left, then cleared',
    (['center', 'right', 'left', ''] as const).map(
      f => () => $formatElement(f),
    ),
    i => ({format: (['center', 'right', 'left', ''] as const)[i]}),
  ],
  [
    'direction rtl, ltr, rtl',
    (['rtl', 'ltr', 'rtl'] as const).map(d => () => $head().setDirection(d)),
    i => ({dir: (['rtl', 'ltr', 'rtl'] as const)[i]}),
  ],
  [
    'a NodeState key set to x, then y',
    ['x', 'y'].map(v => () => $setState($head(), markState, v)),
    i => ({mark: ['x', 'y'][i]}),
  ],
  [
    'text format set twice on an empty head',
    [IS_BOLD, IS_ITALIC].map(f => () => $head().setTextFormat(f)),
    i => ({textFormat: [IS_BOLD, IS_ITALIC][i]}),
  ],
];

describe('a field set on the head of an item that holds blocks, again', () => {
  for (const withBlockIds of [false, true]) {
    for (const [name, steps, want] of CASES) {
      test.each(IDS)(
        `${name}${withBlockIds ? ', with block ids' : ''} (ids %o)`,
        async (...ids) => {
          const t = await setup(
            () =>
              $getRoot().append(
                $createListNode('bullet').append(
                  $createListItemNode().append($createTextNode('first')),
                  $createListItemNode().splice(0, 0, [
                    $createParagraphNode().append(
                      ...(name.includes('empty head')
                        ? []
                        : [$createTextNode('head')]),
                    ),
                    $createParagraphNode().append($createTextNode('block')),
                  ]),
                ),
              ),
            {ids, nodes: BLOCK_ITEM_NODES, withBlockIds},
          );
          for (let i = 0; i < steps.length; i++) {
            t.a.update(steps[i]);
            await t.sync();
            const item = {...DEFAULTS, ...want(i)};
            const fresh = await freshReader(t.a);
            for (const [who, peer] of [
              ['a', t.a],
              ['b', t.b],
              ['fresh', fresh],
            ] as const) {
              const got = fieldsOf(peer);
              expect({step: i, who, ...got.item}).toEqual({
                step: i,
                who,
                ...item,
              });
              // The head keeps the defaults; its text format is the item's
              // (the item's line stores it, D149).
              expect({step: i, who, ...got.head}).toEqual({
                step: i,
                who,
                ...DEFAULTS,
                textFormat: item.textFormat,
              });
            }
            // The reader writes nothing.
            expect(
              Y.decodeStateVector(Y.encodeStateVector(fresh.doc)).has(
                fresh.doc.clientID,
              ),
            ).toBe(false);
            for (const p of [...t.peers, fresh]) {
              expect(p.warnings).toEqual([]);
            }
          }
        },
      );
    }
  }
});
