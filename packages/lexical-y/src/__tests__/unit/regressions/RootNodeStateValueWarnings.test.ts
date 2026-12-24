/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A root NodeState value that is not plain JSON (D142) is left out of the
// root type with UNSYNCED_VALUE_WARNING, and that warning, like any other
// value's since #10114 (D143), goes only to the binding or headless call
// whose own write met the value: by a local write, by the seed of the
// initial content, and on a Doc another binding shares under another root.
// Before the rebase onto #10114, the root's own encoder noted it once per
// process, so every later binding in the process reported it as its own.

import type * as Y from '@y/y';

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setState,
  createEditor,
  createState,
  type LexicalEditor,
  type LexicalWarning,
  type StateConfig,
} from 'lexical';
import {expect, test} from 'vitest';

import {
  createYDoc,
  UNSYNCED_VALUE_WARNING,
  YBinding,
  type YDoc,
} from '../../..';
import {seedYState} from '../../../headless';
import {NODES} from '../../utils/harness';

type Seen = [code: string, data: unknown][];

const note = (key: string) => [
  UNSYNCED_VALUE_WARNING,
  {property: `NodeState ${key}`, reason: 'not-json'},
];

// A distinct key per test, so that no test sees a note another one made.
const states = new Map<string, StateConfig<string, unknown>>();
const stateOf = (key: string) => {
  let s = states.get(key);
  if (s === undefined) {
    s = createState(key, {parse: v => v as unknown});
    states.set(key, s);
  }
  return s;
};
const $setRoot = (key: string, value: unknown) =>
  $setState($getRoot(), stateOf(key), value);
const $paragraph = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

function bound(
  options: {
    doc?: YDoc;
    root?: string;
    $initial?: () => void;
  } = {},
): {binding: YBinding; editor: LexicalEditor; seen: Seen; doc: YDoc} {
  const doc = options.doc ?? createYDoc();
  const seen: Seen = [];
  const editor = createEditor({
    namespace: 'root-value-warnings',
    nodes: NODES,
    onError: error => {
      throw error;
    },
    onWarn: warning => {
      const w = warning as LexicalWarning;
      seen.push([w.code, w.data]);
    },
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root: options.root === undefined ? undefined : doc.get(options.root),
    schemaVersion: 1,
  });
  binding.start();
  editor.update(
    () => {
      $getRoot().clear().append($paragraph('start'));
      options.$initial?.();
    },
    {discrete: true},
  );
  binding.initialize();
  return {binding, doc, editor, seen};
}

const rootAttrs = (doc: Y.Doc, root = 'lexical-y') =>
  Object.keys(doc.get(root).getAttrs() as Record<string, unknown>).filter(k =>
    k.startsWith('s:'),
  );

test('of two live bindings in one process, only the one that wrote the root value warns', () => {
  const a = bound();
  const b = bound();
  a.editor.update(() => $setRoot('rv_live', Infinity), {discrete: true});
  b.editor.update(() => $getRoot().append($paragraph('b')), {
    discrete: true,
  });
  expect(a.seen).toEqual([note('rv_live')]);
  expect(b.seen).toEqual([]);
  // A binding made after a's write does not report it either.
  const c = bound();
  c.editor.update(() => $getRoot().append($paragraph('c')), {
    discrete: true,
  });
  expect(c.seen).toEqual([]);
  // b writing a value of its own reports that one, once, also when it
  // writes it again.
  b.editor.update(() => $setRoot('rv_live', -Infinity), {discrete: true});
  b.editor.update(() => $setRoot('rv_live', NaN), {discrete: true});
  expect(b.seen).toEqual([note('rv_live')]);
  expect(c.seen).toEqual([]);
  for (const {binding} of [a, b, c]) {
    binding.dispose();
  }
});

test('the seed of the initial content reports a root value to its own binding only', () => {
  const a = bound({$initial: () => $setRoot('rv_seed', Infinity)});
  expect(a.seen).toEqual([note('rv_seed')]);
  const b = bound({$initial: () => $setRoot('rv_seed', 'plain')});
  expect(b.seen).toEqual([]);
  a.binding.dispose();
  b.binding.dispose();
});

test('a headless seed reports a root value to that call only', () => {
  const seed = ($build: () => void): Seen => {
    const seen: Seen = [];
    seedYState(
      {
        nodes: NODES,
        onWarn: w => seen.push([w.code, (w as LexicalWarning).data]),
        schemaVersion: 1,
      },
      $build,
    );
    return seen;
  };
  expect(
    seed(() => {
      $getRoot().append($paragraph('one'));
      $setRoot('rv_headless', Infinity);
    }),
  ).toEqual([note('rv_headless')]);
  expect(
    seed(() => {
      $getRoot().append($paragraph('two'));
      $setRoot('rv_headless', 'plain');
    }),
  ).toEqual([]);
});

// Two bindings on one Doc under two roots: a's write is a transaction on
// the Doc, which runs b's work (its afterTransaction) inside a's.
test('of two bindings on one Doc, only the one that wrote the root value warns', () => {
  const doc = createYDoc();
  const a = bound({doc, root: 'root-a'});
  const b = bound({doc, root: 'root-b'});
  a.editor.update(() => $setRoot('rv_shared', Infinity), {discrete: true});
  b.editor.update(() => $setRoot('rv_shared', 'plain'), {discrete: true});
  expect(a.seen).toEqual([note('rv_shared')]);
  expect(b.seen).toEqual([]);
  a.binding.dispose();
  b.binding.dispose();
});

test('the value is left out of the root type, a plain one next to it is stored', () => {
  const a = bound();
  a.editor.update(
    () => {
      $setRoot('rv_stored_bad', Infinity);
      $setRoot('rv_stored_ok', 'yes');
    },
    {discrete: true},
  );
  const attrs = rootAttrs(a.doc);
  expect(attrs).toContain('s:rv_stored_ok');
  expect(attrs).not.toContain('s:rv_stored_bad');
  a.binding.dispose();
});
