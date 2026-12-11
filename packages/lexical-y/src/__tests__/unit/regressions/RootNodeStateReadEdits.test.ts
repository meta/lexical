/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the third round of an independent
// review: an app's edit in a read's update (D111) that also touches a
// block, which the comparison of the read's nodes must count as a change
// of the root's NodeState (Infinity to null, -0 over 0, a hole over null,
// and a symbol while read only).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setState,
  COLLABORATION_TAG,
  createState,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {type YBinding} from '../../..';
import {readYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const GCS = [false, true] as const;

const title = createState('r3b_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const anyStrDefault = createState('r3b_any_str', {
  parse: (v: unknown) => (v === undefined ? '' : v),
});
const anyNullDefault = createState('r3b_any_null', {
  parse: (v: unknown) => v ?? null,
});

const hooks = new WeakMap<object, () => void>();
class HookText extends TextNode {
  $config() {
    return this.config('r3b_hook_text', {extends: TextNode});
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

const config = {nodes: [...NODES, HookText], onWarn: null, schemaVersion: 1};
const fresh = <T>(doc: Y.Doc, read: () => T): T =>
  readYState(Y.encodeStateAsUpdate(doc), config, read);
const setReadOnly = (binding: YBinding) =>
  (binding as unknown as {setStatus(s: string): void}).setStatus('readonly');

describe('an app edit in a read (D111) next to a block edit: the root counts as changed', () => {
  for (const gc of GCS) {
    test(`Infinity to null is written and read back, gc ${gc}`, async () => {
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
        $setState($getRoot(), anyStrDefault, Infinity);
      });
      await t.sync();
      const $val = () => $getState($getRoot(), anyStrDefault);
      expect(t.a.read($val)).toBe(Infinity);
      expect(t.b.read($val)).toBe('');

      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyStrDefault, null);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(hooks.has(t.a.editor)).toBe(false);
      expect(t.a.read($val)).toBe(null);
      expect(t.b.read($val)).toBe(null);
      expect(fresh(t.a.doc, $val)).toBe(null);
    });

    test(`-0 over 0 reads back as stored on the author, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          );
          $setState($getRoot(), anyNullDefault, 0);
        },
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      const $val = () => $getState($getRoot(), anyNullDefault);

      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyNullDefault, -0);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(hooks.has(t.a.editor)).toBe(false);
      expect(Object.is(t.a.read($val), 0)).toBe(true);
      expect(Object.is(t.b.read($val), 0)).toBe(true);
    });

    test(`while read only, a symbol next to a stored key is read back, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          );
          $setState($getRoot(), title, 'existing');
        },
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      setReadOnly(t.a.binding);
      const $val = () => $getState($getRoot(), anyNullDefault);

      const sym = Symbol('leak');
      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyNullDefault, () => sym);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(hooks.has(t.a.editor)).toBe(false);
      expect(t.a.read($val)).toBe(null);
    });
  }
});
