/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A GenMap clone keeps the id of the nursery it was cloned with and the
// keys written to it since (`_base`). While another map still has that
// `_old` and that nursery id, the two maps hold the same value at every key
// not written to the clone: a reader (the `@lexical/y` binding's update
// listener) finds what an update changed from those keys alone.

import {$createParagraphNode, $getRoot, createEditor} from 'lexical';
import {describe, expect, test} from 'vitest';

import {cloneMap, type GenMap} from '../../LexicalGenMap';

function differing(a: Map<string, number>, b: Map<string, number>) {
  const keys = new Set<string>();
  for (const [k, v] of a) {
    if (b.get(k) !== v) {
      keys.add(k);
    }
  }
  for (const [k, v] of b) {
    if (a.get(k) !== v) {
      keys.add(k);
    }
  }
  return keys;
}

/**
 * A GenMap of `n` keys (Lexical makes one from 1,000; `minSize` lowers it)
 * whose clones record `_base`, as the `@lexical/y` binding asks.
 */
function large(n: number, minSize?: number): GenMap<string, number> {
  const start = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    start.set(`k${i}`, i);
  }
  const map = cloneMap(start, minSize) as GenMap<string, number>;
  map._tracksWrites = true;
  return map;
}

describe('GenMap _base', () => {
  test('a clone written to: the maps differ only at its written keys', () => {
    const a = large(2000);
    a.set('k1', -1);
    const b = a.clone();
    expect(b._base!.written.size).toBe(0);
    b.set('k2', -2);
    b.delete('k3');
    b.set('new', 5);
    // The value it holds: not a write.
    b.set('k4', 4);
    expect(b._base!.nurseryId).toBe(a._nurseryId);
    expect(b._old).toBe(a._old);
    expect([...b._base!.written].sort()).toEqual(['k2', 'k3', 'new']);
    expect(differing(a, b)).toEqual(new Set(['k2', 'k3', 'new']));
  });

  test('a map that was not asked records nothing: no `_base` on its clones, or on theirs', () => {
    const a = large(2000);
    a._tracksWrites = false;
    const b = a.clone();
    b.set('k2', -2);
    const c = b.clone();
    c.set('k3', -3);
    expect(b._base).toBe(undefined);
    expect(c._base).toBe(undefined);
    expect(c._tracksWrites).toBe(false);
  });

  test('an editor with no reader of `_base` records nothing', () => {
    const editor = createEditor({
      onError: e => {
        throw e;
      },
    });
    editor.update(
      () => {
        for (let i = 0; i < 1200; i++) {
          $getRoot().append($createParagraphNode());
        }
      },
      {discrete: true},
    );
    editor.update(() => $getRoot().getFirstChildOrThrow().remove(), {
      discrete: true,
    });
    editor.update(() => $getRoot().getLastChildOrThrow().remove(), {
      discrete: true,
    });
    const map = editor.getEditorState()._nodeMap as GenMap<string, unknown>;
    expect('_old' in map).toBe(true);
    expect(map._tracksWrites).toBe(false);
    expect(map._base).toBe(undefined);
  });

  test('the map cloned from, written after the clone, no longer has the shared nursery id', () => {
    const a = large(2000);
    a.set('k1', -1);
    const b = a.clone();
    a.set('k5', -5);
    expect(b._base!.nurseryId).not.toBe(a._nurseryId);
  });

  test('random writes to all sides: whenever the base matches, the written keys cover every difference', () => {
    let seed = 11;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed >>> 8) % n;
    };
    // A small map, so that each step's comparison of every pair is cheap and
    // the nursery reaches half the map (a compaction) often.
    let maps: GenMap<string, number>[] = [large(40, 0)];
    let checked = 0;
    const snapshots = new Set<unknown>();
    for (let step = 0; step < 3000; step++) {
      const op = rand(10);
      const m = maps[rand(maps.length)];
      if (op === 0 && maps.length < 6) {
        maps.push(m.clone());
      } else if (op === 1 && maps.length > 1) {
        maps = maps.filter(x => x !== m);
      } else if (op === 2) {
        m.delete(`k${rand(50)}`);
      } else if (op === 3 && rand(10) === 0) {
        m.compact(true);
      } else {
        m.set(`k${rand(50)}`, rand(5));
      }
      snapshots.add(m._old);
      for (const a of maps) {
        for (const b of maps) {
          const base = b._base;
          if (
            a !== b &&
            base !== undefined &&
            a._old !== undefined &&
            a._old === b._old &&
            base.nurseryId === a._nurseryId
          ) {
            checked++;
            for (const k of differing(a, b)) {
              expect(base.written.has(k)).toBe(true);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    // Compactions, forced and not, made new snapshots along the way.
    expect(snapshots.size).toBeGreaterThan(20);
  });

  test('a clone that compacts drops its base: no map can share its new snapshot and its old nursery id', () => {
    const a = large(1200);
    for (let i = 0; i < 700; i++) {
      a.set(`k${i}`, -i);
    }
    const b = a.clone();
    expect(b._base).not.toBe(undefined);
    // The nursery holds more than half the map: the first write compacts.
    b.set('k1000', -1000);
    expect(b._old).not.toBe(a._old);
    expect(b._base).toBe(undefined);
    b.set('k1001', -1001);
    expect(b._base).toBe(undefined);
    // A later clone records its own base.
    expect(b.clone()._base!.nurseryId).toBe(b._nurseryId);
  });
});
