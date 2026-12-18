/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Fuzz: an undo history handed from one binding to the next (D141) changes
// nothing. Each seed runs one random two-client session twice, with Yjs's
// default garbage collection on: once with each client's binding kept for
// the whole session, and once where, at random points, a client detaches
// its history (`detachUndo()`) and disposes of its editor, and binds a new
// editor that adopts it (`undo.adopt`) only before its own next op: the
// other client's ops (which delete format items the history's steps read,
// and collect them unless they are kept) run while no editor of its is
// mounted. Both runs must store the same bytes after every op, and show the
// same content in every mounted editor. Env: UH_SEEDS (default 40),
// UH_START, UH_OPS (default 30), UH_HANDOFF (default 0.2: the chance a
// client hands off after an op).

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $addMarkID,
  $getNodeMarkIDs,
  $removeMarkID,
  MarkStateExtension,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $setSelection,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding, type YDoc, type YUndoHandle} from '../..';
import {seedYState} from '../../headless';

const SEEDS = Number(process.env.UH_SEEDS ?? 40);
const START = Number(process.env.UH_START ?? 1);
const OPS = Number(process.env.UH_OPS ?? 30);
const HANDOFF = Number(process.env.UH_HANDOFF ?? 0.2);
const BLOCKS = 4;
const CONFIG = {
  extensions: [RichTextExtension, MarkStateExtension],
  onWarn: null,
  schemaVersion: 1,
};
const WORDS = ['alpha', 'beta', 'gamma', 'delta'];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

type Op = {e: number} & (
  | {k: 'add'; t: number; a: number; b: number; id: string}
  | {k: 'remove'; id: string}
  | {k: 'format'; t: number; a: number; b: number; f: 'bold' | 'italic'}
  | {k: 'type'; t: number; a: number; s: string}
  | {k: 'del'; t: number; a: number; b: number}
  | {k: 'undo'}
  | {k: 'redo'}
);

function $texts(): TextNode[] {
  const out: TextNode[] = [];
  const walk = (n: LexicalNode) => {
    if ($isTextNode(n) && n.getType() === 'text') {
      out.push(n);
    }
    if ($isElementNode(n)) {
      n.getChildren().forEach(walk);
    }
  };
  walk($getRoot());
  return out;
}

function $select(t: TextNode, a: number, b: number) {
  const s = $createRangeSelection();
  const n = t.getTextContentSize();
  s.anchor.set(t.getKey(), Math.min(a, n), 'text');
  s.focus.set(t.getKey(), Math.min(b, n), 'text');
  $setSelection(s);
  return s;
}

function $apply(op: Op) {
  if (op.k === 'undo' || op.k === 'redo') {
    return;
  }
  if (op.k === 'remove') {
    $removeMarkID(op.id);
    return;
  }
  const ts = $texts();
  const t = ts[op.t % Math.max(1, ts.length)];
  if (t === undefined) {
    return;
  }
  const size = t.getTextContentSize();
  if (op.k === 'add') {
    if (Math.min(op.b, size) > Math.min(op.a, size)) {
      $addMarkID(op.id, $select(t, op.a, op.b));
    }
  } else if (op.k === 'format') {
    $select(t, op.a, op.b).formatText(op.f);
  } else if (op.k === 'type') {
    const s = $select(t, op.a, op.a);
    s.format = 0;
    s.insertText(op.s);
  } else if (Math.min(op.b, size) > Math.min(op.a, size)) {
    $select(t, op.a, op.b).removeText();
  }
  $setSelection(null);
}

function gen(seed: number): Op[] {
  const r = rng(seed * 2654435761);
  const ops: Op[] = [];
  const live: string[] = [];
  let n = 0;
  const pos = () => Math.floor(r() * 30);
  for (let i = 0; i < OPS; i++) {
    const e = Math.floor(r() * 2);
    const v = r();
    const t = Math.floor(r() * BLOCKS * 3);
    if (v < 0.2) {
      const a = pos();
      const id = `c${++n}`;
      live.push(id);
      ops.push({a, b: a + 1 + Math.floor(r() * 12), e, id, k: 'add', t});
    } else if (v < 0.3 && live.length > 0) {
      const [id] = live.splice(Math.floor(r() * live.length), 1);
      ops.push({e, id, k: 'remove'});
    } else if (v < 0.45) {
      const a = pos();
      const f = r() < 0.5 ? 'bold' : 'italic';
      ops.push({a, b: a + 1 + Math.floor(r() * 8), e, f, k: 'format', t});
    } else if (v < 0.58) {
      const s = ['x', ' new ', 'yy'][Math.floor(r() * 3)];
      ops.push({a: pos(), e, k: 'type', s, t});
    } else if (v < 0.7) {
      const a = pos();
      ops.push({a, b: a + 1 + Math.floor(r() * 6), e, k: 'del', t});
    } else if (v < 0.92) {
      ops.push({e, k: 'undo'});
    } else {
      ops.push({e, k: 'redo'});
    }
  }
  return ops;
}

type Client = {
  doc: YDoc;
  editor: ReturnType<typeof buildEditorFromExtensions>;
  binding: YBinding;
};

