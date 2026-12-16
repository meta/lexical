/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A warning about a value (UNSYNCED_VALUE_WARNING: a NodeState value or a
// node property that is not plain JSON) is true of one document only, so it
// goes only to the binding, or headless call, whose own read or write met
// the value, once per binding and property. A warning about a class
// (NESTED_FALLBACK_WARNING) is true of every editor that registers the class,
// so every such binding still reports it once.
//
// Before: both were noted once per message in the process and replayed to
// every binding, so once any document in the process wrote a value that is
// not plain JSON, every later seed, read or edit in the process, of any
// document, reported that value's warning as its own (a downstream app's
// report, reproduced in its four steps by the first test, which runs first
// so that nothing earlier in this file has noted the value).

import {LinkNode} from '@lexical/link';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setState,
  createEditor,
  createState,
  type LexicalEditor,
  type LexicalWarning,
} from 'lexical';
import {expect, test} from 'vitest';

import {
  createYDoc,
  NESTED_FALLBACK_WARNING,
  UNSYNCED_VALUE_WARNING,
  YBinding,
} from '../../..';
import {readYState, seedYState} from '../../../headless';
import {$catalogList} from '../../catalog/nodes';
import {NODES, WidgetNode} from '../../utils/harness';

const nState = createState('n', {parse: v => v as unknown});
const mState = createState('m', {parse: v => v as unknown});
const kState = createState('k', {parse: v => v as unknown});
const gState = createState('g', {parse: v => v as unknown});
const dState = createState('d', {parse: v => v as unknown});
const hState = createState('h', {parse: v => v as unknown});
const wState = createState('w', {parse: v => v as unknown});
const qState = createState('q', {parse: v => v as unknown});
const rState = createState('r', {parse: v => v as unknown});
const tState = createState('t', {parse: v => v as unknown});

type Seen = [code: string, data: unknown][];

function collector(): [Seen, (warning: LexicalWarning) => void] {
  const seen: Seen = [];
  return [
    seen,
    warning => {
      seen.push([warning.code, warning.data]);
    },
  ];
}

function $paragraph(text: string) {
  return $createParagraphNode().append($createTextNode(text));
}

test("a downstream app's report: one document's value is not every later headless call's warning", () => {
  const seed = ($build: () => void): [Uint8Array, Seen] => {
    const [seen, onWarn] = collector();
    const state = seedYState({nodes: NODES, onWarn, schemaVersion: 1}, $build);
    return [state, seen];
  };
  // 1. A plain document.
  const [plain, first] = seed(() => {
    $getRoot().append($paragraph('plain'));
  });
  expect.soft(first).toEqual([]);
  // 2. A document with NodeState n = Infinity.
  const [, second] = seed(() => {
    const p = $paragraph('infinite');
    $setState(p, nState, Infinity);
    $getRoot().append(p);
  });
  expect
    .soft(second)
    .toEqual([
      [UNSYNCED_VALUE_WARNING, {property: 'NodeState n', reason: 'not-json'}],
    ]);
  // 3. A plain document again.
  const [, third] = seed(() => {
    $getRoot().append($paragraph('plain again'));
  });
  expect.soft(third).toEqual([]);
  // 4. A read of the state of step 1.
  const [fourth, onWarn] = collector();
  expect(
    readYState(plain, {nodes: NODES, onWarn, schemaVersion: 1}, () =>
      $getRoot().getTextContent(),
    ),
  ).toBe('plain');
  expect.soft(fourth).toEqual([]);
});

function bound(
  nodes = NODES,
  doc = createYDoc(),
  root?: string,
): {
  binding: YBinding;
  editor: LexicalEditor;
  seen: Seen;
} {
  const [seen, onWarn] = collector();
  const editor = createEditor({
    namespace: 'value-warnings',
    nodes,
    onError: error => {
      throw error;
    },
    onWarn: warning => onWarn(warning as LexicalWarning),
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root: root === undefined ? undefined : doc.get(root),
    schemaVersion: 1,
  });
  binding.start();
  editor.update(() => $getRoot().clear().append($paragraph('start')), {
    discrete: true,
  });
  binding.initialize();
  return {binding, editor, seen};
}

