/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Recipes: what one seed's session does, drawn from the seed alone, so a
// seed is the same session on every tree and every machine.
//
// The random draws happen in a fixed order. Do not move a draw into an
// object literal (lint sorts object keys, which would reorder the draws and
// make every seed a different session from the runs of record).

export type Family = 'gate' | 'keptformat' | 'nodestate' | 'reuse';

/** A small fast generator (mulberry32). */
export const rng = (seed: number) => {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const pick = <T>(r: () => number, values: readonly T[]): T =>
  values[Math.floor(r() * values.length)];

export const TEXT_OPS = [
  'inside-splice',
  'inside-replace',
  'ime-steps',
  'sides-splice',
  'siblings-set',
  'line-text',
  'format',
];
export const STRUCT_OPS = [
  'line-merge',
  'backspace-join',
  'cross-line-move',
  'new-line-move',
  'move-owner',
  'move-ancestor',
  'rekey-owner',
  'rekey-text',
  'remove-owner',
  'remove-line',
  'wrap-owner',
  'unwrap-owner',
  'wrap-line',
  'enter-split',
  'slot-rename',
  'slot-replace',
  'slot-remove',
  'merge-existing',
  'merge-destination',
  'move-text-out',
  'normalize-merge',
];
export const OTHER_ROOT_OPS = [
  'other-root-text',
  'other-root-slot',
  'other-root-move',
];
export const TYPING = ['inside-splice', 'inside-replace', 'ime-steps'];
/**
 * The keptformat family: a genuinely new text node with explicit formats,
 * inserted while B's format change to the composed text is held, plus
 * negative controls.
 */
export const KEPT_OPS = [
  'new-bold-after-mergeable',
  'new-bold-after',
  'new-bold-before',
  'new-italic-after',
  'new-plain-after',
  'new-bold-between',
  'replace-same-text',
  'copy-node',
  'split-tail',
  'inside-splice',
];
/**
 * The nodestate family: a flat NodeState value (`tone`) set and undone
 * around the hold, for the storage invariant's flat half.
 */
export const NS_OPS = [
  'tone-right',
  'untone-right',
  'splice-right',
  'set-right',
  'inside-splice',
  'ime-steps',
  'new-line-move',
  'rekey-text',
  'enter-split',
  'line-merge',
];
/** The reuse family: temporary nodes reused inside one update. */
export const REUSE_OPS = [
  'reuse-merge-reattach',
  'reuse-split-merge',
  'splice-after-merge',
  'temp-node-cycle',
  'merge-into-new-then-split',
];
/** A burst made only of these must never be refused. */
export const SAFE = new Set([
  ...TEXT_OPS,
  'normalize-merge',
  ...OTHER_ROOT_OPS,
]);

export type Op = {type: string; at: number; root: number};
export type FaultPoint = 'none' | 'run-entry' | 'first-primitive';
export type Fault = {point: FaultPoint; run: number};
export type Recipe = {
  bTone?: string;
  bChange?: string;
  seed: number;
  kind: string;
  shape: string;
  depth: number;
  slotDepth: number;
  extras: number;
  base: string;
  left: string;
  right: string;
  target: string;
  rAt: number;
  fault: Fault;
  undoAfterEnd: boolean;
  ops: Op[];
};

export function recipe(
  seed: number,
  family: Family = 'gate',
  n5 = false,
): Recipe {
  const r = rng(seed ^ 0x745abde);
  const shape = pick(r, [
    'sequence',
    'sequence',
    'nested',
    'slot',
    'nested-slot',
    'decorator-slot',
    'two-roots',
  ]);
  const kind =
    family === 'gate' ? (seed % 5 === 0 ? 'text-only' : 'structural') : family;
  const ops: Op[] = [];
  const op = (type: string): Op => {
    const at = Math.floor(r() * 4);
    return {at, root: type.startsWith('other-root') ? 1 : 0, type};
  };
  if (family === 'nodestate') {
    ops.push(op(NS_OPS[seed % NS_OPS.length]));
    const extra = Math.floor(r() * 3);
    for (let i = 0; i < extra; i++) {
      ops.splice(Math.floor(r() * (ops.length + 1)), 0, op(pick(r, NS_OPS)));
    }
  } else if (family === 'keptformat') {
    ops.push(op(KEPT_OPS[seed % KEPT_OPS.length]));
    if (r() < 0.5) {
      ops.splice(Math.floor(r() * (ops.length + 1)), 0, op(pick(r, KEPT_OPS)));
    }
  } else if (kind === 'reuse') {
    ops.push(op(REUSE_OPS[seed % REUSE_OPS.length]));
    const extra = Math.floor(r() * 3);
    for (let i = 0; i < extra; i++) {
      ops.splice(
        Math.floor(r() * (ops.length + 1)),
        0,
        op(
          r() < 0.5
            ? pick(r, REUSE_OPS)
            : r() < 0.6
              ? pick(r, STRUCT_OPS)
              : pick(r, TEXT_OPS),
        ),
      );
    }
  } else if (kind === 'text-only') {
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      ops.push(op(pick(r, TEXT_OPS)));
    }
  } else {
    ops.push(op(STRUCT_OPS[Math.floor(seed / 5) % STRUCT_OPS.length]));
    const extra = Math.floor(r() * 3);
    for (let i = 0; i < extra; i++) {
      ops.splice(
        Math.floor(r() * (ops.length + 1)),
        0,
        op(r() < 0.7 ? pick(r, STRUCT_OPS) : pick(r, TEXT_OPS)),
      );
    }
    if (r() < 0.75) {
      ops.splice(Math.floor(r() * (ops.length + 1)), 0, op(pick(r, TYPING)));
    }
  }
  if (shape === 'two-roots' || r() < 0.1) {
    ops.push(op(pick(r, OTHER_ROOT_OPS)));
  }
  const base = pick(r, ['abc', 'abcabc', 'aba', 'acbc']);
  let fault: Fault = {point: 'none', run: 0};
  if (r() < 0.3) {
    const point = pick(r, ['run-entry', 'first-primitive'] as const);
    const run = pick(r, [1, 1, 1, 2, 3]);
    fault = {point, run};
  }
  const depth =
    shape === 'nested' ? 1 + Math.floor(r() * 2) : r() < 0.25 ? 1 : 0;
  const slotDepth =
    shape === 'nested-slot'
      ? 2 + Math.floor(r() * 2)
      : shape === 'decorator-slot'
        ? 1 + Math.floor(r() * 2)
        : 1;
  const extras = Math.floor(r() * 3);
  const left = pick(r, ['left', 'la la', 'pre']);
  const right = pick(r, ['right', 'tail', 'post']);
  const target = r() < 0.75 ? 'inline' : pick(r, ['left', 'right', 'lead']);
  const rAt = Math.floor(r() * (base.length + 1));
  const undoAfterEnd = r() < 0.3;
  const out: Recipe = {
    base,
    depth,
    extras,
    fault,
    kind,
    left,
    ops,
    rAt,
    right,
    seed,
    shape,
    slotDepth,
    target,
    undoAfterEnd,
  };
  if (family === 'nodestate') {
    out.target = 'inline';
    out.bTone = pick(r, [
      'none',
      'left',
      'left-undo',
      'right-undo',
      'left-undo',
      'right-undo',
    ]);
    out.ops = out.ops.filter(o => o.root === 0);
    if (n5) {
      out.bTone = 'n5';
      out.ops = [{at: out.ops[0]?.at ?? 0, root: 0, type: 'retone-right'}];
      out.undoAfterEnd = false;
    }
  }
  if (family === 'keptformat') {
    out.target = 'inline';
    out.bChange = pick(r, ['unbold+R', 'unbold+R', 'unbold-then-R', 'R-only']);
  }
  return out;
}

export type Config = {gc: boolean; ids: number[]; mode: 'local' | 'read-edit'};

/** gc off and on x client orders [1,2,3] and [3,2,1] x local and read-edit. */
export const CONFIGS: Config[] = [false, true].flatMap(gc =>
  [
    [1, 2, 3],
    [3, 2, 1],
  ].flatMap(ids =>
    (['local', 'read-edit'] as const).map(mode => ({gc, ids, mode})),
  ),
);

export const configName = (c: Config) =>
  `gc=${c.gc} ids=${c.ids.join(',')} mode=${c.mode}`;
