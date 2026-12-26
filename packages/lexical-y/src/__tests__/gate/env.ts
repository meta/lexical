/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// What one gate process runs, read from the environment. The CLI
// (scripts/lexical-y-gate.ts) sets these; see README.md.

import type {Family} from './recipe';
import type {SessionOptions} from './session';

import * as os from 'node:os';
import * as path from 'node:path';

export type GateFamily = Family | 'nohold';

const FAMILIES: readonly GateFamily[] = [
  'gate',
  'keptformat',
  'nodestate',
  'reuse',
  'nohold',
];

export type GateEnv = {
  family: GateFamily;
  /** This process's part of the seed range, and the number of parts. */
  part: number;
  parts: number;
  /** The seeds of all parts: [start, start + count), or an explicit list. */
  start: number;
  count: number;
  seeds: number[] | null;
  /** The run directory the records go to. */
  out: string;
  /** A label for the tree the records come from. */
  tree: string;
  /** Full records for every run. */
  detail: boolean;
  /** Reduce each failing seed. */
  shrink: boolean;
  /** One configuration only (configName). */
  config: string;
  /** An explicit recipe (JSON file) for every seed. */
  recipeFile: string;
  /** Make a run with a gate class fail its test. */
  verify: boolean;
  /** The nodestate family's N5 recipe. */
  n5: boolean;
  session: SessionOptions;
};

const int = (value: string | undefined, fallback: number) => {
  if (value === undefined || value === '') {
    return fallback;
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw Error(`expected a non-negative integer, got '${value}'`);
  }
  return n;
};

export function readGateEnv(env = process.env): GateEnv {
  const family = (env.GATE_FAMILY || 'gate') as GateFamily;
  if (!FAMILIES.includes(family)) {
    throw Error(`GATE_FAMILY must be one of ${FAMILIES.join(', ')}`);
  }
  const invariant = env.GATE_INVARIANT ?? '';
  if (invariant !== '' && invariant !== '1' && invariant !== 'flat') {
    throw Error(`GATE_INVARIANT must be 1 or flat, got '${invariant}'`);
  }
  const selftest = (env.GATE_SELFTEST ?? '') as SessionOptions['selftest'];
  const parts = Math.max(1, int(env.GATE_PARTS, 1));
  return {
    config: env.GATE_CONFIG ?? '',
    count: int(env.GATE_SEED_COUNT, 64),
    detail: env.GATE_DETAIL === '1',
    family,
    n5: env.GATE_N5 === '1',
    out:
      env.GATE_OUT ||
      path.join(os.tmpdir(), 'lexical-y-gate', `adhoc-${family}`),
    part: int(env.GATE_PART, 0),
    parts,
    recipeFile: env.GATE_RECIPE ?? '',
    seeds: env.GATE_SEEDS ? env.GATE_SEEDS.split(',').map(Number) : null,
    session: {
      family: family === 'nohold' ? 'gate' : family,
      invariant,
      noCompose: env.GATE_NO_COMPOSE === '1',
      relaxHold: env.GATE_RELAX_HOLD === '1',
      selftest,
    },
    shrink: env.GATE_SHRINK !== '0',
    start: int(env.GATE_SEED_START, family === 'nohold' ? 1 : 0),
    tree: env.GATE_TREE ?? '',
    verify: env.GATE_VERIFY === '1',
  };
}

/** The seeds of one part: a contiguous slice of the range, or every parts-th seed of a list. */
export function seedsOfPart(e: GateEnv): number[] {
  if (e.seeds) {
    return e.seeds.filter((_, i) => i % e.parts === e.part);
  }
  const from = e.start + Math.floor((e.count * e.part) / e.parts);
  const to = e.start + Math.floor((e.count * (e.part + 1)) / e.parts);
  return Array.from({length: Math.max(0, to - from)}, (_, i) => from + i);
}