test('of two live bindings in one process, only the one that wrote the value warns', () => {
  const a = bound();
  const b = bound();
  a.editor.update(
    () => {
      const p = $paragraph('a');
      $setState(p, mState, Infinity);
      $getRoot().append(p);
    },
    {discrete: true},
  );
  // b's own work goes on after a's write: it reports nothing of a's value.
  b.editor.update(() => $getRoot().append($paragraph('b')), {
    discrete: true,
  });
  expect(a.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState m', reason: 'not-json'}],
  ]);
  expect(b.seen).toEqual([]);
  // A binding made after a's write does not report it either.
  const c = bound();
  c.editor.update(() => $getRoot().append($paragraph('c')), {
    discrete: true,
  });
  expect(c.seen).toEqual([]);
  // b writing a value of its own reports that one, once.
  b.editor.update(
    () => {
      const p = $paragraph('b2');
      $setState(p, mState, Infinity);
      $getRoot().append(p);
    },
    {discrete: true},
  );
  expect(b.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState m', reason: 'not-json'}],
  ]);
  expect(c.seen).toEqual([]);
  for (const {binding} of [a, b, c]) {
    binding.dispose();
  }
});

test('a binding that meets the same value twice warns once', () => {
  const a = bound();
  for (const text of ['one', 'two']) {
    a.editor.update(
      () => {
        const p = $paragraph(text);
        $setState(p, kState, Infinity);
        $getRoot().append(p);
      },
      {discrete: true},
    );
  }
  expect(a.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState k', reason: 'not-json'}],
  ]);
  a.binding.dispose();
});

class OwnMergeLinkPerBinding extends LinkNode {
  static getType() {
    return 'test_own_merge_link_per_binding';
  }
  static clone(node: OwnMergeLinkPerBinding) {
    return new OwnMergeLinkPerBinding(node.__url, {}, node.__key);
  }
  shouldMergeAdjacentLink() {
    return false;
  }
}

test('a class note still reaches every binding whose editor has the class', () => {
  const withClass = [
    bound([...NODES, OwnMergeLinkPerBinding]),
    bound([...NODES, OwnMergeLinkPerBinding]),
  ];
  const without = bound();
  const later = bound([...NODES, OwnMergeLinkPerBinding]);
  for (const {editor} of [...withClass, without, later]) {
    editor.update(() => $getRoot().append($paragraph('more')), {
      discrete: true,
    });
  }
  const note = [
    NESTED_FALLBACK_WARNING,
    {
      method: 'shouldMergeAdjacentLink',
      reason: 'merge-override',
      type: 'test_own_merge_link_per_binding',
    },
  ];
  for (const {seen} of [...withClass, later]) {
    expect(seen).toEqual([note]);
  }
  expect(without.seen).toEqual([]);
  for (const {binding} of [...withClass, without, later]) {
    binding.dispose();
  }
});

// A group's value is also met by the binding's transforms, in the editor's
// own update (canonicalize compares a group with the group next to it), not
// only by its writes: two adjacent lists of each type, the first with the
// value.
test("a value on a group, which the binding's transforms compare, is reported once, by its own binding or call only", () => {
  for (const type of ['bullet', 'number', 'check'] as const) {
    const $lists = () => {
      const first = $catalogList(type);
      $setState(first, gState, Infinity);
      $getRoot().append(first, $catalogList(type, 4));
    };
    const [seeded, onWarn] = collector();
    seedYState({nodes: NODES, onWarn, schemaVersion: 1}, $lists);
    expect(seeded).toEqual([
      [UNSYNCED_VALUE_WARNING, {property: 'NodeState g', reason: 'not-json'}],
    ]);
    const [plain, onPlainWarn] = collector();
    seedYState({nodes: NODES, onWarn: onPlainWarn, schemaVersion: 1}, () => {
      $getRoot().append($catalogList(type));
    });
    expect(plain).toEqual([]);

    const a = bound();
    const b = bound();
    a.editor.update($lists, {discrete: true});
    b.editor.update(() => $getRoot().append($catalogList(type)), {
      discrete: true,
    });
    expect(a.seen).toEqual([
      [UNSYNCED_VALUE_WARNING, {property: 'NodeState g', reason: 'not-json'}],
    ]);
    expect(b.seen).toEqual([]);
    a.binding.dispose();
    b.binding.dispose();
  }
});

// Two bindings on one Doc, under two roots: a's write is a transaction on
// the Doc, which runs b's work (its afterTransaction) inside a's.
test('of two bindings on one Doc, only the one that wrote the value warns', () => {
  const doc = createYDoc();
  const a = bound(NODES, doc, 'root-a');
  const b = bound(NODES, doc, 'root-b');
  a.editor.update(
    () => {
      const p = $paragraph('a');
      $setState(p, dState, Infinity);
      $getRoot().append(p);
    },
    {discrete: true},
  );
  b.editor.update(() => $getRoot().append($paragraph('b')), {
    discrete: true,
  });
  expect(a.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState d', reason: 'not-json'}],
  ]);
  expect(b.seen).toEqual([]);
  a.binding.dispose();
  b.binding.dispose();
});

