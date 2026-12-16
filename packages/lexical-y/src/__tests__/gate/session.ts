/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// One generated session in one configuration, judged by the oracle, and
// the reduction of a failing session. See README.md.
//
// A session: a random document with shared containers; A composes in a
// text node; B inserts R in that text, which A receives and holds; then a
// random burst of A-side operations runs either as a local update or inside
// TextNode#selectionTransform during A's read of C's unrelated edit (the
// read-edit mode). Undo and redo under the hold, composition end, an
// optional undo and redo afterwards, and a fresh reader follow.
//
// Every document character except the composed base text is a unique code
// point, so characters are conserved per character identity, not only as a
// bag.

import {createYDoc, YBinding} from '@lexical/y';
import * as Y from '@y/y';
import * as L from 'lexical';

import {NODES} from '../utils/harness';
import {OneShotFault} from './faults';
import {
  $text as T,
  GATE_NODES,
  GateGroup,
  GateHost,
  GateInline,
  GateWidget,
  reactions,
} from './nodes';
import {
  addBag,
  type Bag,
  bag,
  CLASS_ORDER,
  diffBag,
  INJECTED_FAULT,
  Intent,
  invariantHits,
  isTyped,
} from './oracle';
import {type Config, type Family, type Op, type Recipe, SAFE} from './recipe';

export type SessionOptions = {
  family: Family;
  /** '1': both halves of the storage invariant; 'flat': the flat half. */
  invariant: '' | '1' | 'flat';
  /** Plant a known defect after the session, to validate the oracle. */
  selftest: '' | 'dup' | 'loss' | 'typed' | 'r-dup' | 'r-loss' | 'diverge';
  /** Continue when the hold does not form, recording noHold. */
  relaxHold: boolean;
  /** No composition at all, for controls. */
  noCompose: boolean;
};

export const DEFAULT_OPTIONS: SessionOptions = {
  family: 'gate',
  invariant: '',
  noCompose: false,
  relaxHold: false,
  selftest: '',
};

const nodes = [...NODES, ...GATE_NODES];
const tone = L.createState('tone', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});

const tick = () => new Promise<void>(r => setTimeout(r, 0));
const flush = async () => {
  await tick();
  await tick();
};
const $walk = (n: L.LexicalNode = L.$getRoot()): L.LexicalNode[] => [
  n,
  ...(L.$isElementNode(n) ? n.getChildren().flatMap(c => $walk(c)) : []),
  ...L.$getSlotNames(n).flatMap(name => {
    const v = L.$getSlot(n, name);
    return v ? $walk(v) : [];
  }),
];
const $texts = (n?: L.LexicalNode) => $walk(n).filter(L.$isTextNode);
const $chars = () =>
  $texts()
    .map(n => n.getTextContent())
    .join('');
const jsonProjection = (j: any): any => {
  const node = (n: any): any => {
    const x = {...n};
    if (x.children) {
      x.children = x.children.map(node);
      delete x.textFormat;
      delete x.textStyle;
    }
    if (x.$slots) {
      x.$slots = Object.fromEntries(
        Object.entries(x.$slots).map(([k, v]) => [k, node(v)]),
      );
    }
    return x;
  };
  return {...j, root: node(j.root)};
};
/** Structure signature for refusal detection: R removed, adjacent text merged, formats ignored. */
const shapeSig = (j: any) => {
  const node = (n: any): any => {
    const out: any = {type: n.type};
    if (n.children) {
      const kids: any[] = [];
      for (const c of n.children) {
        if (typeof c.text === 'string') {
          const t = c.text.replace(/R/g, '');
          if (!t) {
            continue;
          }
          if (typeof kids[kids.length - 1] === 'string') {
            kids[kids.length - 1] += t;
          } else {
            kids.push(t);
          }
        } else {
          kids.push(node(c));
        }
      }
      out.children = kids;
    }
    if (n.$slots) {
      out.slots = Object.fromEntries(
        Object.entries(n.$slots).map(([k, v]) => [k, node(v)]),
      );
    }
    return out;
  };
  return JSON.stringify(node(j.root));
};
const $keyedSig = () =>
  JSON.stringify(
    $walk().flatMap(n => {
      if (L.$isTextNode(n)) {
        const t = n.getTextContent().replace(/R/g, '');
        return t ? [[n.getKey(), t]] : [];
      }
      return [[n.getKey(), n.getType()]];
    }),
  );

// ---------------------------------------------------------------------------
// Documents. Every label character gets a unique code point (U+0100 on),
// remembered in `legend` so records can be printed readably.

const makeAlloc = () => {
  let next = 0x100;
  const legend: Record<string, string> = {};
  const u = (s: string) =>
    [...s]
      .map(ch => {
        const c = String.fromCodePoint(next++);
        legend[c] = ch;
        return c;
      })
      .join('');
  return {legend, u};
};

function $initialize(
  rec: Recipe,
  secondary: boolean,
  u: (s: string) => string,
) {
  const P = (s: string) => L.$createParagraphNode().append(T(u(s)));
  const root = L.$getRoot();
  if (secondary) {
    const h = L.$create(GateHost);
    L.$setSlot(h, 'title', L.$createParagraphNode().append(T(u('second'))));
    L.$setSlot(h, 'other', P('occupied'));
    root.append(P('top'), h, P('separator'));
    return;
  }
  const box = L.$create(GateInline).append(
    T(rec.base).setFormat(rec.bChange ? 1 : 0),
  );
  const line = L.$createParagraphNode().append(
    T(u(rec.left)),
    box,
    T(u(rec.right)),
  );
  let content: L.LexicalNode = line;
  if (rec.shape === 'slot' || rec.shape === 'nested-slot') {
    for (let i = 0; i < rec.slotDepth; i++) {
      const h = L.$create(GateHost);
      L.$setSlot(h, 'title', content);
      if (i % 2 === 0) {
        L.$setSlot(h, 'other', P('occupied'));
      }
      content = h;
    }
  }
  if (rec.shape === 'decorator-slot') {
    const w = L.$create(GateWidget);
    L.$setSlot(w, 'title', content);
    L.$setSlot(w, 'other', P('aside'));
    content = w;
    if (rec.slotDepth > 1) {
      const h = L.$create(GateHost);
      L.$setSlot(h, 'title', content);
      content = h;
    }
  }
  for (let i = 0; i < rec.depth; i++) {
    content = L.$create(GateGroup).append(P('lead'), content);
  }
  root.append(
    P('lead'),
    content,
    L.$create(GateGroup).append(P('destination')),
  );
  for (let i = 0; i < rec.extras; i++) {
    root.append(
      L.$create(GateGroup).append(
        L.$createParagraphNode().append(
          L.$create(GateInline).append(T(u('extra'))),
        ),
      ),
    );
  }
  root.append(P('separator'));
}

// Locators: the same function finds the same node in every peer's view.
const $boxTextOf = (rec: Recipe) =>
  $texts().find(
    n =>
      n.getParent() instanceof GateInline &&
      n.getTextContent().replace('R', '') === rec.base &&
      n.getParentOrThrow().getParent() instanceof L.ParagraphNode &&
      n.getParentOrThrow().getParentOrThrow().getChildrenSize() === 3,
  ) ?? null;
const $targetOf = (rec: Recipe): L.TextNode | null => {
  const b = $boxTextOf(rec);
  if (!b) {
    return null;
  }
  if (rec.target === 'inline') {
    return b;
  }
  const box = b.getParentOrThrow();
  if (rec.target === 'left') {
    return box.getPreviousSibling() as L.TextNode;
  }
  if (rec.target === 'right') {
    return box.getNextSibling() as L.TextNode;
  }
  return (
    L.$getRoot().getFirstChildOrThrow() as L.ElementNode
  ).getFirstChildOrThrow() as L.TextNode;
};
const $separatorOf = (sep: string) =>
  $texts().find(n => n.getTextContent().startsWith(sep)) ?? null;

