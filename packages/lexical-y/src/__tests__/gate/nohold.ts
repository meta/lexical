/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// The no-hold family: a differential family, judged by comparing two runs
// history by history (a history's final state on every peer and a fresh
// reader must be the same on both trees), not by an oracle of its own.
//
// A paragraph and a code line of split pieces carry random NodeState values
// (1-4 keys: scalar, object or set values; flat on the text class, the
// highlight class, both or neither; names that collide with ordinary
// fields: style, format, a custom JSON field ownFoo), with a code
// highlighter that keeps the values (a public Tokenizer) or the stock one
// that drops them. A peer changes values over random ranges, with no
// composition and nothing held: what a change to the view must leave alone.
//
// As in recipe.ts, keep every random draw out of object literals (lint
// sorts their keys, which would reorder the draws).

import type {GateEnv} from './env';

import {
  $createCodeHighlightNode,
  $createCodeNode,
  $isCodeHighlightNode,
  $isCodeNode,
  CodeHighlightNode,
} from '@lexical/code';
import {
  PrismTokenizer,
  registerCodeHighlighting as registerPrism,
} from '@lexical/code-prism';
import {
  loadCodeLanguage,
  loadCodeTheme,
  registerCodeHighlighting as registerShiki,
  ShikiTokenizer,
} from '@lexical/code-shiki';
import * as L from 'lexical';
import {appendFileSync} from 'node:fs';
import {beforeAll, test} from 'vitest';

import {
  $selectIn,
  freshReader,
  NODES,
  type Peer,
  setup,
} from '../utils/harness';
import {pick, rng} from './recipe';

type Shape = 'scalar' | 'object' | 'set';
type Key = {
  name: string;
  shape: Shape;
  flatText: boolean;
  flatHl: boolean;
  state: any;
};
const DEFAULT: Record<Shape, unknown> = {object: null, scalar: '', set: []};