// The binding's own editor updates that run after its listener has returned
// (the normalization a stored array hole queues) meet values too: a node
// stored as its own Y node with an array hole in one value and a value that
// is not plain JSON in another.
test('a value met in an update the binding queued is reported once, by its own binding only', () => {
  const a = bound();
  const b = bound();
  a.editor.update(
    () => {
      const widget = new WidgetNode();
      // eslint-disable-next-line no-sparse-arrays
      $setState(widget, hState, [1, , 3]);
      $setState(widget, wState, Infinity);
      $getRoot().append(widget);
    },
    {discrete: true},
  );
  b.editor.update(() => $getRoot().append($paragraph('b')), {
    discrete: true,
  });
  const c = bound();
  c.editor.update(() => $getRoot().append($paragraph('c')), {
    discrete: true,
  });
  expect(a.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState w', reason: 'not-json'}],
  ]);
  expect(b.seen).toEqual([]);
  expect(c.seen).toEqual([]);
  for (const {binding} of [a, b, c]) {
    binding.dispose();
  }
});

// The same queued update, run inside another binding's work: an app's update
// listener on editor y edits bound editor x during y's opening read. The
// normalization x queues runs while y's binding is working, and is x's.
test("a binding's queued update run inside another binding's work is still its own", () => {
  const x = bound();
  const stored = seedYState(
    {nodes: NODES, onWarn: null, schemaVersion: 1},
    () => {
      $getRoot().append($paragraph('stored'));
    },
  );
  const [seenY, onWarnY] = collector();
  const editorY = createEditor({
    namespace: 'value-warnings-y',
    nodes: NODES,
    onError: error => {
      throw error;
    },
    onWarn: warning => onWarnY(warning as LexicalWarning),
  });
  let edited = false;
  editorY.registerUpdateListener(() => {
    if (!edited) {
      edited = true;
      x.editor.update(
        () => {
          const widget = new WidgetNode();
          // eslint-disable-next-line no-sparse-arrays
          $setState(widget, qState, [1, , 3]);
          $setState(widget, rState, Infinity);
          $getRoot().append(widget);
        },
        {discrete: true},
      );
    }
  });
  const docY = createYDoc();
  const bindingY = new YBinding(editorY, docY, {
    onStatus: null,
    schemaVersion: 1,
  });
  bindingY.start();
  Y.applyUpdate(docY, stored);
  bindingY.initialize();
  expect(edited).toBe(true);
  expect(x.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState r', reason: 'not-json'}],
  ]);
  expect(seenY).toEqual([]);
  x.binding.dispose();
  bindingY.dispose();
});

// The same nesting with a group: x's transforms compare its two lists inside
// y's work.
test("a binding's transforms run inside another binding's work are still its own", () => {
  const x = bound();
  const stored = seedYState(
    {nodes: NODES, onWarn: null, schemaVersion: 1},
    () => {
      $getRoot().append($paragraph('stored'));
    },
  );
  const [seenY, onWarnY] = collector();
  const editorY = createEditor({
    namespace: 'value-warnings-y-group',
    nodes: NODES,
    onError: error => {
      throw error;
    },
    onWarn: warning => onWarnY(warning as LexicalWarning),
  });
  let edited = false;
  editorY.registerUpdateListener(() => {
    if (!edited) {
      edited = true;
      x.editor.update(
        () => {
          const first = $catalogList('bullet');
          $setState(first, tState, Infinity);
          $getRoot().append(first, $catalogList('bullet', 4));
        },
        {discrete: true},
      );
    }
  });
  const docY = createYDoc();
  const bindingY = new YBinding(editorY, docY, {
    onStatus: null,
    schemaVersion: 1,
  });
  bindingY.start();
  Y.applyUpdate(docY, stored);
  bindingY.initialize();
  expect(edited).toBe(true);
  expect(x.seen).toEqual([
    [UNSYNCED_VALUE_WARNING, {property: 'NodeState t', reason: 'not-json'}],
  ]);
  expect(seenY).toEqual([]);
  x.binding.dispose();
  bindingY.dispose();
});
