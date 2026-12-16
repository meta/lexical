/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

// The binding's test fault hooks (internal/TestFaults.ts), which the
// generated-history gate arms for its error-path testing: an ordinary edit
// reaches both, and a fault thrown from either fails the write before it
// changes anything, after which the binding's recovery write brings every
// peer to the edit. A change that writes around Writer#$run or the Cursor
// primitives fails here, rather than silently turning the gate's
// error-path testing off.

import type {LexicalWarning} from 'lexical';

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {setTestFaultHooks} from '../../internal/TestFaults';
import {freshReader, setup} from '../utils/harness';

afterEach(() => setTestFaultHooks(null));

const $init = () => {
  $getRoot().append($createParagraphNode().append($createTextNode('hello')));
};
const $typeAtEnd = () => {
  const block = $getRoot().getFirstChildOrThrow();
  const text = $isElementNode(block) ? block.getFirstChild() : null;
  if (!$isTextNode(text)) {
    throw Error('expected a text node');
  }
  text.spliceText(text.getTextContentSize(), 0, '!');
};

describe('test fault hooks', () => {
  test('an edit reaches Writer#$run and a Cursor primitive', async () => {
    const t = await setup($init);
    const seen = {primitives: 0, runs: 0};
    setTestFaultHooks({
      cursorPrimitive: tr => {
        if (tr.doc === t.a.doc) {
          seen.primitives++;
        }
      },
      writerRun: tr => {
        if (tr.doc === t.a.doc) {
          seen.runs++;
        }
      },
    });
    t.a.update($typeAtEnd);
    await t.sync();
    expect(seen.runs).toBeGreaterThan(0);
    expect(seen.primitives).toBeGreaterThan(0);
    t.peers.forEach(p => p.stop());
  });

  for (const point of ['writerRun', 'cursorPrimitive'] as const) {
    test(`a fault at ${point} is recovered`, async () => {
      const t = await setup($init);
      let fired = 0;
      const fault = (tr: {doc: unknown}) => {
        if (tr.doc === t.a.doc && fired === 0) {
          fired++;
          throw Error('test fault');
        }
      };
      setTestFaultHooks(
        point === 'writerRun' ? {writerRun: fault} : {cursorPrimitive: fault},
      );
      t.a.update($typeAtEnd);
      await t.sync();
      setTestFaultHooks(null);
      expect(fired).toBe(1);
      expect(t.a.warningEvents.map(w => (w as LexicalWarning).code)).toContain(
        '@lexical/y/recovered-write',
      );
      const fresh = await freshReader(t.a);
      for (const p of [...t.peers, fresh]) {
        expect(p.errors).toEqual([]);
        expect(p.read(() => $getRoot().getTextContent())).toBe('hello!');
      }
      fresh.stop();
      t.peers.forEach(p => p.stop());
    });
  }
});
