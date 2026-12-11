/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Contract C1 for NodeState on the root (D141), over the configuration
// catalog (bind mode, block ids, marks, DOM) and every node shape: a
// document seeded with root NodeState next to the shapes shows it in a
// freshly bound editor at once, the editor equals a fresh readYState of its
// own document, and a local change of root NodeState (a scalar key, a set
// member, a removal) reaches a fresh read of the document while the rest of
// the document reads as before.

import * as Y from '@y/y';
import {
  $getRoot,
  $getState,
  $setState,
  arraySetValue,
  createState,
  stringValue,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {readYState, seedYState} from '../../../headless';
import {
  $appendShapes,
  bindFresh,
  type BindMode,
  catalogHeadlessConfig,
  configLabel,
  configProduct,
  firstDifference,
  freshSnapshot,
  shapeDocs,
  snapshot,
} from '../../catalog';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) {
    c();
  }
});

const title = createState('c1_root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const tags = createState('c1_root_tags', {
  parse: arraySetValue(stringValue()),
});
const $rootState = () => ({
  tags: [...$getState($getRoot(), tags)],
  title: $getState($getRoot(), title),
});

/**
 * `snap` with every object's keys sorted: the author's editor keeps
 * NodeState keys in the order they were set, every reader in sorted order
 * (y.md Limits, "NodeState key order").
 */
const sorted = <T>(snap: T): T =>
  JSON.parse(
    JSON.stringify(snap, (_k, v) =>
      v !== null && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map(k => [k, v[k]]),
          )
        : v,
    ),
  );

const MODES: BindMode[] = ['binding', 'extension', 'extension-then-sync'];
const CONFIGS = configProduct(['blockIds', 'dom', 'marks'], {
  base: {doc: 'createYDoc'},
  limit: process.env.MATRIX_FULL === '1' ? undefined : 8,
});
const DOCS = shapeDocs(0, 16, 0x5e7);

describe('C1 root NodeState: a bound editor shows what a fresh read shows', () => {
  for (const config of CONFIGS) {
    // A YBinding of its own next to BlockIdExtension is an unsupported
    // configuration (read only; YCollabExtension configures it).
    for (const mode of MODES.filter(
      m => m !== 'binding' || config.blockIds === 'absent',
    )) {
      for (const [index, shapes] of DOCS.entries()) {
        test(`${configLabel(config)}, ${mode}, doc ${index}`, () => {
          const cfg = catalogHeadlessConfig(config);
          const state = seedYState(cfg, () => {
            $appendShapes(shapes);
            $setState($getRoot(), title, 'seeded');
            $setState($getRoot(), tags, ['a', 'b']);
          });
          const bound = bindFresh(state, config, mode);
          cleanups.push(() => bound.dispose());
          expect(bound.errors).toEqual([]);
          expect(bound.binding.status).toBe('active');
          // Synchronously, as an app's first paint reads it.
          const read = () => bound.editor.read($rootState);
          expect(read()).toEqual({tags: ['a', 'b'], title: 'seeded'});
          expect(
            firstDifference(
              snapshot(bound.editor),
              freshSnapshot(state, config),
            ),
          ).toBe(null);
          bound.editor.update(
            () => {
              $setState($getRoot(), title, 'changed');
              $setState($getRoot(), tags, v => [
                ...v.filter(m => m !== 'a'),
                'c',
              ]);
            },
            {discrete: true},
          );
          const after = Y.encodeStateAsUpdate(bound.doc);
          expect(readYState(after, cfg, $rootState)).toEqual({
            tags: ['b', 'c'],
            title: 'changed',
          });
          expect(read()).toEqual({tags: ['b', 'c'], title: 'changed'});
          expect(
            firstDifference(
              sorted(snapshot(bound.editor)),
              sorted(freshSnapshot(after, config)),
            ),
          ).toBe(null);
          expect(bound.errors).toEqual([]);
        });
      }
    }
  }
});