function makeNetwork(rec: Recipe, gc: boolean) {
  const peers: any[] = [];
  const queue: any[] = [];
  const origin = {};
  let pumping = false;
  const alloc = makeAlloc();
  const seps: string[] = [];
  const client = (id: number, seed?: Uint8Array) => {
    const doc = createYDoc(seed ?? null, {gc});
    doc.clientID = id;
    const app = doc.get('app');
    if (!seed) {
      app.setAttr('one', new Y.Node('editor-root'));
      app.setAttr('two', new Y.Node('editor-root'));
    }
    const views = ['one', 'two'].map((key, index) => {
      const errors: string[] = [];
      const warnings: any[] = [];
      const editor = L.createEditor({
        nodes,
        onError: e => {
          errors.push(String(e));
          throw e;
        },
        onWarn: (w: any) =>
          warnings.push({
            code: w.code,
            data: (w.data as any)?.reason
              ? {reason: (w.data as any).reason}
              : w.data,
            message: w.message,
          }),
      });
      if (!seed) {
        editor.update(
          () => {
            $initialize(rec, index === 1, alloc.u);
            seps[index] = L.$getRoot().getLastChildOrThrow().getTextContent();
          },
          {discrete: true},
        );
      }
      const root = app.getAttr(key) as Y.Node;
      const binding = new YBinding(editor, doc, {
        onStatus: null,
        root,
        schemaVersion: 1,
        selfCheck: true,
      });
      binding.start();
      if (!seed) {
        binding.initialize();
      }
      return {
        binding,
        editor,
        errors,
        json: () => editor.getEditorState().toJSON(),
        read: <X>(fn: () => X) => editor.getEditorState().read(fn),
        root,
        update: (fn: () => void) => {
          binding.undoManager!.stopCapturing();
          editor.update(fn, {discrete: true});
        },
        warnings,
      };
    });
    return {
      doc,
      stop: () =>
        views.forEach(v => {
          reactions.delete(v.editor);
          v.binding.dispose();
        }),
      views,
    };
  };
  const connect = () => {
    for (const peer of peers) {
      peer.doc.on('update', (u: Uint8Array, o: unknown) => {
        if (o === origin) {
          return;
        }
        for (const q of peers) {
          if (q !== peer) {
            queue.push([q, u]);
          }
        }
        if (pumping) {
          return;
        }
        pumping = true;
        try {
          while (queue.length) {
            const [q, packet] = queue.shift();
            Y.applyUpdate(q.doc, packet, origin);
          }
        } finally {
          pumping = false;
        }
      });
    }
  };
  return {client, connect, legend: alloc.legend, peers, seps};
}

// ---------------------------------------------------------------------------
// Operations (run inside A's update). Each records whether it applied.

const $live = (k: string | null | undefined) => {
  const n = k ? L.$getNodeByKey(k) : null;
  return n && n.isAttached() ? n : null;
};
const lineOf = (n: L.LexicalNode | null) => {
  let p = n?.getParent() ?? null;
  while (p && p.isInline()) {
    p = p.getParent();
  }
  return p;
};
const $upOf = (n: L.LexicalNode) => n.getParent() ?? L.$getSlotHost(n);
type SlotHost = L.LexicalNode & L.SlotHostNode;
const $slotChain = (n: L.LexicalNode | null) => {
  const out: {host: SlotHost; name: string}[] = [];
  for (let c = n; c; c = $upOf(c)) {
    const h = c.getParent() ? null : L.$getSlotHost(c);
    if (h) {
      const cc = c;
      const name = L.$getSlotNames(h).find(s => L.$getSlot(h, s)?.is(cc));
      if (name) {
        out.push({host: h as SlotHost, name});
      }
    }
  }
  return out;
};
// Rule Z support: placement of every element ancestor of the composed text
// (crossing slots by host and name), as parent plus relative order among
// siblings that existed before the burst.
const $ancestry = (n: L.LexicalNode | null) => {
  const out: L.LexicalNode[] = [];
  for (let c = n ? $upOf(n) : null; c && !L.$isRootNode(c); c = $upOf(c)) {
    out.push(c);
  }
  return out;
};
const $frame = (n: L.LexicalNode) => {
  const p = n.getParent();
  if (p) {
    return {at: 'c:' + p.getKey(), sibs: p.getChildren().map(x => x.getKey())};
  }
  const h = L.$getSlotHost(n);
  const name = h ? L.$getSlotNames(h).find(x => L.$getSlot(h, x)?.is(n)) : null;
  return {at: 's:' + h?.getKey() + ':' + name, sibs: [n.getKey()]};
};
function $containerSnapshot(key: string | null) {
  const n = key ? L.$getNodeByKey(key) : null;
  return {
    chain: $ancestry(n && n.isAttached() ? n : null).map(a => ({
      key: a.getKey(),
      type: a.getType(),
      ...$frame(a),
    })),
    keys: new Set($walk().map(x => x.getKey())),
  };
}
function $containerChanged(
  snap: ReturnType<typeof $containerSnapshot>,
): string[] {
  const out: string[] = [];
  for (const c of snap.chain) {
    const n = L.$getNodeByKey(c.key);
    if (!n || !n.isAttached()) {
      out.push(`${c.type} ${c.key} gone`);
      continue;
    }
    const f = $frame(n);
    if (f.at !== c.at) {
      out.push(`${c.type} ${c.key} ${c.at} -> ${f.at}`);
      continue;
    }
    const after = f.sibs.filter((k: string) => snap.keys.has(k));
    const common = c.sibs.filter((k: string) => after.includes(k));
    const ac = after.filter((k: string) => c.sibs.includes(k));
    if (common.indexOf(c.key) !== ac.indexOf(c.key)) {
      out.push(`${c.type} ${c.key} reordered`);
    }
  }
  return out;
}
const $deepJSON = (n: L.LexicalNode): any => {
  const j = n.exportJSON() as any;
  if (L.$isElementNode(n)) {
    j.children = n.getChildren().map($deepJSON);
  }
  const slots = L.$getSlotNames(n);
  if (slots.length) {
    j.$slots = Object.fromEntries(
      slots.flatMap(name => {
        const v = L.$getSlot(n, name);
        return v ? [[name, $deepJSON(v)]] : [];
      }),
    );
  }
  return j;
};
const $clone = (n: L.LexicalNode) => L.$parseSerializedNode($deepJSON(n));

