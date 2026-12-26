/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// The session of the gate's standalone repros (GeneratedHistoryRepros in
// src/__tests__/unit/regressions/), without the generator: three peers A, B,
// C on one network; A composes; B's R is received and held; A's burst runs
// as a local update or inside TextNode#selectionTransform during A's read of
// C's unrelated edit; then undo and redo under the hold, composition end and
// a fresh reader.

import type {FaultPoint} from './recipe';

import {createYDoc, YBinding} from '@lexical/y';
import * as Y from '@y/y';
import * as L from 'lexical';

import {NODES} from '../utils/harness';
import {OneShotFault} from './faults';
import {$text, GATE_NODES, GateInline, reactions} from './nodes';

const nodes = [...NODES, ...GATE_NODES];

export const $_P = (...c: (string | L.LexicalNode)[]) =>
  L.$createParagraphNode().append(
    ...c.map(x => (typeof x === 'string' ? $text(x) : x)),
  );
/** @deprecated renamed to {@link $_P} by @lexical/eslint-plugin rules-of-lexical */
export const P = $_P;
export const $walk = (n: L.LexicalNode = L.$getRoot()): L.LexicalNode[] => [
  n,
  ...(L.$isElementNode(n) ? n.getChildren().flatMap(c => $walk(c)) : []),
  ...L.$getSlotNames(n).flatMap(name => {
    const v = L.$getSlot(n, name);
    return v ? $walk(v) : [];
  }),
];
/** @deprecated renamed to {@link $walk} by @lexical/eslint-plugin rules-of-lexical */
export const walk = $walk;
export const $texts = () => $walk().filter(L.$isTextNode);
/** @deprecated renamed to {@link $texts} by @lexical/eslint-plugin rules-of-lexical */
export const texts = $texts;
const $chars = () =>
  $texts()
    .map(n => n.getTextContent())
    .join('|');
/** The composed text: the text inside the main line's inline container. */
export const $boxText = () =>
  $texts().find(n => n.getParent() instanceof GateInline)!;
/** @deprecated renamed to {@link $boxText} by @lexical/eslint-plugin rules-of-lexical */
export const boxText = $boxText;
export const $box = () => $boxText().getParentOrThrow() as GateInline;
/** @deprecated renamed to {@link $box} by @lexical/eslint-plugin rules-of-lexical */
export const box = $box;
export const lineOf = (n: L.LexicalNode) => {
  let p = n.getParent();
  while (p && p.isInline()) {
    p = p.getParent();
  }
  return p as L.ElementNode;
};

const tick = () => new Promise<void>(r => setTimeout(r, 0));
const flush = async () => {
  await tick();
  await tick();
};
const items = (doc: Y.Doc) =>
  [...(doc.store.clients.values() as Iterable<unknown[]>)].flatMap(s =>
    s.filter(
      (it): it is Y.Item =>
        it instanceof Y.Item &&
        !it.deleted &&
        it.content instanceof Y.ContentString,
    ),
  );
const liveR = (doc: Y.Doc) =>
  items(doc).reduce(
    (n, it) => n + (it.content as Y.ContentString).str.split('R').length - 1,
    0,
  );
const rIds = (doc: Y.Doc) =>
  items(doc).flatMap(it =>
    [...(it.content as Y.ContentString).str].flatMap((ch, i) =>
      ch === 'R' ? [{client: it.id.client, clock: it.id.clock + i}] : [],
    ),
  );