function bindEditor(doc: YDoc, adopt: YUndoHandle | null, name: string) {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [RichTextExtension, MarkStateExtension],
      name,
      onError: error => {
        throw error;
      },
    }),
  );
  const binding = new YBinding(editor, doc, {
    // Undo steps end where the script says (stopCapturing after each op).
    captureTimeout: 2 ** 30,
    onStatus: null,
    schemaVersion: 1,
    ...(adopt === null ? {} : {undo: {adopt}}),
  });
  binding.start();
  binding.initialize();
  return {binding, editor};
}

function show(editor: LexicalEditor): string[] {
  return editor.read(() =>
    $getRoot()
      .getChildren()
      .map(b =>
        $isElementNode(b)
          ? b
              .getChildren()
              .map(c =>
                $isTextNode(c)
                  ? `${c.getTextContent()}/${c.getFormat()}/${$getNodeMarkIDs(MarkStateExtension, c).join(',')}`
                  : c.getType(),
              )
              .join('|')
          : b.getType(),
      ),
  );
}

/**
 * Runs the session; `handoffs` says after which ops which client hands off.
 * A client that hands off stays unmounted (`mounted` false) until its own
 * next op, or the end of the session.
 */
function run(
  seeded: Uint8Array,
  ops: Op[],
  handoffs: Set<string>,
  after: (i: number, clients: Client[], mounted: boolean[]) => void,
): void {
  // The handle of each client whose editor is unmounted.
  const parked = new Map<number, YUndoHandle | null>();
  const mount = (e: number, i: number) => {
    const handle = parked.get(e);
    if (handle === undefined) {
      return;
    }
    const bound = bindEditor(
      clients[e].doc,
      handle,
      `undo-handoff-fuzz/${e}/${i}`,
    );
    parked.delete(e);
    clients[e] = {doc: clients[e].doc, ...bound};
  };
  const clients: Client[] = [0, 1].map(e => {
    const doc = createYDoc(seeded);
    doc.clientID = e + 1;
    return {doc, ...bindEditor(doc, null, `undo-handoff-fuzz/${e}`)};
  });
  const sync = () => {
    const [a, b] = clients;
    Y.applyUpdate(
      b.doc,
      Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)),
    );
    Y.applyUpdate(
      a.doc,
      Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)),
    );
  };
  try {
    ops.forEach((op, i) => {
      mount(op.e, i);
      const client = clients[op.e];
      if (op.k === 'undo') {
        client.binding.undo();
      } else if (op.k === 'redo') {
        client.binding.redo();
      } else {
        client.editor.update(() => $apply(op), {discrete: true});
      }
      client.binding.undoManager?.stopCapturing();
      sync();
      for (const e of [0, 1]) {
        if (handoffs.has(`${i}:${e}`) && !parked.has(e)) {
          const old = clients[e];
          parked.set(e, old.binding.detachUndo());
          old.binding.dispose();
          old.editor.dispose();
        }
      }
      if (i === ops.length - 1) {
        // The end: every client mounted again, to compare what each shows.
        mount(0, i + 1);
        mount(1, i + 1);
      }
      after(
        i,
        clients,
        clients.map((_, e) => !parked.has(e)),
      );
    });
  } finally {
    for (const [e, client] of clients.entries()) {
      if (!parked.has(e)) {
        client.binding.dispose();
        client.editor.dispose();
      }
    }
    for (const handle of parked.values()) {
      if (handle !== null) {
        handle.dispose();
      }
    }
  }
}

for (let seed = START; seed < START + SEEDS; seed++) {
  test(`a handed-off undo history stores and shows what a kept one does (seed ${seed})`, () => {
    const seeded = seedYState(CONFIG, () => {
      const root = $getRoot().clear();
      for (let i = 0; i < BLOCKS; i++) {
        root.append(
          $createParagraphNode().append(
            $createTextNode(`${WORDS[i]} one two three four five ${i}`),
          ),
        );
      }
    });
    const ops = gen(seed);
    const r = rng(seed * 40503 + 7);
    const handoffs = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
      for (const e of [0, 1]) {
        if (r() < HANDOFF) {
          handoffs.add(`${i}:${e}`);
        }
      }
    }
    const control: {state: Uint8Array[][]; shown: string[][][]} = {
      shown: [],
      state: [],
    };
    run(seeded, ops, new Set(), (_i, clients) => {
      control.state.push(clients.map(c => Y.encodeStateAsUpdate(c.doc)));
      control.shown.push(clients.map(c => show(c.editor)));
    });
    run(seeded, ops, handoffs, (i, clients, mounted) => {
      const at = `after op ${i}: ${JSON.stringify(ops.slice(0, i + 1))}; handoffs ${JSON.stringify([...handoffs])}`;
      expect(
        clients.map((c, e) => (mounted[e] ? show(c.editor) : null)),
        at,
      ).toEqual(
        control.shown[i].map((shown, e) => (mounted[e] ? shown : null)),
      );
      // Each client's document: garbage collection is per document, and a
      // parked history keeps only in its own.
      expect(
        clients.map(c =>
          Buffer.from(Y.encodeStateAsUpdate(c.doc)).toString('base64'),
        ),
        at,
      ).toEqual(
        control.state[i].map(state => Buffer.from(state).toString('base64')),
      );
    });
  });
}
