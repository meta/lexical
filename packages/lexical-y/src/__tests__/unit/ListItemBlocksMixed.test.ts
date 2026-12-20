/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// One room, two clients whose list items hold blocks in the two shapes that
// store the same (D149): A (meta/lexical#10141's body node, a test-only
// stand-in here) and A′ (`BlockListItemNode`). For each case one client
// edits an item while the other types concurrently, in both directions,
// with either client seeding the room and in both client-id orders, under
// each configuration (default, list commands registered, block ids, Yjs
// garbage collection). Every run must converge to the same bytes and the
// same document for both, with nothing a self-check, a write recovery or
// the structure check reports; a fresh client of either shape must open it
// with no write and read the same; the result must be what two clients of
// the editing client's own shape make of the same edits; and a later edit
// of the item from each side, then of both at once, must stay a plain edit
// (no client writes in reaction to another's update).

import {describe, expect, test} from 'vitest';

import {
  $type,
  canonicalOf,
  type Config,
  CONFIGS,
  countLocalWrites,
  type ListSpec,
  mixedPair,
  openFresh,
  problemsOf,
  type Shape,
  shapeOf,
  shapeOps,
  stateVectorOf,
  storedJSON,
} from '../utils/listItemMix';

const plain: ListSpec = {
  items: [{text: 'first'}, {text: 'head tail'}],
  type: 'bullet',
};
const withBody = (blocks: ['p' | 'h' | 'l', string][]): ListSpec => ({
  items: [{text: 'first'}, {blocks, text: 'head tail'}],
  type: 'bullet',
});
type Typing = {target: string; at?: number} | {op: string};
const T = (target: string, at = 7): Typing => ({at, target});

type Case = [
  name: string,
  spec: ListSpec,
  op: string,
  typing: Typing,
  /** A shape only an A client writes: only A clients seed it. */
  aOnly?: true,
];

const CASES: Case[] = [
  ['tab', plain, 'tab', T('head tail')],
  [
    'outdent',
    {items: [{text: 'first'}, {indent: 1, text: 'head tail'}], type: 'bullet'},
    'outdent',
    T('head tail'),
  ],
  ['enter split (no body)', plain, 'enter', T('head tail')],
  [
    'enter split (item has body), type in text',
    withBody([['p', 'body tail']]),
    'enter',
    T('head tail'),
  ],
  [
    'enter split (item has body), type in body',
    withBody([['p', 'body tail']]),
    'enter',
    T('body tail'),
  ],
  ['join item 2 into item 1', plain, 'join', T('head tail')],
  [
    'tab (item has body), type in body',
    withBody([['p', 'body tail']]),
    'tab',
    T('body tail'),
  ],
  [
    'outdent (item has body), type in text',
    {
      items: [
        {text: 'first'},
        {blocks: [['p', 'body tail']], indent: 1, text: 'head tail'},
      ],
      type: 'bullet',
    },
    'outdent',
    T('head tail'),
  ],
  [
    'list type change (item has body)',
    withBody([['p', 'body tail']]),
    'type-change',
    T('body tail'),
  ],
  ['list type change', plain, 'type-change', T('head tail')],
  ['add first block, type mid-text', plain, 'add-block', T('head tail')],
  ['add first block, type at text end', plain, 'add-block', T('head tail', 9)],
  ['both add a first block', plain, 'add-block', {op: 'add-block'}],
  [
    'add second block, type in body',
    withBody([['p', 'body tail']]),
    'add-block',
    T('body tail'),
  ],
  [
    'remove last block, type in text',
    withBody([['p', 'body tail']]),
    'remove-last-block',
    T('head tail'),
  ],
  [
    'remove last block, type in it',
    withBody([['p', 'body tail']]),
    'remove-last-block',
    T('body tail'),
  ],
  [
    'Enter inside body',
    withBody([['p', 'body tail']]),
    'body-enter',
    T('body tail'),
  ],
  [
    'join inside body',
    withBody([
      ['p', 'start'],
      ['p', 'body tail'],
    ]),
    'body-join',
    T('body tail'),
  ],
  [
    'seam Backspace at body start, type in body',
    withBody([['p', 'body tail']]),
    'seam-back',
    T('body tail'),
  ],
  [
    'seam Backspace at body start, type in text',
    withBody([['p', 'body tail']]),
    'seam-back',
    T('head tail'),
  ],
  [
    'seam Delete at text end, type in body',
    withBody([['p', 'body tail']]),
    'seam-del',
    T('body tail'),
  ],
  [
    'seam Delete at text end, type in text',
    withBody([['p', 'body tail']]),
    'seam-del',
    T('head tail'),
  ],
  // An A body that holds a list (a shape only A writes): an A′ client's
  // edit of the item lifts the list into an item of its own (D31).
  [
    'list in a body, the item edited, type in the body',
    withBody([
      ['p', 'body tail'],
      ['l', 'inner'],
    ]),
    'mark-item',
    T('body tail'),
    true,
  ],
];

