/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Minimal repros of every storage-loss and divergence class the generated-
// history gate (src/__tests__/gate/) found when it was first run, before the
// fixes that closed them. Each case names its generator seed. The
// assertions are the gate's: the held R stored exactly once and live on A,
// B, C and a fresh reader, the peers and the fresh reader equal (A after
// composition end), and typed characters kept.

import * as L from 'lexical';
import {expect, test} from 'vitest';

import {$text as T, GateGroup, GateHost, GateInline} from '../../gate/nodes';
import {
  box,
  boxText,
  lineOf,
  P,
  type ReproCase,
  reproSession,
} from '../../gate/reproKit';

const X = '\ue000';
const Yc = '\ue001';

// Documents mirroring the generator's shapes.
const $line = (base: string, left: string, right: string) =>
  P(left, L.$create(GateInline).append(T(base)), right);
const sequence = (base: string, left: string, right: string) => () => {
  L.$getRoot().append(
    P('lead'),
    $line(base, left, right),
    L.$create(GateGroup).append(P('destination')),
    P('separator'),
  );
};
/** Hosts nested through their title slots; host i (from the inside) gets an occupied `other` slot when i is even. */
const nestedSlots =
  (depth: number, base: string, left: string, right: string) => () => {
    let content: L.LexicalNode = $line(base, left, right);
    for (let i = 0; i < depth; i++) {
      const h = L.$create(GateHost);
      L.$setSlot(h, 'title', content);
      if (i % 2 === 0) {
        L.$setSlot(h, 'other', P('occupied'));
      }
      content = h;
    }
    L.$getRoot().append(
      P('lead'),
      content,
      L.$create(GateGroup).append(P('destination')),
      P('separator'),
    );
  };
/** The slot hosts above the composed text, innermost first. */
type SlotHost = L.LexicalNode & L.SlotHostNode;
const $chain = () => {
  const out: {host: SlotHost; name: string}[] = [];
  for (
    let c: L.LexicalNode | null = boxText();
    c;
    c = c.getParent() ?? L.$getSlotHost(c)
  ) {
    const h = c.getParent() ? null : L.$getSlotHost(c);
    if (h) {
      const child = c;
      out.push({
        host: h as SlotHost,
        name: L.$getSlotNames(h).find(s => L.$getSlot(h, s)?.is(child))!,
      });
    }
  }
  return out;
};
const $deepJSON = (n: L.LexicalNode): Record<string, unknown> => {
  const j = n.exportJSON() as unknown as Record<string, unknown>;
  if (L.$isElementNode(n)) {
    j.children = n.getChildren().map($deepJSON);
  }
  const s = L.$getSlotNames(n);
  if (s.length) {
    j.$slots = Object.fromEntries(
      s.flatMap(k => {
        const v = L.$getSlot(n, k);
        return v ? [[k, $deepJSON(v)]] : [];
      }),
    );
  }
  return j;
};
const ALL: [string, boolean, number[]][] = [false, true].flatMap(gc =>
  [
    [1, 2, 3],
    [3, 2, 1],
  ].map(ids => [`gc=${gc} ids=${ids}`, gc, ids] as [string, boolean, number[]]),
);

type Case = ReproCase & {
  modes: ('local' | 'read-edit')[];
  seed: number;
  cls: string;
};