function $operate(op: Op, ctx: any) {
  const root = L.$getRoot();
  const boxText = () => {
    const n = $live(ctx.boxTextKey);
    return L.$isTextNode(n) ? n : null;
  };
  const owner = () => {
    const n = boxText();
    const o = n?.getParents().find(x => x instanceof GateInline) as
      GateInline | undefined;
    return o ?? ($live(ctx.ownerKey) as GateInline | null);
  };
  const composed = () => {
    const n = $live(ctx.composedKey);
    return L.$isTextNode(n) ? n : null;
  };
  const typed = (base = 0xe000) => {
    const c = String.fromCodePoint(base + ctx.typedCount++);
    ctx.intent.typed.add(c);
    return c;
  };
  const td: Bag = {};
  const edit = (node: L.TextNode, fn: () => void) => {
    const prior = node.getTextContent();
    fn();
    const d = diffBag(bag(node.getLatest().getTextContent()), bag(prior));
    addBag(td, d);
    // Rule Z sub-class: was this text in R's line (or container) when the
    // burst began?
    const near =
      ctx.nearKeys?.has(node.getKey()) ||
      node.getKey() === ctx.composedKey ||
      (ctx.nearLine && lineOf(node.getLatest())?.getKey() === ctx.nearLine);
    for (const n of Object.values(d)) {
      if (n > 0) {
        if (near) {
          ctx.addedNear = (ctx.addedNear ?? 0) + n;
        } else {
          ctx.addedFar = (ctx.addedFar ?? 0) + n;
        }
      }
    }
  };
  const rekeyMap = (from: L.LexicalNode, to: L.LexicalNode) => {
    const a = $walk(from);
    const b = $walk(to);
    a.forEach((n, i) => {
      const k = n.getKey();
      if (b[i]) {
        if (ctx.boxTextKey === k) {
          ctx.boxTextKey = b[i].getKey();
        }
        if (ctx.composedKey === k) {
          ctx.composedKey = b[i].getKey();
        }
        if (ctx.ownerKey === k) {
          ctx.ownerKey = b[i].getKey();
        }
      }
    });
  };
  const destination = () => {
    const n = $live(ctx.destKey);
    return L.$isTextNode(n) ? n : null;
  };
  const otherGroup = (o: L.LexicalNode) =>
    root
      .getChildren()
      .find(
        x =>
          x instanceof GateGroup &&
          !(x instanceof GateHost) &&
          !$walk(x).some(y => y.is(o)) &&
          L.$isElementNode(x.getFirstChild()),
      ) as GateGroup | undefined;
  // A typed character born in a new node: requested text, in R's line.
  const born = (t: string) => {
    addBag(td, bag(t));
    ctx.addedNear = (ctx.addedNear ?? 0) + [...t].length;
    return t;
  };
  const before = bag($chars());
  let applied = false;
  const run = (): boolean => {
    const c = composed();
    const o = owner();
    const bt = boxText();
    const line = lineOf(o);
    switch (op.type) {
      case 'inside-splice':
        if (!c) {
          return false;
        }
        edit(c, () =>
          c.spliceText(Math.min(op.at, c.getTextContentSize()), 0, typed()),
        );
        return true;
      case 'inside-replace': {
        if (!c) {
          return false;
        }
        const at = Math.min(op.at, c.getTextContentSize());
        edit(c, () =>
          c.spliceText(at, Math.min(2, c.getTextContentSize() - at), typed()),
        );
        return true;
      }
      case 'ime-steps': {
        if (!c) {
          return false;
        }
        const at = Math.min(op.at, c.getTextContentSize());
        edit(c, () => c.spliceText(at, 0, typed(0xf000)));
        edit(c, () => c.getLatest().spliceText(at, 1, typed()));
        if (op.at % 2) {
          edit(c, () => c.getLatest().spliceText(at, 1, typed() + typed()));
        }
        const end = c.getLatest().getTextContentSize();
        c.getLatest().select(end, end);
        return true;
      }
      case 'sides-splice': {
        if (!o) {
          return false;
        }
        let any = false;
        for (const s of [o.getPreviousSibling(), o.getNextSibling()]) {
          if (L.$isTextNode(s)) {
            edit(s, () =>
              s.spliceText(Math.min(op.at, s.getTextContentSize()), 0, typed()),
            );
            any = true;
          }
        }
        return any;
      }
      case 'siblings-set': {
        if (!o) {
          return false;
        }
        let any = false;
        for (const s of [o.getPreviousSibling(), o.getNextSibling()]) {
          if (L.$isTextNode(s)) {
            edit(s, () => s.setTextContent(typed()));
            any = true;
          }
        }
        return any;
      }
      case 'line-text': {
        const first = root.getFirstChild();
        const t = L.$isElementNode(first) ? first.getFirstChild() : null;
        if (!L.$isTextNode(t)) {
          return false;
        }
        edit(t, () => t.spliceText(0, 0, typed()));
        return true;
      }
      case 'format':
        if (!c) {
          return false;
        }
        c.toggleFormat('bold');
        return true;
      case 'line-merge': {
        const prev = line?.getPreviousSibling();
        if (!L.$isParagraphNode(line) || !L.$isParagraphNode(prev)) {
          return false;
        }
        prev.append(...line.getChildren());
        line.remove();
        return true;
      }
      case 'backspace-join': {
        const prev = line?.getPreviousSibling();
        if (!L.$isParagraphNode(line) || !L.$isParagraphNode(prev)) {
          return false;
        }
        const first = line.getFirstChild();
        if (L.$isTextNode(first)) {
          first.select(0, 0);
        } else {
          line.select(0, 0);
        }
        const s = L.$getSelection();
        if (!L.$isRangeSelection(s)) {
          return false;
        }
        s.deleteCharacter(true);
        return true;
      }
      case 'cross-line-move': {
        const prev = line?.getPreviousSibling();
        if (!o || !L.$isParagraphNode(prev)) {
          return false;
        }
        prev.append(o);
        return true;
      }
      case 'new-line-move': {
        if (!o || !line || (!line.getParent() && !L.$getSlotHost(line))) {
          return false;
        }
        if (!line.getParent()) {
          return false;
        }
        const np = L.$createParagraphNode();
        line.insertAfter(np);
        np.append(o);
        return true;
      }
      case 'move-owner': {
        if (!o) {
          return false;
        }
        const dst = otherGroup(o);
        if (!dst) {
          return false;
        }
        (dst.getFirstChildOrThrow() as L.ElementNode).append(o);
        return true;
      }
      case 'move-ancestor': {
        const from = bt ?? o;
        if (!from) {
          return false;
        }
        let top: L.LexicalNode = from;
        for (;;) {
          const up = $upOf(top);
          if (!up || L.$isRootNode(up)) {
            break;
          }
          top = up;
        }
        if (!top.getParent()) {
          return false;
        }
        root.append(top);
        return true;
      }
      case 'rekey-owner':
        if (!o) {
          return false;
        }
        rekeyMap(o, o.replace(L.$create(GateInline), true));
        ctx.ownerKey = owner()?.getKey() ?? null;
        return true;
      case 'rekey-text': {
        if (!bt) {
          return false;
        }
        const next = T(bt.getTextContent())
          .setFormat(bt.getFormat())
          .setStyle(bt.getStyle());
        const k = bt.getKey();
        bt.replace(next);
        if (ctx.composedKey === k) {
          ctx.composedKey = next.getKey();
        }
        ctx.boxTextKey = next.getKey();
        return true;
      }
      case 'remove-owner':
        if (!o) {
          return false;
        }
        o.remove();
        return true;
      case 'remove-line':
        if (!line || !line.getParent()) {
          return false;
        }
        line.remove();
        return true;
      case 'wrap-owner': {
        if (!o) {
          return false;
        }
        const next = L.$create(GateInline);
        o.insertBefore(next);
        next.append(o);
        return true;
      }
      case 'unwrap-owner': {
        if (!o) {
          return false;
        }
        for (const child of o.getChildren()) {
          o.insertBefore(child);
        }
        o.remove();
        return true;
      }
      case 'wrap-line': {
        if (!line || !line.getParent()) {
          return false;
        }
        const g = L.$create(GateGroup);
        line.insertBefore(g);
        g.append(line);
        return true;
      }
      case 'enter-split': {
        if (!o || !line || !line.getParent()) {
          return false;
        }
        const rest = o.getNextSiblings();
        if (!rest.length) {
          return false;
        }
        const np = L.$createParagraphNode();
        line.insertAfter(np);
        np.append(...rest);
        return true;
      }
      case 'slot-rename':
      case 'slot-replace':
      case 'slot-remove': {
        const chain = $slotChain(bt ?? o);
        if (!chain.length) {
          return false;
        }
        const {host, name} = chain[op.at % chain.length];
        const v = L.$getSlot(host, name)!;
        if (op.type === 'slot-rename') {
          const to = name === 'title' ? 'other' : 'title';
          L.$setSlot(host, to, v);
        } else if (op.type === 'slot-replace') {
          const next = $clone(v);
          L.$setSlot(host, name, next);
          rekeyMap(v, next);
        } else {
          L.$removeSlot(host, name);
        }
        return true;
      }
      case 'merge-existing': {
        if (!o || !bt) {
          return false;
        }
        const prefix = o.getPreviousSibling();
        if (!L.$isTextNode(prefix)) {
          return false;
        }
        edit(prefix, () =>
          prefix.spliceText(0, prefix.getTextContentSize(), ''),
        );
        o.insertBefore(bt);
        o.remove();
        const k = bt.getKey();
        prefix.getLatest().mergeWithSibling(bt.getLatest());
        if (ctx.composedKey === k) {
          ctx.composedKey = prefix.getKey();
        }
        ctx.boxTextKey = prefix.getKey();
        return true;
      }
      case 'merge-destination': {
        const d = destination();
        if (!o || !bt || !d || bt.is(d) || !d.getParent()) {
          return false;
        }
        d.insertAfter(bt);
        const k = bt.getKey();
        const merged = d.getLatest().mergeWithSibling(bt.getLatest());
        if (ctx.composedKey === k) {
          ctx.composedKey = merged.getKey();
        }
        ctx.boxTextKey = merged.getKey();
        if (op.at % 2) {
          o.remove();
        }
        return true;
      }
      case 'move-text-out': {
        const d = destination();
        if (!o || !bt || !d || bt.is(d) || !d.getParent()) {
          return false;
        }
        d.getParentOrThrow().append(bt);
        o.remove();
        return true;
      }
      case 'normalize-merge': {
        const outside = $texts().find(
          x =>
            !x.getParents().some(p => p instanceof GateInline) &&
            x.getKey() !== ctx.composedKey &&
            x.getTextContentSize() > 1,
        );
        if (!outside) {
          return false;
        }
        outside.splitText(1 + (op.at % (outside.getTextContentSize() - 1)));
        return true;
      }
      case 'new-bold-after':
      case 'new-bold-before':
      case 'new-italic-after':
      case 'new-plain-after': {
        if (!c) {
          return false;
        }
        const fmt =
          op.type === 'new-italic-after'
            ? 2
            : op.type === 'new-plain-after'
              ? 0
              : 1;
        const ch = born(typed());
        const t = T(ch).setFormat(fmt).toggleUnmergeable();
        ctx.expectFormat[ch] = fmt;
        if (op.type === 'new-bold-before') {
          c.insertBefore(t);
        } else {
          c.insertAfter(t);
        }
        if (op.at % 2) {
          t.select(1, 1);
        }
        return true;
      }
      case 'retone-right': {
        if (!o) {
          return false;
        }
        const sib = o.getNextSibling();
        if (!L.$isTextNode(sib)) {
          return false;
        }
        L.$setState(sib, tone, 'y');
        return true;
      }
      case 'tone-right':
      case 'untone-right':
      case 'splice-right':
      case 'set-right': {
        if (!o) {
          return false;
        }
        const sib = o.getNextSibling();
        if (!L.$isTextNode(sib)) {
          return false;
        }
        if (op.type === 'tone-right') {
          L.$setState(sib, tone, 'a');
        } else if (op.type === 'untone-right') {
          L.$setState(sib, tone, '');
        } else if (op.type === 'splice-right') {
          edit(sib, () =>
            sib.spliceText(
              Math.min(op.at, sib.getTextContentSize()),
              0,
              typed(),
            ),
          );
        } else {
          edit(sib, () => sib.setTextContent(typed() + typed()));
        }
        return true;
      }
      case 'new-bold-after-mergeable': {
        if (!c) {
          return false;
        }
        const t = T(born(typed())).setFormat(1);
        c.insertAfter(t);
        return true;
      }
      case 'new-bold-between': {
        if (!c || c.getTextContentSize() < 2) {
          return false;
        }
        const k = 1 + (op.at % (c.getTextContentSize() - 1));
        const [x] = c.splitText(k);
        const ch = born(typed());
        const t = T(ch).setFormat(1).toggleUnmergeable();
        ctx.expectFormat[ch] = 1;
        x.getLatest().insertAfter(t);
        t.select(1, 1);
        return true;
      }
      case 'replace-same-text': {
        if (!c) {
          return false;
        }
        const next = T(c.getTextContent())
          .setFormat(c.getFormat())
          .setStyle(c.getStyle());
        const k = c.getKey();
        c.replace(next);
        if (ctx.composedKey === k) {
          ctx.composedKey = next.getKey();
        }
        if (ctx.boxTextKey === k) {
          ctx.boxTextKey = next.getKey();
        }
        return true;
      }
      case 'copy-node': {
        if (!c) {
          return false;
        }
        const copy = L.$copyNode(c);
        c.insertAfter(copy);
        ctx.copied = true;
        return true;
      }
      case 'split-tail': {
        if (!c || c.getTextContentSize() < 2) {
          return false;
        }
        c.splitText(1 + (op.at % (c.getTextContentSize() - 1)));
        return true;
      }
      case 'reuse-merge-reattach': {
        if (!c) {
          return false;
        }
        const t = T(born(typed()));
        c.insertAfter(t);
        const k = c.getKey();
        const m = c.getLatest().mergeWithSibling(t.getLatest());
        if (ctx.composedKey === k) {
          ctx.composedKey = m.getKey();
        }
        const back = t.getLatest();
        m.insertAfter(back);
        if (op.at % 2) {
          const m2 = m.getLatest().mergeWithSibling(back.getLatest());
          ctx.composedKey = m2.getKey();
        } else {
          back.getLatest().spliceText(0, 0, born(typed()));
          back.getLatest().splitText(1);
        }
        return true;
      }
      case 'reuse-split-merge': {
        if (!c || c.getTextContentSize() < 2) {
          return false;
        }
        const k = 1 + (op.at % (c.getTextContentSize() - 1));
        const [x, d] = c.splitText(k);
        d.getLatest().spliceText(0, 0, born(typed()));
        const m = x.getLatest().mergeWithSibling(d.getLatest());
        ctx.composedKey = m.getKey();
        const back = d.getLatest();
        m.insertAfter(back);
        back
          .getLatest()
          .spliceText(back.getLatest().getTextContentSize(), 0, born(typed()));
        if (op.at % 2) {
          m.getLatest().mergeWithSibling(back.getLatest());
        }
        return true;
      }
      case 'splice-after-merge': {
        if (!c) {
          return false;
        }
        const t = T(born(typed()));
        c.insertAfter(t);
        const m = c.getLatest().mergeWithSibling(t.getLatest());
        ctx.composedKey = m.getKey();
        m.getLatest().spliceText(
          Math.min(op.at, m.getLatest().getTextContentSize()),
          0,
          born(typed()),
        );
        if (op.at % 2) {
          const t2 = t.getLatest();
          t2.setTextContent(born(typed()));
          m.getLatest().insertBefore(t2);
        }
        return true;
      }
      case 'temp-node-cycle': {
        if (!o || !line) {
          return false;
        }
        const t = T(born(typed()));
        line.append(t);
        t.getLatest().remove();
        o.insertBefore(t.getLatest());
        const left = t.getLatest().getPreviousSibling();
        if (L.$isTextNode(left) && op.at % 2) {
          left.mergeWithSibling(t.getLatest());
        } else if (L.$isTextNode(left)) {
          t.getLatest().spliceText(1, 0, born(typed()));
          t.getLatest().splitText(1);
        }
        return true;
      }
      case 'merge-into-new-then-split': {
        if (!c) {
          return false;
        }
        const t = T(born(typed()));
        c.insertBefore(t);
        const k = c.getKey();
        const m = t.getLatest().mergeWithSibling(c.getLatest());
        if (ctx.composedKey === k) {
          ctx.composedKey = m.getKey();
        }
        if (ctx.boxTextKey === k) {
          ctx.boxTextKey = m.getKey();
        }
        const n = m.getLatest().getTextContentSize();
        if (n > 1) {
          m.getLatest().splitText(1 + (op.at % (n - 1)));
        }
        return true;
      }
      case 'other-root-text': {
        const t = $texts()[0];
        if (!t) {
          return false;
        }
        edit(t, () => t.spliceText(0, 0, typed()));
        return true;
      }
      case 'other-root-slot': {
        const h = $walk().find(x => x instanceof GateHost);
        const v = h ? L.$getSlot(h, 'title') : null;
        if (!h || !v) {
          return false;
        }
        L.$setSlot(h, 'other', v);
        return true;
      }
      case 'other-root-move': {
        const h = $walk().find(x => x instanceof GateHost);
        if (!h || !h.getParent()) {
          return false;
        }
        root.append(h);
        return true;
      }
    }
    throw Error('unknown operation ' + op.type);
  };
  try {
    applied = run();
  } catch (e) {
    ctx.fixtureErrors.push(op.type + ': ' + String(e));
  }
  if (Object.keys(td).length) {
    ctx.intent.text(td, op.type);
    for (const n of Object.values(td)) {
      if (n > 0) {
        ctx.added = (ctx.added ?? 0) + n;
      }
    }
  }
  const residual = diffBag(diffBag(bag($chars()), before), td);
  if (Object.keys(residual).length) {
    ctx.intent.structure(residual, op.type);
  }
  ctx.applied.push({applied, root: op.root, type: op.type});
}

