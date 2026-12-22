/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Two clients whose list items hold blocks (`BlockListItemNode`). For each
// case one client edits an item while the other types concurrently, with
// either client seeding the room and in both client-id orders, under each
// configuration (default, list commands registered, block ids, Yjs garbage
// collection). Every run must converge to the same bytes and the same
// document for both, with nothing a self-check, a write recovery or the
// structure check reports; a fresh client must open it with no write and
// read the same; and a later edit of the item from each side, then of both
// at once, must stay a plain edit (no client writes in reaction to
// another's update).

import {describe, expect, test} from 'vitest';

import {
  $type,
  canonicalOf,
  type Config,
  CONFIGS,
  countLocalWrites,
  type ListSpec,
  openFresh,
  OPS,
  pair,
  problemsOf,
  stateVectorOf,
  storedJSON,
} from '../utils/listItemOps';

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

type Case = [name: string, spec: ListSpec, op: string, typing: Typing];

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
];

type Run = {
  final: string;
  finalOther: string;
  sameBytes: boolean;
  problems: string[];
  fresh: {canonical: string; writes: number; problems: string[]};
  reactive: number;
  after: string[];
};

async function run(
  [, spec, op, typing]: Case,
  ids: [number, number],
  seederIsEditor: boolean,
  config: Config,
): Promise<Run> {
  const t = await pair(ids, spec, config);
  const ed = seederIsEditor ? t.a : t.b;
  const ty = seederIsEditor ? t.b : t.a;
  t.offline();
  ed.update(OPS[op]);
  if ('op' in typing) {
    ty.update(OPS[typing.op]);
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
    fresh: await openFresh(ed),
    problems: [...problemsOf(ed), ...problemsOf(ty)],
    reactive,
    sameBytes:
      storedJSON(ed) === storedJSON(ty) &&
      stateVectorOf(ed) === stateVectorOf(ty),
  };
  // A later edit of the last item from each side, then both at once.
  for (const who of [ed, ty]) {
    who.update(OPS['touch-last']);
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

const RUNS = [
  [1, 2],
  [2, 1],
].flatMap(ids => [true, false].map(seederIsEditor => ({ids, seederIsEditor})));

describe.each(CONFIGS)('list items that hold blocks (%s)', config => {
  describe.each(CASES)('%s', (...c) => {
    test.each(RUNS)(
      'ids $ids, seeded by the editor: $seederIsEditor',
      async ({ids, seederIsEditor}) => {
        const r = await run(c, ids as [number, number], seederIsEditor, config);
        expect(r.problems).toEqual([]);
        expect(r.finalOther).toBe(r.final);
        expect(r.sameBytes).toBe(true);
        expect(r.fresh).toEqual({canonical: r.final, problems: [], writes: 0});
        expect(r.reactive).toBe(0);
        expect(r.after).toEqual(['same', 'same', 'same']);
        const typing = c[3];
        if (!('op' in typing) && c[2] !== 'remove-last-block') {
          expect((r.final.match(/!/g) || []).length).toBe(1);
        }
      },
    );
  });
});