const projection = (j: any): any => {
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

export type ReproCase = {
  name: string;
  build: () => void;
  rAt: number;
  burst: () => void;
  typed?: string[];
  fault?: FaultPoint;
};

export async function reproSession(
  c: ReproCase,
  mode: 'local' | 'read-edit',
  gc: boolean,
  ids: number[],
) {
  const peers: ReturnType<typeof client>[] = [];
  const queue: [ReturnType<typeof client>, Uint8Array][] = [];
  const origin = {};
  let pumping = false;
  function client(id: number, seed?: Uint8Array) {
    const doc = createYDoc(seed ?? null, {gc});
    doc.clientID = id;
    const app = doc.get('app');
    if (!seed) {
      app.setAttr('one', new Y.Node('editor-root'));
    }
    const errors: string[] = [];
    const warnings: {code: string; reason: unknown}[] = [];
    const editor = L.createEditor({
      nodes,
      onError: e => {
        errors.push(String(e));
        throw e;
      },
      onWarn: (w: any) =>
        warnings.push({code: w.code, reason: (w.data as any)?.reason}),
    });
    if (!seed) {
      editor.update(c.build, {discrete: true});
    }
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      root: app.getAttr('one') as Y.Node,
      schemaVersion: 1,
      selfCheck: true,
    });
    binding.start();
    if (!seed) {
      binding.initialize();
    }
    return {
      binding,
      doc,
      editor,
      errors,
      json: () => projection(editor.getEditorState().toJSON()),
      read: <X>(f: () => X) => editor.getEditorState().read(f),
      update: (f: () => void) => {
        binding.undoManager!.stopCapturing();
        editor.update(f, {discrete: true});
      },
      warnings,
    };
  }
  const a = client(ids[0]);
  peers.push(a);
  await flush();
  const seed = Y.encodeStateAsUpdate(a.doc);
  peers.push(client(ids[1], seed), client(ids[2], seed));
  await flush();
  for (const p of peers) {
    p.doc.on('update', (u: Uint8Array, o: unknown) => {
      if (o === origin) {
        return;
      }
      for (const q of peers) {
        if (q !== p) {
          queue.push([q, u]);
        }
      }
      if (pumping) {
        return;
      }
      pumping = true;
      try {
        while (queue.length) {
          const [q, x] = queue.shift()!;
          Y.applyUpdate(q.doc, x, origin);
        }
      } finally {
        pumping = false;
      }
    });
  }
  for (const p of peers) {
    p.binding.undoManager!.clear();
  }
  const [, b, cc] = peers;
  const dom = document.createElement('div');
  dom.contentEditable = 'true';
  document.body.append(dom);
  a.editor.setRootElement(dom);
  dom.focus();
  a.update(() => {
    const n = $boxText();
    n.select(1, 1);
    L.$setCompositionKey(n.getKey());
  });
  await flush();
  b.update(() => {
    $boxText().spliceText(c.rAt, 0, 'R');
    L.$setSelection(null);
  });
  await flush();
  const heldIds = rIds(a.doc);
  for (const p of peers) {
    p.warnings.length = 0;
  }
  // Error-path testing: one writer exception before mutation, then the
  // recovery write.
  const fault = new OneShotFault(a.doc, c.fault ?? 'none', null, () => 'edit');
  fault.install();
  fault.armed = true;
  const values = () => [a, b, cc].map(p => p.read($chars));
  try {
    // As the generator: a selection left on a removed node is cleared at
    // the end of the burst.
    const $burst = () => {
      c.burst();
      const s = L.$getSelection();
      if (
        L.$isRangeSelection(s) &&
        (!L.$getNodeByKey(s.anchor.key)?.isAttached() ||
          !L.$getNodeByKey(s.focus.key)?.isAttached())
      ) {
        L.$setSelection(null);
      }
    };
    if (mode === 'local') {
      a.update($burst);
    } else {
      reactions.set(a.editor, $burst);
      cc.update(() => {
        const n = $texts().find(t =>
          t.getTextContent().startsWith('separator'),
        )!;
        n.spliceText(n.getTextContentSize(), 0, '!');
        L.$setSelection(null);
      });
    }
    await flush();
    a.binding.undo();
    await flush();
    a.binding.redo();
    await flush();
    a.update(() => L.$setCompositionKey(null));
    await flush();
  } finally {
    fault.uninstall();
  }
  const fresh = client(99, Y.encodeStateAsUpdate(a.doc));
  await flush();
  const all = [...peers, fresh];
  const json = all.map(p => JSON.stringify(p.json()));
  const finalValues = [...values(), fresh.read($chars)];
  const result = {
    equal: json.every(j => j === json[0]),
    errors: peers.flatMap(p => p.errors),
    faultFired: fault.triggered !== null,
    heldLive: all.map(p =>
      heldIds.every(id => {
        try {
          const it = p.doc.store.getItem(Y.createID(id.client, id.clock));
          return it instanceof Y.Item && !it.deleted;
        } catch {
          return false;
        }
      }),
    ),
    storageR: all.map(p => liveR(p.doc)),
    typedKept: (c.typed ?? []).every(t =>
      finalValues.every(v => v.includes(t)),
    ),
    values: finalValues,
    warnings: peers.flatMap(p => p.warnings),
  };
  a.editor.setRootElement(null);
  dom.remove();
  for (const p of all) {
    reactions.delete(p.editor);
    p.binding.dispose();
  }
  return result;
}