type Run = {
  final: string;
  finalOther: string;
  sameBytes: boolean;
  problems: string[];
  opens: {
    shape: Shape;
    canonical: string;
    writes: number;
    problems: string[];
  }[];
  reactive: number;
  after: string[];
};

async function run(
  [, spec, op, typing]: Case,
  editor: Shape,
  typist: Shape,
  ids: [number, number],
  seederIsEditor: boolean,
  config: Config,
): Promise<Run> {
  const shapes: [Shape, Shape] = seederIsEditor
    ? [editor, typist]
    : [typist, editor];
  const t = await mixedPair(shapes, ids, spec, config);
  const ed = seederIsEditor ? t.a : t.b;
  const ty = seederIsEditor ? t.b : t.a;
  t.offline();
  ed.update(shapeOps(shapeOf(ed))[op]);
  if ('op' in typing) {
    ty.update(shapeOps(shapeOf(ty))[typing.op]);
  } else {
    ty.update(() => $type(typing.target, typing.at));
  }
  const counts = [countLocalWrites(ed), countLocalWrites(ty)];
  await t.sync();
  const reactive = counts.reduce((n, stop) => n + stop(), 0);
  const final = canonicalOf(ed);
  const out: Run = {
    after: [],
    final,
    finalOther: canonicalOf(ty),
    opens: [],
    problems: [...problemsOf(ed), ...problemsOf(ty)],
    reactive,
    sameBytes:
      storedJSON(ed) === storedJSON(ty) &&
      stateVectorOf(ed) === stateVectorOf(ty),
  };
  for (const shape of ['A', 'B'] as const) {
    out.opens.push({shape, ...(await openFresh(ed, shape))});
  }
  // A later edit of the last item from each side, then both at once.
  for (const who of [ed, ty]) {
    who.update(shapeOps(shapeOf(who))['touch-last']);
    const c = [countLocalWrites(ed), countLocalWrites(ty)];
    await t.sync();
    out.reactive += c.reduce((n, stop) => n + stop(), 0);
    out.after.push(canonicalOf(ed) === canonicalOf(ty) ? 'same' : 'differ');
  }
  t.offline();
  ed.update(() => $type('first', 0, '<'));
  ty.update(() => $type('first', 1, '>'));
  const c = [countLocalWrites(ed), countLocalWrites(ty)];
  await t.sync();
  out.reactive += c.reduce((n, stop) => n + stop(), 0);
  out.after.push(
    canonicalOf(ed) === canonicalOf(ty) && storedJSON(ed) === storedJSON(ty)
      ? 'same'
      : 'differ',
  );
  out.problems.push(...problemsOf(ed), ...problemsOf(ty));
  for (const p of t.peers) {
    p.stop();
  }
  return out;
}

const RUNS = (['A', 'B'] as const).flatMap(editor =>
  (
    [
      [1, 2],
      [2, 1],
    ] as [number, number][]
  ).flatMap(ids =>
    [true, false].map(seederIsEditor => ({editor, ids, seederIsEditor})),
  ),
);

describe.each(CONFIGS)('A and A′ clients in one room (%s)', config => {
  describe.each(CASES)('%s', (...c) => {
    test.each(
      RUNS.filter(
        ({editor, seederIsEditor}) =>
          c[4] !== true || (editor === 'A') === seederIsEditor,
      ),
    )(
      'editor $editor, ids $ids, seeded by the editor: $seederIsEditor',
      async ({editor, ids, seederIsEditor}) => {
        const typist: Shape = editor === 'A' ? 'B' : 'A';
        const mixed = await run(c, editor, typist, ids, seederIsEditor, config);
        // The editing client's own result: two clients of its shape (where
        // only A writes the shape, the A client seeds and the other types).
        const homo =
          c[4] === true && editor === 'B'
            ? mixed
            : await run(c, editor, editor, ids, seederIsEditor, config);
        expect(mixed.problems).toEqual([]);
        expect(mixed.finalOther).toBe(mixed.final);
        expect(mixed.sameBytes).toBe(true);
        for (const o of mixed.opens) {
          expect(o).toEqual({
            canonical: mixed.final,
            problems: [],
            shape: o.shape,
            writes: 0,
          });
        }
        expect(mixed.reactive).toBe(0);
        expect(mixed.after).toEqual(['same', 'same', 'same']);
        // The editing client's own result.
        expect(homo.problems).toEqual([]);
        expect(mixed.final).toBe(homo.final);
        const typing = c[3];
        if (!('op' in typing) && c[2] !== 'remove-last-block') {
          expect(mixed.final.match(/!/g)?.length).toBe(1);
        }
      },
    );
  });
});