const cases: Case[] = [
  {
    build: sequence('abcabc', 'left', 'tail'),
    // Move the inline container to a new line after its line, then
    // Backspace at the start of that new line: the container ends up after
    // `tail` in its old line.
    burst: () => {
      const o = box();
      const ln = lineOf(o);
      const np = L.$createParagraphNode();
      ln.insertAfter(np);
      np.append(o);
      np.select(0, 0);
      const s = L.$getSelection();
      if (L.$isRangeSelection(s)) {
        s.deleteCharacter(true);
      }
    },
    cls: 'storage-loss (local, no refusal)',
    modes: ['local'],
    name: 'line-join-new-line-backspace',
    rAt: 0,
    seed: 849,
  },
  {
    build: sequence('abcabc', 'pre', 'post'),
    burst: () => {
      const o = box();
      (o.getPreviousSibling() as L.TextNode).setTextContent(X);
      (o.getNextSibling() as L.TextNode).setTextContent(Yc);
    },
    cls: 'storage-loss (read-edit, text-only)',
    modes: ['read-edit'],
    name: 'read-edit-siblings-set',
    rAt: 6,
    seed: 30,
    typed: [X, Yc],
  },
  {
    build: sequence('acbc', 'pre', 'right'),
    burst: () => {
      const o = box();
      const l = o.getPreviousSibling() as L.TextNode;
      const r = o.getNextSibling() as L.TextNode;
      l.spliceText(3, 0, X);
      r.spliceText(3, 0, Yc);
    },
    cls: 'storage-loss (read-edit, text-only)',
    modes: ['read-edit'],
    name: 'read-edit-sides-splice',
    rAt: 2,
    seed: 10,
    typed: [X, Yc],
  },
  {
    build: sequence('abc', 'left', 'tail'),
    burst: () => {
      const o = box();
      (o.getPreviousSibling() as L.TextNode).setTextContent(X);
      (o.getNextSibling() as L.TextNode).setTextContent(Yc);
    },
    cls: 'storage-loss (error path: an exception before mutation, then the recovery write)',
    fault: 'first-primitive',
    modes: ['local', 'read-edit'],
    name: 'error-path-siblings-set',
    rAt: 1,
    seed: 65,
    typed: [X, Yc],
  },
  {
    build: nestedSlots(1, 'abc', 'left', 'tail'),
    burst: () => {
      const {host} = $chain()[0];
      L.$setSlot(host, 'other', L.$getSlot(host, 'title')!);
    },
    cls: 'storage-loss (slot placement)',
    modes: ['local', 'read-edit'],
    name: 'slot-rename-over-occupied',
    rAt: 2,
    seed: 73,
  },
  {
    build: nestedSlots(2, 'abcabc', 'left', 'right'),
    burst: () => {
      const {host} = $chain()[0];
      L.$removeSlot(host, 'title');
    },
    cls: 'divergence (refused; A kept the removal, storage and peers kept the slot)',
    modes: ['local', 'read-edit'],
    name: 'nested-slot-remove-not-restored',
    rAt: 0,
    seed: 77,
  },
  {
    build: nestedSlots(3, 'abc', 'left', 'post'),
    burst: () => {
      const {host, name} = $chain()[1];
      L.$setSlot(
        host,
        name,
        L.$parseSerializedNode(
          $deepJSON(
            L.$getSlot(host, name)!,
          ) as unknown as L.SerializedLexicalNode,
        ),
      );
    },
    cls: 'divergence (refused; A showed no R after release)',
    modes: ['local', 'read-edit'],
    name: 'nested-slot-replace-not-restored',
    rAt: 2,
    seed: 83,
  },
  {
    build: nestedSlots(1, 'aba', 'pre', 'post'),
    burst: () => {
      const {host, name} = $chain()[0];
      L.$setSlot(
        host,
        name,
        L.$parseSerializedNode(
          $deepJSON(
            L.$getSlot(host, name)!,
          ) as unknown as L.SerializedLexicalNode,
        ),
      );
    },
    cls: 'divergence (read-edit, no warning; A showed no R after release)',
    modes: ['read-edit'],
    name: 'slot-replace-read-edit-early-return',
    rAt: 1,
    seed: 243,
  },
  {
    build: nestedSlots(2, 'abc', 'pre', 'post'),
    burst: () => {
      const {host} = $chain()[0];
      L.$setSlot(host, 'other', L.$getSlot(host, 'title')!);
      box().remove();
    },
    cls: 'divergence (refused; A not restored)',
    modes: ['local', 'read-edit'],
    name: 'nested-slot-rename-then-remove-owner',
    rAt: 1,
    seed: 5292,
  },
];

for (const c of cases) {
  for (const mode of c.modes) {
    for (const [label, gc, ids] of ALL) {
      test(`${c.name} seed=${c.seed} ${mode} ${label}`, async () => {
        const r = await reproSession(c, mode, gc, ids);
        expect(r.errors).toEqual([]);
        if (c.fault && c.fault !== 'none') {
          expect(r.faultFired).toBe(true);
        }
        expect({
          equal: r.equal,
          heldLive: r.heldLive,
          storageR: r.storageR,
          typedKept: r.typedKept,
          values: r.values,
        }).toEqual({
          equal: true,
          heldLive: [true, true, true, true],
          storageR: [1, 1, 1, 1],
          typedKept: true,
          values: Array(4).fill(r.values[3]),
        });
      }, 30_000);
    }
  }
}