function makeState(name: string, shape: Shape) {
  if (shape === 'scalar') {
    return L.createState(name, {parse: L.stringValue()});
  }
  if (shape === 'set') {
    return L.createState(name, {parse: L.arraySetValue(L.stringValue())});
  }
  return L.createState(name, {
    isEqual: (a: unknown, b: unknown) =>
      JSON.stringify(a) === JSON.stringify(b),
    parse: (v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? {...(v as object)}
        : null,
  });
}

const canonVal = (shape: Shape, v: unknown) =>
  shape === 'set'
    ? JSON.stringify([...((v as string[]) || [])].sort())
    : shape === 'object'
      ? v
        ? JSON.stringify(Object.fromEntries(Object.entries(v as object).sort()))
        : 'null'
      : JSON.stringify(v ?? '');

function makeClasses(tag: string, keys: Key[]) {
  const ft = keys
    .filter(k => k.flatText)
    .map(k => ({flat: true, stateConfig: k.state}));
  const fh = keys
    .filter(k => k.flatHl)
    .map(k => ({flat: true, stateConfig: k.state}));
  class TextCls extends L.TextNode {
    __ownFoo = 'MISSING';
    $config(): any {
      return this.config(`nc-text-${tag}`, {
        extends: L.TextNode,
        stateConfigs: ft,
      } as any);
    }
    static importJSON(j: any) {
      return L.$create(TextCls).updateFromJSON(j);
    }
    getOwnFoo() {
      return this.getLatest().__ownFoo;
    }
    setOwnFoo(v: string) {
      this.getWritable().__ownFoo = v;
      return this;
    }
    afterCloneFrom(p: this) {
      super.afterCloneFrom(p);
      this.__ownFoo = p.__ownFoo;
    }
    exportJSON(...args: any[]) {
      return {...(super.exportJSON as any)(...args), ownFoo: this.getOwnFoo()};
    }
    updateFromJSON(j: any) {
      super.updateFromJSON(j);
      return this.setOwnFoo(
        typeof j.ownFoo === 'string' ? j.ownFoo : 'MISSING',
      );
    }
  }
  class HlCls extends CodeHighlightNode {
    __ownFoo = 'MISSING';
    $config(): any {
      return this.config(`nc-hl-${tag}`, {
        extends: CodeHighlightNode,
        stateConfigs: fh,
      } as any);
    }
    static importJSON(j: any) {
      return L.$create(HlCls).updateFromJSON(j);
    }
    getOwnFoo() {
      return this.getLatest().__ownFoo;
    }
    setOwnFoo(v: string) {
      this.getWritable().__ownFoo = v;
      return this;
    }
    afterCloneFrom(p: this) {
      super.afterCloneFrom(p);
      this.__ownFoo = p.__ownFoo;
    }
    exportJSON(...args: any[]) {
      return {...(super.exportJSON as any)(...args), ownFoo: this.getOwnFoo()};
    }
    updateFromJSON(j: any) {
      super.updateFromJSON(j);
      return this.setOwnFoo(
        typeof j.ownFoo === 'string' ? j.ownFoo : 'MISSING',
      );
    }
  }
  return {HlCls, TextCls};
}

const recOf = (n: L.TextNode, keys: Key[]) => ({
  format: n.getFormat(),
  ownFoo:
    typeof (n as any).getOwnFoo === 'function' ? (n as any).getOwnFoo() : null,
  style: n.getStyle(),
  vals: Object.fromEntries(keys.map(k => [k.name, L.$getState(n, k.state)])),
});
type Rec = ReturnType<typeof recOf>;

function $applyRec(n: any, rec: Rec, keys: Key[], withOwn: boolean) {
  for (const k of keys) {
    L.$setState(n, k.state, rec.vals[k.name] as any);
  }
  n.setStyle(rec.style);
  n.setFormat(rec.format);
  if (withOwn && rec.ownFoo !== null && typeof n.setOwnFoo === 'function') {
    n.setOwnFoo(rec.ownFoo);
  }
  return n;
}

function makeTokenizer(
  base: any,
  keys: Key[],
  created: 'stock' | 'cls',
  HlCls: any,
  log: string[],
) {
  return {
    ...base,
    $tokenize(code: any, language?: string) {
      const src: Rec[] = [];
      for (const n of code.getAllTextNodes()) {
        const rec = recOf(n, keys);
        for (const _ of n.getTextContent()) {
          src.push(rec);
        }
      }
      const next = base.$tokenize(code, language);
      const total = next.reduce(
        (s: number, n: L.LexicalNode) => s + n.getTextContentSize(),
        0,
      );
      if (total !== src.length) {
        log.push(`carry-skipped ${total}/${src.length}`);
        return next;
      }
      let off = 0;
      const out: L.LexicalNode[] = [];
      for (const n of next) {
        const size = n.getTextContentSize();
        if (!L.$isTextNode(n) || L.$isTabNode(n)) {
          off += size;
          out.push(n);
          continue;
        }
        const text = n.getTextContent();
        const hl = $isCodeHighlightNode(n) ? n.getHighlightType() : null;
        let i = 0;
        while (i < text.length) {
          const sig = JSON.stringify(src[off + i]);
          let j = i + 1;
          while (j < text.length && JSON.stringify(src[off + j]) === sig) {
            j++;
          }
          const piece =
            created === 'cls'
              ? (L.$create(HlCls) as any)
                  .setTextContent(text.slice(i, j))
                  .setHighlightType(hl)
              : $createCodeHighlightNode(text.slice(i, j), hl);
          out.push($applyRec(piece, src[off + i], keys, created === 'cls'));
          i = j;
        }
        off += size;
      }
      return out;
    },
  };
}

const NAMES = ['k-a', 'k-b', 'k-c', 'markIds', 'style', 'format', 'ownFoo'];
const COLLIDE = new Set(['style', 'format', 'ownFoo', 'markIds']);

function sampleValue(r: () => number, shape: Shape) {
  if (shape === 'scalar') {
    return pick(r, ['s1', 's2', 's3']);
  }
  if (shape === 'object') {
    return pick(r, [{a: 1}, {a: 2}, {b: 'x'}, {a: 1, b: 'y'}]);
  }
  return pick(r, [['m1'], ['m2'], ['m1', 'm2'], ['m3'], ['m1', 'm3']]);
}

function makeConfig(seed: number, gc: boolean) {
  const r = rng(seed * 7477 + (gc ? 1 : 0) * 13 + 5);
  const nkeys = 1 + Math.floor(r() * 4);
  const names = [...NAMES].sort(() => r() - 0.5).slice(0, nkeys);
  const keys = names.map(name => {
    const shape =
      name === 'markIds'
        ? ('set' as const)
        : pick(r, ['scalar', 'object', 'set'] as const);
    const fl = COLLIDE.has(name)
      ? 'neither'
      : pick(r, ['text', 'hl', 'both', 'neither'] as const);
    return {
      flatHl: fl === 'hl' || fl === 'both',
      flatText: fl === 'text' || fl === 'both',
      name,
      shape,
    };
  });
  const variant = pick(r, [
    'code-same',
    'code-next',
    'near-code',
    'collab-code',
    'join-nohold',
    'convert-nohold',
  ] as const);
  const kind = r() < 0.6 ? 'preserve' : 'drop';
  const base = pick(r, ['Prism', 'Shiki']);
  const created = r() < 0.5 ? 'stock' : 'cls';
  const split = pick(r, [[6], [3, 6], [2, 4, 6], [1, 6], [5, 6]]);
  const storedCls = Array.from({length: 3}, () =>
    r() < 0.6 ? 'cls' : 'plain',
  );
  const init = Array.from({length: 3}, () =>
    keys.map(k => (r() < 0.5 ? null : sampleValue(r, k.shape))),
  );
  const codeInit = keys.map(k => (r() < 0.4 ? null : sampleValue(r, k.shape)));
  const style = Array.from({length: 3}, () =>
    pick(r, ['', '', 'color: red', 'font-size: 12px']),
  );
  const format = Array.from({length: 3}, () => pick(r, [0, 0, 1, 2, 8]));
  const ownFoo = Array.from({length: 3}, () =>
    pick(r, ['MISSING', 'pay1', 'pay2']),
  );
  const ops = Array.from({length: 1 + Math.floor(r() * 3)}, () => {
    const ki = Math.floor(r() * nkeys);
    const u = r();
    const s = r();
    const e = r();
    const arg = r();
    const arg2 = r();
    return {arg, arg2, e, ki, s, u};
  });
  return {
    codeInit,
    format,
    init,
    keys,
    ops,
    ownFoo,
    split,
    storedCls,
    style,
    tokenizer: {base, created, kind},
    variant,
  };
}
type NoHoldConfig = ReturnType<typeof makeConfig>;

function opFor(
  shape: Shape,
  u: number,
  arg: number,
  arg2: number,
): {kind: string; f: (old: any) => any} {
  const kinds =
    shape === 'scalar'
      ? ['set', 'clear']
      : shape === 'object'
        ? ['setobj', 'clear']
        : ['set', 'clear', 'add', 'remove'];
  const kind = kinds[Math.floor(u * kinds.length)];
  const val = sampleValue(rng(Math.floor(arg * 1e9)), shape);
  const m = ['m1', 'm2', 'm3', 'm4'][Math.floor(arg2 * 4)];
  if (kind === 'clear') {
    return {f: () => DEFAULT[shape], kind};
  }
  if (kind === 'add') {
    return {f: (old: string[]) => [...new Set([...(old || []), m])], kind};
  }
  if (kind === 'remove') {
    return {f: (old: string[]) => (old || []).filter(x => x !== m), kind};
  }
  return {f: () => val, kind};
}

async function runOne(seed: number, gc: boolean, fixed?: NoHoldConfig) {
  const cfg = fixed ?? makeConfig(seed, gc);
  const keys: Key[] = cfg.keys.map((k: any) => ({
    ...k,
    state: makeState(k.name, k.shape),
  }));
  const tag = `nh-${seed}-${gc ? 1 : 0}`;
  const {TextCls, HlCls} = makeClasses(tag, keys);
  const tlog: string[] = [];
  const base = cfg.tokenizer.base === 'Prism' ? PrismTokenizer : ShikiTokenizer;
  const tokenizer =
    cfg.tokenizer.kind === 'preserve'
      ? makeTokenizer(
          base,
          keys,
          cfg.tokenizer.created as 'stock' | 'cls',
          HlCls,
          tlog,
        )
      : base;
  const ids = seed % 2 === 0 ? [1, 2] : [2, 1];
  const TEXT = 'ABCDGH';
  // The code line starts as code tokens carrying initial values (per split
  // piece).
  const t = await setup(
    () => {
      const p = L.$createParagraphNode();
      let prev = 0;
      cfg.split.forEach((end: number, i: number) => {
        const n: any =
          cfg.storedCls[i] === 'cls'
            ? L.$create(TextCls)
                .setTextContent(TEXT.slice(prev, end))
                .setOwnFoo(cfg.ownFoo[i])
            : L.$createTextNode(TEXT.slice(prev, end));
        keys.forEach((k, ki) => {
          if (cfg.init[i][ki] !== null) {
            L.$setState(n, k.state, cfg.init[i][ki]);
          }
        });
        n.setStyle(cfg.style[i]);
        n.setFormat(cfg.format[i]);
        p.append(n);
        prev = end;
      });
      p.append(L.$createTextNode(' '));
      const code = $createCodeNode('javascript');
      prev = 0;
      cfg.split.forEach((end: number, i: number) => {
        const hl: any =
          cfg.storedCls[i] === 'cls'
            ? L.$create(HlCls)
                .setTextContent('let' + TEXT.slice(prev, end))
                .setOwnFoo(cfg.ownFoo[i])
            : $createCodeHighlightNode('let' + TEXT.slice(prev, end));
        keys.forEach((k, ki) => {
          if (cfg.codeInit[ki] !== null) {
            L.$setState(hl, k.state, cfg.codeInit[ki]);
          }
        });
        code.append(hl);
        prev = end;
      });
      L.$getRoot().append(p, code);
    },
    {
      gc,
      ids,
      nodes: [...NODES, TextCls, HlCls],
      prepare: (editor: L.LexicalEditor) => {
        if (cfg.tokenizer.base === 'Prism') {
          registerPrism(editor, tokenizer as any);
        } else {
          registerShiki(editor, tokenizer as any);
        }
        editor.registerNodeTransform(HlCls, (n: any) => {
          if ($isCodeNode(n.getParent())) {
            return;
          }
          n.replace(
            $applyRec(
              L.$create(TextCls).setTextContent(n.getTextContent()),
              recOf(n, keys),
              keys,
              true,
            ),
          );
        });
      },
    } as any,
  );
  const host = document.createElement('div');
  host.contentEditable = 'true';
  document.body.append(host);
  t.a.editor.setRootElement(host);
  host.focus();
  const view = (p: Peer) =>
    p.read(() =>
      L.$getRoot()
        .getChildren()
        .map(block => ({
          chars: L.$isElementNode(block)
            ? block.getAllTextNodes().flatMap(n => {
                const r = recOf(n, keys);
                const v = Object.fromEntries(
                  keys.map(k => [k.name, canonVal(k.shape, r.vals[k.name])]),
                );
                return [...n.getTextContent()].map(ch => ({
                  ch,
                  format: r.format,
                  ownFoo: r.ownFoo,
                  style: r.style,
                  type: n.getType(),
                  v,
                }));
              })
            : [],
          type: block.getType(),
        })),
    );
  let fresh: Peer | undefined;
  try {
    await t.sync();
    const variant = cfg.variant;
    if (variant === 'join-nohold' || variant === 'convert-nohold') {
      t.b.update(() => {
        const last = L.$getRoot().getLastChildOrThrow() as L.ElementNode;
        if (variant === 'join-nohold') {
          last.selectStart().deleteCharacter(true);
        } else {
          last.replace(L.$createParagraphNode(), true);
        }
        L.$setSelection(null);
      });
      await t.sync();
    }
    const actor = variant === 'collab-code' ? t.b : t.a;
    const line = variant === 'near-code' || variant === 'join-nohold' ? 0 : 1;
    const lineIdx = actor.read(() =>
      Math.min(line, L.$getRoot().getChildrenSize() - 1),
    );
    const lineText = actor.read(() =>
      L.$getRoot().getChildren()[lineIdx].getTextContent(),
    );
    const tLen = Math.min(lineText.length, 12);
    const ops = cfg.ops.map((o: any) => {
      const k = keys[o.ki];
      const {kind, f} = opFor(k.shape, o.u, o.arg, o.arg2);
      const s = Math.floor(o.s * tLen);
      const e = Math.min(tLen, s + 1 + Math.floor(o.e * (tLen - s)));
      return {e, f, ki: o.ki, kind, s};
    });
    actor.update(() => {
      for (const o of ops) {
        const st = keys[o.ki].state;
        for (const n of $selectIn([lineIdx], o.s, o.e).extract()) {
          if (L.$isTextNode(n)) {
            L.$setState(n, st, o.f(L.$getState(n, st)));
          }
        }
      }
      L.$setSelection(null);
    });
    await t.sync();
    if (variant === 'code-next') {
      // A later update that retokenizes the code line: type at its end.
      t.a.update(() => {
        const blk = L.$getRoot().getLastChildOrThrow() as L.ElementNode;
        const last = blk.getLastDescendant();
        if (L.$isTextNode(last)) {
          last.select(last.getTextContentSize(), last.getTextContentSize());
          (L.$getSelection() as L.RangeSelection).insertText(';');
        }
        L.$setSelection(null);
      });
      await t.sync();
    }
    await t.sync();
    fresh = await freshReader(t.a);
    const views = [...t.peers, fresh].map(view);
    return {
      cfg,
      errors: t.peers.flatMap(p => p.errors.map(String)),
      gc,
      ids,
      ops: ops.map(({f, ...o}: any) => o),
      seed,
      tlog: tlog.slice(0, 3),
      variant,
      views,
      warnings: t.peers.map(p => p.warnings.length),
    };
  } catch (e) {
    return {
      cfg,
      crash: String(e).slice(0, 300),
      errors: t.peers.flatMap(p => p.errors.map(String)),
      gc,
      ids,
      seed,
    };
  } finally {
    fresh?.stop();
    t.a.editor.setRootElement(null);
    host.remove();
    t.peers.forEach(p => p.stop());
  }
}

/**
 * The mark carry cell: the stock tokenizer, code tokens carrying markIds,
 * and a later edit that retokenizes the line.
 */
const MARK: NoHoldConfig = {
  codeInit: [['c1', 'c2']],
  format: [0, 0],
  init: [[null], [null]],
  keys: [{flatHl: false, flatText: false, name: 'markIds', shape: 'set'}],
  ops: [{arg: 0.5, arg2: 0.6, e: 0.3, ki: 0, s: 0, u: 0.6}],
  ownFoo: ['MISSING', 'MISSING'],
  split: [3, 6],
  storedCls: ['plain', 'plain'],
  style: ['', ''],
  tokenizer: {base: 'Prism', created: 'stock', kind: 'drop'},
  variant: 'code-next',
};

export function registerNoHold(env: GateEnv, seeds: number[]) {
  beforeAll(async () => {
    await loadCodeLanguage('javascript');
    await loadCodeTheme('one-light');
  });
  const out = `${env.out}/histories-part${env.part}.jsonl`;
  if (env.part === 0 && !env.seeds) {
    for (const gc of [false, true]) {
      for (const base of ['Prism', 'Shiki']) {
        test(`mark carry ${base} gc=${gc}`, async () => {
          const rec = await runOne(-1, gc, {
            ...MARK,
            tokenizer: {...MARK.tokenizer, base},
          });
          appendFileSync(
            out,
            JSON.stringify({cell: `mark-carry-${base}`, ...rec}) + '\n',
          );
        }, 600_000);
      }
    }
  }
  for (const gc of [false, true]) {
    test(`no-hold gc=${gc} seeds ${seeds[0]}..${
      seeds[seeds.length - 1]
    }`, async () => {
      for (const seed of seeds) {
        const rec = await runOne(seed, gc);
        appendFileSync(out, JSON.stringify(rec) + '\n');
      }
    }, 3_600_000);
  }
}