// ---------------------------------------------------------------------------
// Storage probes

const liveR = (doc: any) => {
  let n = 0;
  for (const structs of doc.store.clients.values()) {
    for (const it of structs) {
      if (
        it instanceof Y.Item &&
        !it.deleted &&
        it.content instanceof Y.ContentString
      ) {
        n += it.content.str.split('R').length - 1;
      }
    }
  }
  return n;
};
const rIds = (doc: any) => {
  const out: {client: number; clock: number}[] = [];
  for (const structs of doc.store.clients.values()) {
    for (const it of structs) {
      if (
        it instanceof Y.Item &&
        !it.deleted &&
        it.content instanceof Y.ContentString
      ) {
        for (let i = 0; i < it.content.str.length; i++) {
          if (it.content.str[i] === 'R') {
            out.push({client: it.id.client, clock: it.id.clock + i});
          }
        }
      }
    }
  }
  return out;
};
const idLive = (doc: any, id: {client: number; clock: number}) => {
  try {
    const it = doc.store.getItem(Y.createID(id.client, id.clock));
    return it instanceof Y.Item && !it.deleted;
  } catch {
    return false;
  }
};
const snap = (p: any) => ({
  chars: p.views.map((v: any) => v.read($chars)),
  json: p.views.map((v: any) => jsonProjection(v.json())),
  rFormats: p.views.flatMap((v: any) =>
    v.read(() =>
      $texts().flatMap(n =>
        [...n.getTextContent()]
          .filter(ch => ch === 'R')
          .map(() => [n.getFormat(), n.getStyle()]),
      ),
    ),
  ),
  status: p.views.map((v: any) => v.binding.status),
});

