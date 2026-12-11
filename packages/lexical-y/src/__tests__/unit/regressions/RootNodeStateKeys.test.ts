/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the second round of an independent
// review: a set under a key named like an Object.prototype property, values
// an app's code sets in a remote read's update going from a value that is
// not stored to one that is, a raw name with U+001F in it holding a scalar
// (a key of its own, which a change deletes), and a seed's root NodeState
// on a root that holds deleted items under its names.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createEditor,
  createState,
  stringValue,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {readYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const ROOT = 'lexical-y';
const GCS = [false, true] as const;
const config = {nodes: NODES, onWarn: null, schemaVersion: 1};

const title = createState('r2b_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const anyValue = createState('r2b_any', {
  parse: (v: unknown) => v ?? null,
});

const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $title = () => $getState($getRoot(), title);
const $any = () => $getState($getRoot(), anyValue);
const fresh = <T>(doc: Y.Doc, read: () => T): T =>
  readYState(Y.encodeStateAsUpdate(doc), config, read);

describe('a set under a key named like an Object.prototype property', () => {
  for (const gc of GCS) {
    test(`a set named "toString" keeps its members on a peer and a fresh reader, gc ${gc}`, async () => {
      const toStringSet = createState('toString', {
        parse: arraySetValue(stringValue()),
      });
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), toStringSet, ['a', 'b']));
      await t.sync();
      const $read = () => [...$getState($getRoot(), toStringSet)];
      expect(t.a.read($read)).toEqual(['a', 'b']);
      expect(t.b.read($read)).toEqual(['a', 'b']);
      expect(fresh(t.a.doc, $read)).toEqual(['a', 'b']);
    });
  }
});

describe('an app edit in a read (D111) from a value that is not stored, or one that looks like a marker', () => {
  const hooks = new WeakMap<object, () => void>();
  class HookText extends TextNode {
    $config() {
      return this.config('r2b_hook_text', {extends: TextNode});
    }
    selectionTransform() {
      const editor = $getEditor();
      const fn = hooks.get(editor);
      if (fn !== undefined && $hasUpdateTag(COLLABORATION_TAG)) {
        hooks.delete(editor);
        fn();
      }
    }
  }

  for (const gc of GCS) {
    test(`Infinity to [1, undefined, 3] is written and read back, gc ${gc}`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          ),
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => {
        $getRoot().getAllTextNodes()[0].select(1, 1);
        $setState($getRoot(), anyValue, Infinity);
      });
      await t.sync();
      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyValue, [1, undefined, 3]);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(t.b.read($any)).toEqual([1, null, 3]);
      expect(t.a.read($any)).toEqual([1, null, 3]);
    });

    test(`["\\u0000unstored"] to [1, undefined, 3] is written and read back, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          );
          $setState($getRoot(), anyValue, ['\u0000unstored']);
        },
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyValue, [1, undefined, 3]);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(t.b.read($any)).toEqual([1, null, 3]);
      expect(t.a.read($any)).toEqual([1, null, 3]);
    });
  }
});

describe('a raw name with U+001F holding a scalar is a key of its own', () => {
  for (const gc of GCS) {
    test(`clearing s:foo\\u001fbar = 42 deletes it on peers and a fresh reader, gc ${gc}`, async () => {
      const scalar = createState('foo\u001fbar', {
        parse: (v: unknown) => (typeof v === 'number' ? v : 0),
      });
      const t = await setup($one, {gc});
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 701;
      const sv = Y.encodeStateVector(other);
      other.transact(() => {
        other.get(ROOT).setAttr('s:foo\u001fbar', 42 as never);
      });
      for (const p of t.peers) {
        Y.applyUpdate(p.doc, Y.encodeStateAsUpdate(other, sv), 'remote');
      }
      await t.sync();
      const $s = () => $getState($getRoot(), scalar);
      expect(t.a.read($s)).toBe(42);
      t.a.update(() => $setState($getRoot(), scalar, 0));
      await t.sync();
      expect(t.b.read($s)).toBe(0);
      expect(fresh(t.a.doc, $s)).toBe(0);
    });
  }
});

describe('a seed on a root that holds a deleted item under its name', () => {
  test('the seeded title goes after a deleted s:title of a higher client id, and shows', () => {
    const doc = createYDoc(null, {gc: false});
    doc.clientID = 9000000000000000;
    doc.transact(() => doc.get(ROOT).setAttr('s:r2b_title', 'old'));
    doc.transact(() => doc.get(ROOT).deleteAttr('s:r2b_title'));
    doc.clientID = 5;
    const editor = createEditor({
      namespace: 'r2b-tombstone',
      nodes: NODES,
      onError: e => {
        throw e;
      },
      onWarn: () => {},
    });
    editor.update(
      () => {
        $getRoot().clear();
        $one();
        $setState($getRoot(), title, 'seeded');
      },
      {discrete: true},
    );
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
      selfCheck: true,
    });
    binding.start();
    binding.initialize();
    expect(editor.read($title)).toBe('seeded');
    expect(fresh(doc, $title)).toBe('seeded');
    binding.dispose();
  });
});

// A key Lexical never takes from JSON (`constructor`, an unsafe key) next to
// a set-valued key, on the root and on a block: the author keeps its value,
// and every reader reads the key's default (null here), never a value
// inherited from Object.prototype (the Object function, before NodeState
// looked keys up as own properties). The same for blocks as for the root.
describe('a key named constructor next to a set-valued key', () => {
  const ctor = createState('constructor', {
    parse: (v: unknown) => (v === undefined ? null : v),
  });
  const set = createState('ctor_tags', {parse: arraySetValue(stringValue())});
  for (const where of ['root', 'block'] as const) {
    for (const withSet of [false, true]) {
      test(`${where}, set alongside ${withSet}`, async () => {
        const t = await setup($one);
        const $node = () =>
          where === 'root' ? $getRoot() : $getRoot().getFirstChildOrThrow();
        t.a.update(() => {
          $setState($node(), ctor, 'v');
          if (withSet) {
            $setState($node(), set, ['m']);
          }
        });
        await t.sync();
        const $read = () => $getState($node(), ctor);
        expect(t.a.read($read)).toBe('v');
        expect(t.b.read($read)).toBe(null);
        expect(fresh(t.a.doc, $read)).toBe(null);
        if (withSet) {
          expect(t.b.read(() => [...$getState($node(), set)])).toEqual(['m']);
        }
      });
    }
  }
});
