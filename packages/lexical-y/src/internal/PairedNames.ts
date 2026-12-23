/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {type ContentFormat, createID, type ID, type Item} from '@y/y';

/*
 * The frozen facts of paired runs that both the binding (Ident) and the
 * server entry (EmptyRuns) read: which stored names are paired, and what an
 * end's stored value names. No import but @y/y, so a server loads no
 * binding code with them.
 */

/**
 * The names whose runs are paired, by stored name (the frozen list, the same
 * for every reader): every name the binding writes on text. Text formats
 * (`f:`), wrappers (`w:`: links), fields (`p:`: style, color), NodeState
 * (`s:`: a flat value, or a member entry of a set-valued one such as a
 * comment id), and the node type (`t`) and segment (`k`) keys. Any other
 * name is not the binding's: it reads by the plain-value rules, and no
 * write of the binding stores, changes or deletes an item of it.
 */
export function isCoveredName(key: string): boolean {
  if (key.length === 1) {
    return key === 't' || key === 'k';
  }
  if (key.charCodeAt(1) !== 58 /* : */) {
    return false;
  }
  switch (key.charCodeAt(0)) {
    case 102: // f
    case 112: // p
    case 115: // s
    case 119: // w
      return true;
    default:
      return false;
  }
}

/**
 * Whether a covered item's value is an end, valid or not: any array but
 * `[]`. Well formed only as `[d]` (a positive safe integer) or
 * `[client, clock]` (non-negative safe integers); see storedEndTarget. Every
 * other array is reserved (a raw writer's, or an end of a later layout this
 * release does not read): it names no run, so it reads as an end whose run
 * is not open (a clearer, see Ident's stepPaired), and no write of the
 * binding rewrites, re-points or deletes it (see Ident's repairCopies,
 * Cursor#format). Every value that is not an array is a value, an
 * object keyed by array indices and a typed array included. The binding
 * stores no raw array as a value (a whole-container write stores one as
 * `{json}`, see Canonical's storedValue).
 */
export const isEndValue = (v: unknown): v is unknown[] =>
  Array.isArray(v) && v.length > 0;

const isCount = (x: unknown, min: number): boolean =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min;

/**
 * The id the stored value of end `end` names, null when malformed: `[d]`
 * names the item `d` clocks before the end on the end's own client,
 * `[client, clock]` that item.
 */
export function storedEndTarget(end: Item): ID | null {
  const v = (end.content as ContentFormat).value as unknown as unknown[];
  if (v.length === 1 && isCount(v[0], 1)) {
    const clock = end.id.clock - (v[0] as number);
    return clock >= 0 ? createID(end.id.client, clock) : null;
  }
  if (v.length === 2 && isCount(v[0], 0) && isCount(v[1], 0)) {
    return createID(v[0] as number, v[1] as number);
  }
  return null;
}