// ---------------------------------------------------------------------------
// One session in one configuration

export async function runSession(
  rec: Recipe,
  cfg: Config,
  detail = false,
  options: SessionOptions = DEFAULT_OPTIONS,
) {
  const {gc, ids, mode} = cfg;
  const invariant = options.invariant !== '';
  const flatOnly = options.invariant === 'flat';
  const net = makeNetwork(rec, gc);
  let a: any = null;
  let fresh: any = null;
  let dom: HTMLElement | null = null;
  let phase = 'setup';
  let setupError: string | null = null;
  let error: string | null = null;
  const diagnostics: string[] = [];
  const phases: any[] = [];
  const intent = new Intent();
  const oldConsole = console.warn;
  console.warn = (...args: any[]) => {
    if (diagnostics.length < 16) {
      diagnostics.push(args.map(String).join(' ').slice(0, 300));
    }
  };
  let fault: OneShotFault | null = null;
  const ctx: any = {
    added: 0,
    addedFar: 0,
    addedNear: 0,
    applied: [],
    burstDone: false,
    called: 0,
    containerChanges: [],
    copied: false,
    expectFormat: {},
    fixtureErrors: [],
    intent,
    typedCount: 0,
  };
  const invHits: string[] = [];
  const editorTones = (p: any) => {
    const m: Record<string, string> = {};
    p.views.forEach((v: any) =>
      v.read(() => {
        for (const n of $texts()) {
          const t = L.$getState(n, tone);
          if (t) {
            for (const ch of n.getTextContent()) {
              m[ch] = t;
            }
          }
        }
      }),
    );
    return m;
  };
  const phaseCheck = () => {
    if (!invariant) {
      return;
    }
    net.peers.forEach((p: any, i: number) => {
      const ed = editorTones(p);
      for (const h of invariantHits(
        p.doc,
        ch => (ed[ch] !== undefined ? {'s:tone': ed[ch]} : null),
        true,
        flatOnly,
      )) {
        if (invHits.length < 12) {
          invHits.push(
            `${['A', 'B', 'C'][i]} at end of ${phase}: ${h}${
              h.startsWith('flat') ? ' [vs own editor]' : ''
            }`,
          );
        }
      }
    });
  };
  const expectFlat = (ch: string) =>
    ctx.toneByChar?.[ch] !== undefined ? {'s:tone': ctx.toneByChar[ch]} : null;
  let noHold = false;
  let heldText = '';
  let heldIds: {client: number; clock: number}[] = [];
  let nextJSON: string | null = null;
  let postEdit: string | null = null;
  let nextKeyed: string | null = null;
  let postKeyed: string | null = null;
  let earlyRelease = false;
  const fail = (m: string): never => {
    throw Object.assign(Error(m), {fixture: true});
  };
  try {
    a = net.client(ids[0]);
    net.peers.push(a);
    await flush();
    const seed = Y.encodeStateAsUpdate(a.doc);
    net.peers.push(net.client(ids[1], seed), net.client(ids[2], seed));
    await flush();
    net.connect();
    for (const p of net.peers) {
      p.views.forEach((v: any) => v.binding.undoManager!.clear());
    }
    if (invariant) {
      net.peers.forEach((p: any, i: number) =>
        p.doc.on('afterTransaction', (tr: any) => {
          if (invHits.length >= 12) {
            return;
          }
          const wasFault = fault !== null && fault.pending && i === 0;
          if (wasFault) {
            fault!.pending = false;
          }
          const undoTr =
            wasFault ||
            p.views.some((v: any) => tr.origin === v.binding.undoManager) ||
            i === 2 ||
            (i === 1 && phase !== 'setup') ||
            (i === 0 && phase === 'setup');
          const ed = editorTones(p);
          for (const h of invariantHits(
            p.doc,
            ch => (ed[ch] !== undefined ? {'s:tone': ed[ch]} : null),
            tr.local && !undoTr,
            flatOnly,
          )) {
            if (invHits.length < 12) {
              invHits.push(
                `${['A', 'B', 'C'][i]} after ${phase}${
                  tr.local ? ' (local)' : ''
                }: ${h}${h.startsWith('flat') ? ' [vs own editor]' : ''}`,
              );
            }
          }
        }),
      );
    }
    const [, b, c] = net.peers;
    const av = a.views[0];
    dom = document.createElement('div');
    dom.contentEditable = 'true';
    document.body.append(dom);
    av.editor.setRootElement(dom);
    dom.focus();
    av.update(() => {
      const n = $targetOf(rec) ?? fail('no composition target');
      const at = Math.min(1, n.getTextContentSize());
      n.select(at, at);
      if (!options.noCompose) {
        L.$setCompositionKey(n.getKey());
      }
    });
    await flush();
    if (rec.bChange === 'unbold-then-R') {
      b.views[0].update(() => {
        const n = $targetOf(rec) ?? fail('B has no composition target');
        n.setFormat(0);
        L.$setSelection(null);
      });
      await flush();
    }
    b.views[0].update(() => {
      const n = $targetOf(rec) ?? fail('B has no composition target');
      if (rec.bChange === 'unbold+R') {
        n.setFormat(0);
      }
      n.spliceText(Math.min(rec.rAt, n.getTextContentSize()), 0, 'R');
      L.$setSelection(null);
    });
    await flush();
    const shown = av.read($chars);
    const stored = b.views[0].read($chars);
    if (shown.includes('R') || stored.split('R').length !== 2) {
      if (options.relaxHold) {
        noHold = true;
      } else {
        fail('the received hold was not established');
      }
    }
    if (rec.bTone === 'n5') {
      av.update(() => {
        const bt = $boxTextOf(rec);
        const sib = bt?.getParentOrThrow().getNextSibling();
        if (!L.$isTextNode(sib)) {
          fail('n5: right sibling missing');
        }
        L.$setState(sib as L.TextNode, tone, 'x');
      });
      await flush();
      c.views[0].update(() => {
        const bt = $boxTextOf(rec);
        const sib = bt?.getParentOrThrow().getNextSibling() as L.TextNode;
        if (!L.$isTextNode(sib)) {
          fail('n5: C right sibling missing');
        }
        sib.spliceText(Math.min(2, sib.getTextContentSize()), 0, '\u2603');
        L.$setSelection(null);
      });
      await flush();
      ctx.n5 = true;
    } else if (rec.bTone && rec.bTone !== 'none') {
      const side = rec.bTone.startsWith('left') ? 'left' : 'right';
      const sideChars = b.views[0].read(() => {
        const bt = $boxTextOf(rec);
        const sib =
          side === 'left'
            ? bt?.getParentOrThrow().getPreviousSibling()
            : bt?.getParentOrThrow().getNextSibling();
        return L.$isTextNode(sib) ? [...sib.getTextContent()] : [];
      });
      ctx.toneByChar = Object.fromEntries(
        sideChars.map((ch: string) => [ch, 'b']),
      );
      b.views[0].update(() => {
        const bt = $boxTextOf(rec);
        const sib =
          side === 'left'
            ? bt?.getParentOrThrow().getPreviousSibling()
            : bt?.getParentOrThrow().getNextSibling();
        if (!L.$isTextNode(sib)) {
          fail('B tone target missing');
        }
        L.$setState(sib as L.TextNode, tone, 'b');
        L.$setSelection(null);
      });
      await flush();
      if (rec.bTone.includes('undo')) {
        ctx.toneByChar = {};
        b.views[0].binding.undo();
        await flush();
      }
      ctx.bLeftChars = new Set<string>();
      b.views[0].read(() => {
        const bt = $boxTextOf(rec);
        const l = bt?.getParentOrThrow().getPreviousSibling();
        if (L.$isTextNode(l)) {
          for (const ch of l.getTextContent()) {
            ctx.bLeftChars.add(ch);
          }
        }
      });
    }
    heldText = b.views[0].read($chars);
    heldIds = rIds(a.doc);
    if (heldIds.length !== 1) {
      fail('held R not found exactly once in A storage');
    }
    intent.base = bag(
      b.views
        .map((v: any) => v.read($chars))
        .join('')
        .replace('R', ''),
    );
    av.read(() => {
      let bt = $boxTextOf(rec);
      let t = $targetOf(rec);
      // With no hold (relaxHold), A shows B's change and the composed text
      // may be split around R: use the composed node (composition key) or
      // the first text of that container.
      if (noHold && !bt) {
        const box = $walk().find(
          n =>
            n instanceof GateInline &&
            (n as L.ElementNode).getChildren().every(L.$isTextNode) &&
            (n as L.ElementNode).getTextContent().replace(/R/g, '') ===
              rec.base,
        ) as L.ElementNode | undefined;
        if (box) {
          const kids = box.getChildren() as L.TextNode[];
          const ck = (L as any).$getCompositionKey?.() ?? null;
          bt =
            kids.find(k => k.getKey() === ck) ??
            kids.find(
              k =>
                !k.getTextContent().includes('R') || k.getTextContentSize() > 1,
            ) ??
            kids[0];
          if (rec.target === 'inline') {
            t = bt;
          }
        }
      }
      ctx.boxTextKey = bt?.getKey();
      ctx.ownerKey = bt?.getParent()?.getKey();
      ctx.composedKey = t?.getKey();
      ctx.destKey = $texts()
        .find(
          n =>
            n.getParent()?.getParent() instanceof GateGroup &&
            !(n.getParent()?.getParent() instanceof GateHost) &&
            n.getParentOrThrow().getParentOrThrow().getChildrenSize() === 1 &&
            !(n.getParent() instanceof GateInline),
        )
        ?.getKey();
    });
    for (const p of net.peers) {
      for (const v of p.views) {
        v.warnings.length = 0;
      }
    }
    if (detail) {
      phases.push({peers: net.peers.map(snap), phase: 'held'});
    }
    // Error-path testing: one-shot writer exception before mutation, at the
    // entry of A's k-th writer run, or at the k-th run's first Cursor
    // primitive while its transaction is still unchanged. The recovery
    // write then runs.
    fault = new OneShotFault(
      a.doc,
      rec.fault.point,
      rec.fault.run,
      () => phase,
    );
    fault.install();
    const unlisten = av.editor.registerUpdateListener(({editorState}: any) => {
      if (ctx.burstDone && nextJSON === null) {
        nextJSON = shapeSig(editorState.toJSON());
        nextKeyed = editorState.read($keyedSig);
      }
    });
    phase = 'edit';
    fault.armed = true;
    const $burst = () => {
      ctx.called++;
      const snap0 = $containerSnapshot(ctx.composedKey);
      {
        const c0 = $live(ctx.composedKey);
        const ln = c0 ? lineOf(c0) : null;
        ctx.nearLine = ln?.getKey() ?? null;
        ctx.nearKeys = new Set(ln ? $walk(ln).map(x => x.getKey()) : []);
      }
      for (const op of rec.ops) {
        if (op.root === 0) {
          $operate(op, ctx);
        }
      }
      ctx.containerChanges = $containerChanged(snap0);
      if (rec.bTone) {
        ctx.tonePre = ctx.toneByChar ?? {};
        ctx.toneByChar = {};
        for (const n of $texts()) {
          const v = L.$getState(n, tone);
          for (const ch of n.getTextContent()) {
            if (!ctx.bLeftChars?.has(ch) && v) {
              ctx.toneByChar[ch] = v;
            }
          }
        }
        if (rec.bTone === 'left') {
          for (const ch of ctx.bLeftChars ?? []) {
            ctx.toneByChar[ch] = 'b';
          }
        }
        ctx.tonePost = ctx.toneByChar;
      }
      const s = L.$getSelection();
      if (
        L.$isRangeSelection(s) &&
        (!L.$getNodeByKey(s.anchor.key)?.isAttached() ||
          !L.$getNodeByKey(s.focus.key)?.isAttached())
      ) {
        L.$setSelection(null);
      }
      ctx.burstDone = true;
    };
    const trigger = (index: number, label: string) => {
      c.views[index].update(() => {
        const n =
          $separatorOf(net.seps[index]) ?? fail('separator not found on C');
        n.spliceText(n.getTextContentSize(), 0, '!');
        L.$setSelection(null);
      });
      intent.peer('!', label);
    };
    if (mode === 'local') {
      av.update($burst);
    } else {
      reactions.set(av.editor, $burst);
      trigger(0, 'read-trigger');
    }
    const secondary = rec.ops.filter(op => op.root === 1);
    if (secondary.length) {
      const sctx = {
        ...ctx,
        added: 0,
        addedFar: 0,
        addedNear: 0,
        applied: ctx.applied,
        boxTextKey: null,
        called: 0,
        composedKey: null,
        fixtureErrors: ctx.fixtureErrors,
        nearKeys: new Set(),
        nearLine: null,
        ownerKey: null,
      };
      let scalled = 0;
      const $sburst = () => {
        scalled++;
        for (const op of secondary) {
          $operate(op, sctx);
        }
        ctx.typedCount = sctx.typedCount;
      };
      if (mode === 'local') {
        a.views[1].update($sburst);
      } else {
        a.views[1].update(() => {
          const t = $texts()[0];
          t.select(1, 1);
        });
        await flush();
        reactions.set(a.views[1].editor, $sburst);
        trigger(1, 'second-read-trigger');
      }
      await flush();
      if (scalled !== 1) {
        fail('second-root operation not run');
      }
    }
    await flush();
    unlisten();
    postEdit = shapeSig(av.json());
    earlyRelease = av.read($chars).includes('R');
    postKeyed = av.read($keyedSig);
    phases.push({
      peerChars: net.peers
        .slice(1)
        .map((p: any) => p.views.map((v: any) => v.read($chars)).join('')),
      phase: 'edit',
      storageR: net.peers.map((p: any) => liveR(p.doc)),
      ...(detail ? {next: nextJSON, peers: net.peers.map(snap)} : {}),
    });
    phaseCheck();
    const step = async (name: string, fn: () => void) => {
      phase = name;
      if (ctx.tonePost) {
        ctx.toneByChar = ctx.tonePost;
      }
      fn();
      await flush();
      phaseCheck();
      phases.push({
        peerChars: net.peers
          .slice(1)
          .map((p: any) => p.views.map((v: any) => v.read($chars)).join('')),
        phase: name,
        storageR: net.peers.map((p: any) => liveR(p.doc)),
        ...(detail ? {peers: net.peers.map(snap)} : {}),
      });
    };
    if (ctx.n5) {
      addBag(intent.exact, {'\u2603': -1});
      if (mode === 'read-edit') {
        addBag(intent.exact, {'!': -1});
      }
      await step('peer-undo', () => {
        c.views[0].binding.undo();
        if (mode === 'read-edit') {
          c.views[0].binding.undo();
        }
      });
    }
    await step('undo', () => av.binding.undo());
    await step('redo', () => av.binding.redo());
    await step('composition-end', () =>
      av.update(() => L.$setCompositionKey(null)),
    );
    if (rec.undoAfterEnd) {
      await step('undo-after-end', () => av.binding.undo());
      await step('redo-after-end', () => av.binding.redo());
    }
    fault.armed = false;
    // Oracle self-test: plant a known defect after the session.
    const st = options.selftest;
    if (st) {
      const bv = b.views[0];
      const $plain = () =>
        $texts().find(
          n =>
            n.getTextContent().length > 2 && !/[a-cR]/.test(n.getTextContent()),
        )!;
      if (st === 'dup') {
        bv.update(() => {
          const t = $plain();
          t.spliceText(0, 0, t.getTextContent()[1]);
        });
      }
      if (st === 'loss') {
        bv.update(() => {
          $plain().spliceText(1, 1, '');
        });
      }
      if (st === 'typed') {
        bv.update(() => {
          const t = $texts().find(n => [...n.getTextContent()].some(isTyped));
          if (t) {
            const i = [...t.getTextContent()].findIndex(isTyped);
            t.spliceText(i, 1, '');
          }
        });
      }
      if (st === 'r-dup') {
        bv.update(() => {
          const t = $texts().find(n => n.getTextContent().includes('R'))!;
          t.spliceText(0, 0, 'R');
        });
      }
      if (st === 'r-loss') {
        bv.update(() => {
          const t = $texts().find(n => n.getTextContent().includes('R'))!;
          t.spliceText(t.getTextContent().indexOf('R'), 1, '');
        });
      }
      if (st === 'diverge') {
        av.editor.update(
          () => {
            const t = $plain();
            t.setTextContent(t.getTextContent().slice(1));
          },
          {discrete: true, tag: L.COLLABORATION_TAG},
        );
      }
      await flush();
    }
    fresh = net.client(99, Y.encodeStateAsUpdate(a.doc));
    await flush();
    if (invariant) {
      for (const h of invariantHits(fresh.doc, expectFlat, true, flatOnly)) {
        if (invHits.length < 16) {
          invHits.push(
            `fresh: ${h}${h.startsWith('flat') ? ' [vs request]' : ''}`,
          );
        }
      }
      const ed = editorTones(fresh);
      for (const h of invariantHits(
        fresh.doc,
        ch => (ed[ch] !== undefined ? {'s:tone': ed[ch]} : null),
        true,
        flatOnly,
      )) {
        if (h.startsWith('flat') && invHits.length < 16) {
          invHits.push(`fresh: ${h} [vs own editor]`);
        }
      }
    }
  } catch (e: any) {
    if (e?.fixture || phase === 'setup') {
      setupError = String(e?.message ?? e);
    } else {
      error = String(e);
    }
  } finally {
    if (fault !== null) {
      fault.uninstall();
    }
    console.warn = oldConsole;
  }
  const faultTriggered = fault?.triggered ?? null;

  // ------------------------------------------------------------------ oracle
  const all = [...net.peers, ...(fresh ? [fresh] : [])];
  const names = ['A', 'B', 'C', 'fresh'].slice(0, all.length);
  const finals = all.map(snap);
  const warnings = net.peers.flatMap((p: any, i: number) =>
    p.views.flatMap((v: any, j: number) =>
      v.warnings.map((w: any) => ({...w, peer: names[i], view: j})),
    ),
  );
  const errors: string[] = net.peers.flatMap((p: any) =>
    p.views.flatMap((v: any) => v.errors),
  );
  const refusals = warnings.filter(
    (w: any) => w.code === '@lexical/y/unsupported-edit',
  );
  const {lo, hi} = intent.bounds(refusals.length > 0);
  let rMoved = false;
  const classes = new Set<string>();
  const evidence: string[] = [];
  const add = (cls: string, why: string) => {
    classes.add(cls);
    if (evidence.length < 24) {
      evidence.push(`${cls}: ${why}`);
    }
  };
  const injected = (s: string) => s.includes(INJECTED_FAULT);
  const readable = (s: string) =>
    [...s]
      .map(
        ch =>
          net.legend[ch] ??
          (isTyped(ch) ? `<${ch.codePointAt(0)!.toString(16)}>` : ch),
      )
      .join('');
  if (setupError) {
    add('fixture-error', 'setup: ' + setupError);
  }
  if (ctx.fixtureErrors.length) {
    add('fixture-error', 'operation threw: ' + ctx.fixtureErrors.join('; '));
  }
  if (!setupError && !error && ctx.called !== 1) {
    add('fixture-error', 'burst ran ' + ctx.called + ' times');
  }
  if (errors.some(injected)) {
    add('fixture-error', 'injected fault escaped the recovery path');
  }
  if (!classes.has('fixture-error')) {
    if (error) {
      add('editor-error', 'session threw: ' + error.slice(0, 300));
    }
    for (const e of errors.filter(x => !injected(x))) {
      add('editor-error', e.slice(0, 300));
    }
    if (all.length < 4) {
      add('editor-error', 'fresh reader not created');
    }
    // Storage: the held R exactly once, the same item, on every peer and
    // the fresh reader. Rule Z: an admitted mixed update that destroys R's
    // container is the accepted residual, counted apart from storage-loss.
    const zEligible = ctx.added > 0 && ctx.containerChanges.length > 0;
    all.forEach((p: any, i: number) => {
      const n = liveR(p.doc);
      const held = heldIds.every(id => idLive(p.doc, id));
      if (n === 0 || !held) {
        add(
          zEligible ? 'residual-z' : 'storage-loss',
          `${names[i]} storage R=${n} heldItemLive=${held}` +
            (zEligible
              ? ` (rule Z: burst added ${
                  ctx.added
                } characters; container changed: ${ctx.containerChanges
                  .slice(0, 3)
                  .join('; ')})`
              : ''),
        );
      } else if (n > 1) {
        add('duplication', `${names[i]} storage R=${n}`);
      }
    });
    for (const ph of phases) {
      if (ph.storageR?.some((n: number) => n !== 1) && evidence.length < 24) {
        evidence.push(`note: storage R ${ph.storageR} after ${ph.phase}`);
      }
    }
    // Characters against the requested edits. Storage truth is the fresh
    // reader (else B); a peer that deviates where storage does not is
    // divergence.
    const truth = finals.length === 4 ? 3 : Math.min(1, finals.length - 1);
    const devs = finals.map((s: any) => {
      const got = bag(s.chars.join(''));
      const r = got.R ?? 0;
      delete got.R;
      const out: {ch: string; n: number; cls: string; why: string}[] = [];
      for (const ch of new Set([
        ...Object.keys(got),
        ...Object.keys(lo),
        ...Object.keys(hi),
      ])) {
        const n = got[ch] ?? 0;
        const l = lo[ch] ?? 0;
        const h = hi[ch] ?? 0;
        if (n < l) {
          out.push({
            ch,
            cls: isTyped(ch) ? 'typed-loss' : 'storage-loss',
            n,
            why: `'${readable(ch)}' x${n}, expected >=${l}`,
          });
        } else if (n > h) {
          out.push({
            ch,
            cls: 'duplication',
            n,
            why: `'${readable(ch)}' x${n}, expected <=${h}`,
          });
        }
      }
      return {out, r};
    });
    finals.forEach((_: any, i: number) => {
      const d = devs[i];
      if (
        d.r !== 1 &&
        !classes.has('storage-loss') &&
        !classes.has('residual-z') &&
        !classes.has('duplication')
      ) {
        add(
          d.r > 1 ? 'duplication' : 'divergence',
          `${names[i]} editor shows R x${d.r} while storage holds it once`,
        );
      }
      for (const x of d.out) {
        if (
          i === truth ||
          devs[truth].out.some(y => y.ch === x.ch && y.n === x.n)
        ) {
          add(x.cls, `${names[i]} ${x.why}`);
        } else {
          add('divergence', `${names[i]} shows ${x.why} unlike storage`);
        }
      }
    });
    // Convergence: every peer and the fresh reader equal (A after
    // composition end).
    const ref = JSON.stringify(finals[0].json);
    finals.forEach((s: any, i: number) => {
      if (i && JSON.stringify(s.json) !== ref) {
        add('divergence', `${names[i]} differs from A`);
      }
    });
    if (
      all.length === 4 &&
      JSON.stringify(finals[1].json) !== JSON.stringify(finals[3].json)
    ) {
      add('divergence', 'B differs from the fresh reader');
    }
    finals.forEach((s: any, i: number) => {
      if (s.status.some((x: string) => x !== 'active')) {
        add('divergence', `${names[i]} binding status ${s.status}`);
      }
    });
    // The warning contract.
    for (const w of warnings) {
      if (w.code === '@lexical/y/unsupported-edit') {
        if (w.data?.reason !== 'held-composition') {
          add(
            'warning-contract',
            'unsupported-edit reason ' + JSON.stringify(w.data),
          );
        }
      } else if (!(w.code === '@lexical/y/recovered-write' && faultTriggered)) {
        add('warning-contract', `unexpected ${w.code} on ${w.peer}`);
      }
    }
    const safe = rec.ops.every(op => SAFE.has(op.type));
    if (refusals.length && safe) {
      add('warning-contract', 'refusal of a text-only burst');
    }
    if (refusals.length && nextKeyed && postKeyed && nextKeyed === postKeyed) {
      add(
        'warning-contract',
        'refusal warning but A shows the requested state',
      );
    }
    if (
      !refusals.length &&
      nextJSON &&
      postEdit &&
      nextJSON !== postEdit &&
      !faultTriggered
    ) {
      add(
        'warning-contract',
        'A changed after the edit without a refusal warning',
      );
    }
    if (rec.bChange) {
      // The keptformat family: every peer and the fresh reader, after
      // composition end.
      const oldFmt = rec.bChange === 'R-only' ? 1 : 0;
      const isOld = (ch: string) => ch === 'R' || /^[abc]$/.test(ch);
      all.forEach((p: any, i: number) => {
        const per: [string, number][] = p.views[0].read(() =>
          $texts().flatMap(n =>
            [...n.getTextContent()].map(
              ch => [ch, n.getFormat()] as [string, number],
            ),
          ),
        );
        const lost = per.filter(
          ([ch, f]) =>
            ch in ctx.expectFormat && (f & 3) !== ctx.expectFormat[ch],
        );
        const back = ctx.copied
          ? []
          : per.filter(([ch, f]) => isOld(ch) && (f & 1) !== oldFmt);
        if (lost.length) {
          add(
            'format-new-lost',
            `${names[i]} new node chars ${lost
              .map(([ch, f]) => readable(ch) + '=' + f)
              .join(',')} (expected ${lost
              .map(([ch]) => ctx.expectFormat[ch])
              .join(',')})`,
          );
        }
        if (back.length) {
          add(
            'format-old-back',
            `${names[i]} old chars ${back
              .map(([ch, f]) => ch + '=' + f)
              .join('')} (expected bold bit ${oldFmt})`,
          );
        }
      });
    } else if (
      finals.some((s: any) =>
        s.rFormats.some(([f, st]: any[]) => f !== 0 || st !== ''),
      )
    ) {
      add('held-format', 'held R not plain');
    }
    // Informational: R kept but relocated relative to unchanged unique
    // neighbours.
    if (heldText && finals.length > 1) {
      const strip = (t: string) =>
        [...t].filter(ch => !isTyped(ch) && ch !== '!').join('');
      const h = strip(heldText);
      const f = strip(finals[1].chars[0]);
      const i = h.indexOf('R');
      const j = f.indexOf('R');
      const once = (t: string, ch: string) => t.split(ch).length === 2;
      if (i >= 0 && j >= 0) {
        const l = h[i - 1];
        const r = h[i + 1];
        if (
          (l && once(h, l) && once(f, l) && f[j - 1] !== l) ||
          (r && once(h, r) && once(f, r) && f[j + 1] !== r)
        ) {
          rMoved = true;
        }
      }
    }
    for (const h of invHits.slice(0, 6)) {
      add(h.includes(': flat ') ? 'invariant-flat' : 'invariant-paired', h);
    }
    if (detail) {
      evidence.push('final A: ' + readable(finals[0].chars.join(' | ')));
    }
  }
  const sorted = CLASS_ORDER.filter(c => classes.has(c)) as string[];
  const result: any = {
    added: ctx.added,
    addedFar: ctx.addedFar,
    addedNear: ctx.addedNear,
    applied: ctx.applied,
    classes: sorted,
    containerChanges: ctx.containerChanges,
    diagnostics,
    earlyRelease,
    error,
    errors: errors.map((e: string) => e.slice(0, 300)),
    evidence,
    faultTriggered,
    noHold,
    ok: sorted.length === 0,
    phases: phases.map(p =>
      detail ? p : {phase: p.phase, storageR: p.storageR},
    ),
    primary: sorted[0] ?? null,
    rMoved,
    refusals: refusals.length,
    setupError,
    trace: (fault?.trace ?? []).slice(0, 12),
    warningKinds: evidence
      .filter(e => e.startsWith('warning-contract: '))
      .map(e =>
        e
          .slice(18)
          .replace(/\b(A|B|C|fresh)\b/g, 'P')
          .replace(
            /^unsupported-edit reason .*/,
            'unsupported-edit with another reason',
          ),
      ),
    warnings: warnings.map((w: any) => ({
      code: w.code,
      peer: w.peer,
      reason: w.data?.reason,
      view: w.view,
    })),
    writerRuns: fault?.runs ?? 0,
    zUnrelated: classes.has('residual-z') && ctx.addedNear === 0,
  };
  if (detail) {
    Object.assign(result, {
      events: intent.events,
      final: finals,
      hi,
      legend: net.legend,
      lo,
      next: nextJSON,
      phaseChars: phases.map(p => ({
        peers: p.peers?.map((s: any) => s.chars.map(readable)),
        phase: p.phase,
      })),
      postEdit,
      readable: finals.map((s: any) => s.chars.map(readable)),
      typed: [...intent.typed],
    });
  }
  if (dom) {
    a?.views[0].editor.setRootElement(null);
    dom.remove();
  }
  try {
    fresh?.stop();
  } catch {
    // Already stopped.
  }
  for (const p of net.peers) {
    try {
      p.stop();
    } catch {
      // Already stopped.
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Reduction: shrink the burst (drop operations), then simplify the fault,
// the post-end undo, depth, extras and slot depth, the target and the
// shape, keeping the same primary class in the same configuration. At most
// 60 attempts.

export async function minimize(
  rec: Recipe,
  cfg: Config,
  original: any,
  options: SessionOptions = DEFAULT_OPTIONS,
) {
  let best: Recipe = {...rec, ops: rec.ops.slice()};
  let result = original;
  let calls = 0;
  const wanted = original.primary;
  const attempt = async (next: Recipe) => {
    if (calls >= 60) {
      return false;
    }
    calls++;
    const r = await runSession(next, cfg, false, options);
    if (r.primary === wanted) {
      best = next;
      result = r;
      return true;
    }
    return false;
  };
  let changed = true;
  while (changed && best.ops.length > 1) {
    changed = false;
    for (let i = 0; i < best.ops.length; i++) {
      if (await attempt({...best, ops: best.ops.filter((_, j) => j !== i)})) {
        changed = true;
        break;
      }
    }
  }
  if (best.fault.point !== 'none') {
    await attempt({...best, fault: {point: 'none', run: 0}});
  }
  if (best.undoAfterEnd) {
    await attempt({...best, undoAfterEnd: false});
  }
  for (const [key, v] of [
    ['depth', 0],
    ['extras', 0],
    ['slotDepth', 1],
  ] as const) {
    if (best[key] !== v) {
      await attempt({...best, [key]: v});
    }
  }
  if (best.target !== 'inline') {
    await attempt({...best, target: 'inline'});
  }
  if (
    best.shape !== 'sequence' &&
    !['slot-rename', 'slot-replace', 'slot-remove'].some(t =>
      best.ops.some(o => o.type === t),
    )
  ) {
    await attempt({...best, shape: 'sequence', slotDepth: 1});
  }
  return {
    calls,
    classes: result.classes,
    criterion: wanted,
    evidence: result.evidence.slice(0, 6),
    recipe: best,
  };
}
