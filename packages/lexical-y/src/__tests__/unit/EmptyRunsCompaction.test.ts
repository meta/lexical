/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Empty paired runs (D140): a run whose text is all deleted keeps its two
// format items, because text another writer puts between them (typed into
// the run, or the characters themselves, brought back by an undo) takes its
// value from those two items alone. The binding therefore never removes
// them (the first tests here); the server that stores the document does,
// with compactYEmptyRuns, under a guarantee it names: the room closed and
// reopened under a new incarnation, or every client held still until it
// has applied the deletions and cleared its history (the rest).
// @vitest-environment node

import {$toggleLink, LinkNode} from '@lexical/link';
import {$addMarkID, $getNodeMarkIDs} from '@lexical/mark';
import {$createTableNodeWithDimensions} from '@lexical/table';
import * as Y from '@y/y';
import {
  $getRoot,
  $getState,
  $isElementNode,
  $isTextNode,
  $setState,
  arraySetValue,
  createState,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type RangeSelection,
  type StateConfig,
  stringValue,
  type TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {
  createYDoc as createBindingYDoc,
  LAYOUT_VERSION,
  MIN_LAYOUT,
  SEED_LAYOUT,
} from '../..';
import {covered} from '../../internal/Ident';
import {
  checkYSession,
  compactYEmptyRuns,
  createYDoc,
  describeYRoom,
  getYGeneration,
  type YCompactEmptyRunsOptions,
} from '../../server';
import {CONFIG_DIMENSIONS} from '../catalog/configs';
import {mulberry32} from '../utils/fuzz';
import {
  $p,
  $selectIn,
  type Delivery,
  expectConverged,
  flush,
  NODES,
  Peer,
  type Setup,
  setup as setupPeers,
} from '../utils/harness';
import {withoutBlockIds} from '../utils/migrate2to3';
import {coreRead, pureRead} from '../utils/rawFormats';
import {prepareMarkState} from '../utils/sizeOps';

type Ids = StateConfig<string, readonly string[]>;
// Suggestions as an app stores them: set-valued NodeState on text, one
// member entry (one paired run) per suggestion id.
const insertionIds: Ids = createState('suggestedInsertionIds', {
  parse: arraySetValue(stringValue()),
});
const deletionIds: Ids = createState('suggestedDeletionIds', {
  parse: arraySetValue(stringValue()),
});
// A flat NodeState value: one paired run per value.
const color = createState('color', {parse: stringValue()});

function prepare(editor: LexicalEditor): void {
  prepareMarkState(editor);
  editor.update(
    () => {
      const node = $p('x').getFirstChildOrThrow() as TextNode;
      $getState(node, insertionIds);
      $getState(node, deletionIds);
      $getState(node, color);
    },
    {discrete: true},
  );
}

const TEST_NODES = [...NODES, LinkNode].filter(
  (klass, i, all) => all.indexOf(klass) === i,
);

function setup(
  init: () => void,
  options: Parameters<typeof setupPeers>[1] = {},
): Promise<Setup> {
  return setupPeers(init, {nodes: TEST_NODES, ...options, prepare});
}

const $texts = (selection: RangeSelection): TextNode[] =>
  selection.extract().filter($isTextNode);

function $addId(state: Ids, id: string, selection: RangeSelection): void {
  for (const node of $texts(selection)) {
    $setState(node, state, [...$getState(node, state), id]);
  }
}

function $removeId(state: Ids, id: string, selection: RangeSelection): void {
  for (const node of $texts(selection)) {
    $setState(
      node,
      state,
      $getState(node, state).filter(member => member !== id),
    );
  }
}

/** Type `text` at `offset` of the first line, as a caret there would. */
function $typeIn(offset: number, text: string): void {
  const selection = $selectIn([0], offset);
  // A caret placed in text takes its format (bold typed into bold).
  selection.format = (selection.anchor.getNode() as TextNode).getFormat();
  selection.insertText(text);
}

/** Every text node with what it carries, in document order. */
function $describe(node: LexicalNode): string {
  if ($isTextNode(node)) {
    const tags = [
      ...$getNodeMarkIDs(node).map(id => `c:${id}`),
      ...$getState(node, insertionIds).map(id => `+${id}`),
      ...$getState(node, deletionIds).map(id => `-${id}`),
      ...($getState(node, color) ? [`color:${$getState(node, color)}`] : []),
      ...(node.hasFormat('bold') ? ['bold'] : []),
    ];
    return (
      JSON.stringify(node.getTextContent()) +
      (tags.length > 0 ? `[${tags.join(',')}]` : '')
    );
  }
  if ($isElementNode(node)) {
    return `${node.getType()}(${node.getChildren().map($describe).join(' ')})`;
  }
  return node.getType();
}

const shown = (peer: Peer): string =>
  peer.read(() => $getRoot().getChildren().map($describe).join(' / '));

/** The live format items of covered names under the peer's root. */
function liveFormatItems(doc: Y.Doc): number {
  let n = 0;
  const visit = (node: Y.Node) => {
    for (let it = node._start; it !== null; it = it.right) {
      if (it.deleted) {
        continue;
      }
      if (it.content instanceof Y.ContentFormat) {
        if (covered(it.content.key)) {
          n++;
        }
      } else if (it.content instanceof Y.ContentType) {
        visit(it.content.type as Y.Node);
      }
    }
  };
  visit(doc.get('lexical-y') as Y.Node);
  return n;
}

/** The state as a server stores it: garbage collected. */
function stored(peer: Peer): Uint8Array {
  const doc = createYDoc(Y.encodeStateAsUpdate(peer.doc));
  try {
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}

function itemsOf(state: Uint8Array): number {
  const doc = createYDoc(state);
  try {
    return liveFormatItems(doc);
  } finally {
    doc.destroy();
  }
}

/** A client that opens the stored `state` (a reload). */
async function reload(
  state: Uint8Array,
  id = 77,
  withBlockIds?: boolean,
): Promise<Peer> {
  const peer = new Peer(
    id,
    {delivery: 'causal', peers: [], pumping: false, queue: []},
    TEST_NODES,
    prepare,
    withBlockIds,
  );
  Y.applyUpdate(peer.doc, state, 'load');
  peer.binding.initialize();
  await flush();
  expect(peer.binding.status).toBe('active');
  return peer;
}

/** The guarantee the tests' server gives: see `compact`. */
const QUIESCED: YCompactEmptyRunsOptions = {settled: 'edits-quiesced'};

/**
 * Compact `state` (default: what `from` stores) as a server does behind an
 * edit-quiesce barrier: every client is synced, clears its undo history,
 * applies the deletions as a collaborator's update, and only then edits
 * again. Applying them makes no client write anything.
 */
function compact(
  from: Peer,
  clients: Peer[],
  state: Uint8Array = stored(from),
) {
  for (const peer of clients) {
    peer.binding.undoManager?.clear();
  }
  const result = compactYEmptyRuns(state, QUIESCED);
  if (result.update !== null) {
    // Every transaction that changes a client's document while the update
    // goes round: the server's (or its relay by the test network), and
    // nothing a client writes itself.
    const origins: unknown[] = [];
    const note = (tr: Y.Transaction) => {
      if (!tr.insertSet.isEmpty() || !tr.deleteSet.isEmpty()) {
        origins.push(tr.origin === from.net ? 'server' : tr.origin);
      }
    };
    for (const peer of clients) {
      peer.doc.on('afterTransaction', note);
    }
    for (const peer of clients) {
      Y.applyUpdate(peer.doc, result.update, 'server');
    }
    for (const peer of clients) {
      peer.doc.off('afterTransaction', note);
    }
    expect(origins).toEqual(clients.map(() => 'server'));
  }
  return result;
}

const P = 'Revenue grew 4% in Q3.';
/** Random sessions per gc setting (more with LEXICAL_Y_EMPTY_RUNS_SEEDS). */
const SEEDS = Number(process.env.LEXICAL_Y_EMPTY_RUNS_SEEDS ?? 25);
const MATRIX: [number[], Delivery][] = [
  [[1, 2], 'causal'],
  [[2, 1], 'causal'],
  [[1, 2], 'sender'],
  [[2, 1], 'sender'],
];

/** One way of giving characters [8, 15) of the line a value. */
const KINDS: Record<string, {$apply: () => void; tag: string}> = {
  bold: {
    $apply: () => $selectIn([0], 8, 15).formatText('bold'),
    tag: '[bold]',
  },
  comment: {
    $apply: () => {
      $addMarkID('c1', $selectIn([0], 8, 15));
    },
    tag: '[c:c1]',
  },
  'flat NodeState': {
    $apply: () => {
      for (const node of $texts($selectIn([0], 8, 15))) {
        $setState(node, color, 'red');
      }
    },
    tag: '[color:red]',
  },
  'suggested deletion': {
    $apply: () => $addId(deletionIds, 's1', $selectIn([0], 8, 15)),
    tag: '[-s1]',
  },
  'suggested insertion': {
    $apply: () => $addId(insertionIds, 's1', $selectIn([0], 8, 15)),
    tag: '[+s1]',
  },
};

describe('the binding keeps an emptied run', () => {
  describe.each(MATRIX)('ids %j %s', (ids, delivery) => {
    test.each(Object.keys(KINDS))(
      '%s: text typed into the run while its text is deleted keeps the value',
      async kind => {
        const {$apply, tag} = KINDS[kind];
        const t = await setup(
          () => {
            $getRoot().append($p(P));
            $apply();
          },
          {delivery, ids},
        );
        t.offline();
        // A decides (the run's text goes); B, who has not seen it, types
        // inside the run.
        t.a.update(() => $selectIn([0], 8, 15).removeText());
        t.b.update(() => $typeIn(10, 'X'));
        await t.sync();
        const expected = `paragraph("Revenue " "X"${tag} " in Q3.")`;
        await expectConverged(t.peers);
        expect(shown(t.a)).toBe(expected);
        expect(shown(t.b)).toBe(expected);
        // The run is not empty: a compaction leaves it alone.
        const result = compact(t.a, t.peers);
        expect(result.runs).toBe(0);
        expect(result.update).toBe(null);
        expect(shown(await reload(result.state))).toBe(expected);
      },
    );

    test('undo of the emptying delete restores the value, redo empties again', async () => {
      const t = await setup(
        () => {
          $getRoot().append($p(P));
          $addId(insertionIds, 's1', $selectIn([0], 8, 15));
          $addMarkID('c1', $selectIn([0], 10, 19));
        },
        {delivery, ids},
      );
      const before = shown(t.a);
      expect(before).toBe(
        'paragraph("Revenue " "gr"[+s1] "ew 4%"[c:c1,+s1] " in "[c:c1] "Q3.")',
      );
      t.a.update(() => $selectIn([0], 8, 15).removeText());
      await t.sync();
      const emptied = 'paragraph("Revenue " " in "[c:c1] "Q3.")';
      expect(shown(t.b)).toBe(emptied);
      t.a.undo();
      await t.sync();
      await expectConverged(t.peers);
      expect(shown(t.a)).toBe(before);
      expect(shown(t.b)).toBe(before);
      t.a.binding.undoManager!.stopCapturing();
      t.a.binding.redo();
      await t.sync();
      await expectConverged(t.peers);
      expect(shown(t.b)).toBe(emptied);
    });
  });
});

describe('compactYEmptyRuns', () => {
  test.each(Object.keys(KINDS))(
    '%s: the emptied run is removed, and the document reads the same',
    async kind => {
      const t = await setup(() => {
        $getRoot().append($p(P));
        KINDS[kind].$apply();
      });
      const full = itemsOf(stored(t.a));
      t.a.update(() => $selectIn([0], 8, 15).removeText());
      await t.sync();
      const before = stored(t.a);
      // The delete kept every format item (D86).
      expect(itemsOf(before)).toBe(full);
      const json = t.a.json();
      const result = compact(t.a, t.peers);
      expect(result.runs).toBeGreaterThan(0);
      expect(itemsOf(result.state)).toBe(full - 2 * result.runs);
      expect(result.state.length).toBeLessThan(before.length);
      // The clients that took the deletions, and a reload of the stored
      // state, show what they showed.
      await flush();
      await expectConverged(t.peers);
      expect(t.a.json()).toEqual(json);
      expect(t.b.json()).toEqual(json);
      expect(stored(t.b)).toEqual(result.state);
      const reloaded = await reload(result.state);
      expect(reloaded.json()).toEqual(json);
      // Compacting again changes nothing.
      const again = compactYEmptyRuns(result.state, QUIESCED);
      expect(again).toEqual({
        refused: null,
        runs: 0,
        skipped: [],
        state: result.state,
        update: null,
      });
    },
  );

  test('a link emptied by a delete', async () => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $selectIn([0], 8, 15);
      $toggleLink('https://example.com');
    });
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    await t.sync();
    const json = t.a.json();
    const before = itemsOf(stored(t.a));
    const result = compact(t.a, t.peers);
    expect(result.runs).toBeGreaterThan(0);
    expect(itemsOf(result.state)).toBe(before - 2 * result.runs);
    await flush();
    await expectConverged(t.peers);
    expect(t.a.json()).toEqual(json);
    expect((await reload(result.state)).json()).toEqual(json);
  });

  test('runs that still hold text stay; overlapping and nested empty runs go', async () => {
    const t = await setup(() => {
      $getRoot().append($p('abcdefghijklmnopqrstuvwxyz'));
      // c1 and c2 overlap, c3 lies inside c1, s1 spans them all and more.
      $addMarkID('c1', $selectIn([0], 4, 12));
      $addMarkID('c2', $selectIn([0], 8, 16));
      $addMarkID('c3', $selectIn([0], 6, 8));
      $addId(insertionIds, 's1', $selectIn([0], 2, 20));
      $selectIn([0], 5, 7).formatText('bold');
    });
    // Everything of c1, c2, c3 and the bold goes; s1 keeps `cd` and `qrst`.
    t.a.update(() => $selectIn([0], 4, 16).removeText());
    await t.sync();
    const expected = 'paragraph("ab" "cdqrst"[+s1] "uvwxyz")';
    expect(shown(t.a)).toBe(expected);
    const json = t.a.json();
    const result = compact(t.a, t.peers);
    await flush();
    await expectConverged(t.peers);
    expect(shown(t.a)).toBe(expected);
    expect(t.a.json()).toEqual(json);
    // What is left is s1's run around the text it still marks.
    const doc = createYDoc(result.state);
    const left: string[] = [];
    for (let it = doc.get('lexical-y')._start; it !== null; it = it.right) {
      if (!it.deleted && it.content instanceof Y.ContentFormat) {
        left.push(it.content.key);
      }
    }
    doc.destroy();
    expect(new Set(left)).toEqual(new Set(['s:suggestedInsertionIds\u001fs1']));
    // Editing goes on from the compacted state: a client that took the
    // deletions and one that reloaded mark and type at the same place.
    const reloaded = await reload(result.state);
    expect(shown(reloaded)).toBe(expected);
    t.a.update(() => {
      $addMarkID('c9', $selectIn([0], 3, 5));
    });
    await t.sync();
    Y.applyUpdate(reloaded.doc, Y.encodeStateAsUpdate(t.a.doc), 'server');
    await flush();
    expect(shown(reloaded)).toBe(shown(t.a));
    expect(shown(t.a)).toBe(
      'paragraph("ab" "c"[+s1] "dq"[c:c9,+s1] "rst"[+s1] "uvwxyz")',
    );
    await expectConverged(t.peers);
  });

  test('100 decided replacement suggestions: bytes and live format items', async () => {
    const lines = 100;
    const t = await setup(() => {
      for (let i = 0; i < lines; i++) {
        $getRoot().append($p(`Line ${i}: the old wording stays here.`));
      }
    });
    const at = (i: number) => `Line ${i}: the `.length;
    const plain = stored(t.a);
    // Each suggestion replaces `old` by `new`: a pending deletion and a
    // pending insertion under one id.
    for (let i = 0; i < lines; i++) {
      t.b.update(() => {
        $addId(deletionIds, `sug-${i}`, $selectIn([i], at(i), at(i) + 3));
        const [node] = $texts($selectIn([i], at(i), at(i) + 3));
        const added = node.insertAfter(
          $p('new').getFirstChildOrThrow() as TextNode,
        );
        $setState(added as TextNode, insertionIds, [`sug-${i}`]);
      });
    }
    await t.sync();
    const pending = stored(t.a);
    expect(shown(t.a)).toContain(
      'paragraph("Line 0: the " "old"[-sug-0] "new"[+sug-0] " wording stays here.")',
    );
    // A accepts the even ones (the old text goes, the new text keeps no
    // mark) and rejects the odd ones (the new text goes, the old text
    // keeps no mark).
    for (let i = 0; i < lines; i++) {
      t.a.update(() => {
        if (i % 2 === 0) {
          $removeId(
            insertionIds,
            `sug-${i}`,
            $selectIn([i], at(i) + 3, at(i) + 6),
          );
          $selectIn([i], at(i), at(i) + 3).removeText();
        } else {
          $removeId(deletionIds, `sug-${i}`, $selectIn([i], at(i), at(i) + 3));
          $selectIn([i], at(i) + 3, at(i) + 6).removeText();
        }
      });
    }
    await t.sync();
    await expectConverged(t.peers);
    expect(shown(t.a)).toContain(
      'paragraph("Line 0: the new wording stays here.") / paragraph("Line 1: the old wording stays here.")',
    );
    const json = t.a.json();
    const decided = stored(t.a);
    const result = compact(t.a, t.peers);
    await flush();
    await expectConverged(t.peers);
    expect(t.a.json()).toEqual(json);
    expect((await reload(result.state)).json()).toEqual(json);
    const row = (label: string, state: Uint8Array) =>
      `${label.padEnd(34)} ${String(state.length).padStart(6)} bytes  ${String(
        itemsOf(state),
      ).padStart(4)} live format items`;
    // eslint-disable-next-line no-console
    console.log(
      [
        'empty paired runs, 100 decided replacement suggestions:',
        row('no suggestion yet', plain),
        row('100 pending', pending),
        row('100 decided (as stored today)', decided),
        row('100 decided, compacted', result.state),
        `removed ${result.runs} runs, ${
          decided.length - result.state.length
        } bytes (${((decided.length - result.state.length) / lines).toFixed(
          1,
        )} per decision); compaction update ${result.update!.length} bytes`,
      ].join('\n  '),
    );
    expect(result.runs).toBe(lines);
    expect(itemsOf(decided)).toBe(2 * lines);
    expect(itemsOf(result.state)).toBe(0);
    expect(decided.length - result.state.length).toBeGreaterThan(50 * lines);
  });

  test.each([false, true])(
    'random sessions read the same compacted (gc %s)',
    async gc => {
      let removed = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const rnd = mulberry32(seed * 101 + (gc ? 7 : 0));
        const int = (n: number) => Math.floor(rnd() * n);
        const t = await setup(
          () => {
            $getRoot().append($p('abcdefghijklmnopqrstuvwxyz0123456789'));
          },
          {delivery: seed % 2 === 0 ? 'sender' : 'causal', gc},
        );
        for (let round = 0; round < 6; round++) {
          if (int(3) === 0) {
            t.offline();
          }
          for (const peer of t.peers) {
            for (let n = 0; n < 3; n++) {
              peer.update(() => {
                const size = $getRoot().getTextContentSize();
                if (size < 4) {
                  ($getRoot().getFirstChildOrThrow() as ElementNode).append(
                    $p('refill text').getFirstChildOrThrow(),
                  );
                  return;
                }
                const from = int(size - 1);
                const to = Math.min(size, from + 1 + int(6));
                const id = `i${int(3)}`;
                switch (int(8)) {
                  case 0:
                    $addMarkID(id, $selectIn([0], from, to));
                    break;
                  case 1:
                    $addId(insertionIds, id, $selectIn([0], from, to));
                    break;
                  case 2:
                    $removeId(insertionIds, id, $selectIn([0], from, to));
                    break;
                  case 3:
                    $selectIn([0], from, to).formatText('bold');
                    break;
                  case 4:
                    for (const node of $texts($selectIn([0], from, to))) {
                      $setState(node, color, ['red', 'blue', ''][int(3)]);
                    }
                    break;
                  case 5:
                    $selectIn([0], from).insertText('XY');
                    break;
                  default:
                    $selectIn([0], from, to).removeText();
                }
              });
            }
          }
          if (int(4) === 0) {
            t.a.undo();
          }
          await t.sync();
        }
        await expectConverged(t.peers);
        const json = t.a.json();
        // A gc-off room's server stores what its clients hold.
        const before = gc ? stored(t.a) : Y.encodeStateAsUpdate(t.a.doc);
        const result = compact(t.a, t.peers, before);
        await flush();
        await expectConverged(t.peers);
        expect(t.a.json(), `seed ${seed}`).toEqual(json);
        expect(t.b.json(), `seed ${seed}`).toEqual(json);
        const reloaded = await reload(result.state);
        expect(reloaded.json(), `seed ${seed}`).toEqual(json);
        expect(reloaded.errors).toEqual([]);
        expect(itemsOf(result.state)).toBe(itemsOf(before) - 2 * result.runs);
        expect(compactYEmptyRuns(result.state, QUIESCED).runs).toBe(0);
        removed += result.runs;
      }
      // The sessions do leave empty runs for the compaction to remove.
      expect(removed).toBeGreaterThan(SEEDS);
    },
    600_000,
  );
});

// Why no client compacts on its own (D140): each test removes the runs
// while a writer still relies on them, which the caller of
// compactYEmptyRuns must rule out.
describe('compacted too early (the caller broke the contract)', () => {
  test('text typed into the run from an earlier state arrives without the value', async () => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $addId(insertionIds, 's1', $selectIn([0], 8, 15));
    });
    t.offline();
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    // B is offline and types into the pending insertion it still sees.
    t.b.update(() => $selectIn([0], 10).insertText('X'));
    expect(shown(t.b)).toBe('paragraph("Revenue " "grXew 4%"[+s1] " in Q3.")');
    // The server compacts A's state without B's edit.
    const result = compactYEmptyRuns(stored(t.a), QUIESCED);
    expect(result.runs).toBe(1);
    Y.applyUpdate(t.a.doc, result.update!, 'server');
    Y.applyUpdate(t.b.doc, result.update!, 'server');
    await t.sync();
    await expectConverged(t.peers);
    // B's text is no longer a pending insertion.
    expect(shown(t.a)).toBe('paragraph("Revenue X in Q3.")');
  });

  test('an undo of the emptying delete restores the text without the value', async () => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $addId(insertionIds, 's1', $selectIn([0], 8, 15));
    });
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    await t.sync();
    const result = compactYEmptyRuns(stored(t.a), QUIESCED);
    Y.applyUpdate(t.a.doc, result.update!, 'server');
    Y.applyUpdate(t.b.doc, result.update!, 'server');
    // A kept its undo history across the compaction.
    t.a.undo();
    await t.sync();
    await expectConverged(t.peers);
    expect(shown(t.a)).toBe('paragraph("Revenue grew 4% in Q3.")');
  });
});

describe('compacted too early: an edit in flight', () => {
  // Both clients are synced and hold no undo history, but B edits before
  // the compaction's update reaches it: text typed into the emptied run
  // with the run's value writes no format item (the run already gives the
  // value there), so it relies on the two items the server just removed.
  // This is why 'edits-quiesced' needs a barrier, not only a sync, and a
  // barrier on every write path: an editor that is not editable still
  // writes on a programmatic editor.update().
  const run = async (compacting: boolean, readOnly = false) => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $selectIn([0], 8, 15).formatText('bold');
    });
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    await t.sync();
    for (const peer of t.peers) {
      peer.binding.undoManager?.clear();
    }
    const result = compactYEmptyRuns(stored(t.a), QUIESCED);
    expect(result.runs).toBe(1);
    const sent: Uint8Array[] = [];
    const note = (update: Uint8Array) => {
      sent.push(update);
    };
    t.b.doc.on('update', note);
    if (readOnly) {
      t.b.editor.setEditable(false);
      expect(t.b.editor.isEditable()).toBe(false);
    }
    t.b.update(() => {
      const selection = $selectIn([0], 8);
      selection.format = 1; // bold
      selection.insertText('X');
    });
    t.b.doc.off('update', note);
    // What B sent holds the character and no format item.
    const probe = createYDoc(stored(t.a));
    for (const update of sent) {
      Y.applyUpdate(probe, update);
    }
    expect(liveFormatItems(probe)).toBe(2);
    probe.destroy();
    if (compacting) {
      Y.applyUpdate(t.a.doc, result.update!, 'server');
      Y.applyUpdate(t.b.doc, result.update!, 'server');
    }
    await t.sync();
    await expectConverged(t.peers);
    return shown(t.a);
  };

  test('without the compaction the text is bold', async () => {
    expect(await run(false)).toBe('paragraph("Revenue " "X"[bold] " in Q3.")');
  });

  test('with it the text is plain', async () => {
    expect(await run(true)).toBe('paragraph("Revenue X in Q3.")');
  });

  test('a client that is not editable is not quiesced: its editor.update() text is plain too', async () => {
    expect(await run(false, true)).toBe(
      'paragraph("Revenue " "X"[bold] " in Q3.")',
    );
    expect(await run(true, true)).toBe('paragraph("Revenue X in Q3.")');
  });
});

describe('what compactYEmptyRuns checks itself', () => {
  const emptied = async () => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $addMarkID('c1', $selectIn([0], 8, 15));
    });
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    await t.sync();
    return t;
  };

  test('the caller must name its guarantee', async () => {
    const t = await emptied();
    const state = stored(t.a);
    for (const options of [undefined, {}, {settled: 'synced'}, {roots: []}]) {
      expect(() => compactYEmptyRuns(state, options as never)).toThrow(
        TypeError,
      );
    }
    // With the incarnation rotated no client continues from the old state:
    // there is no update to send.
    const rotated = compactYEmptyRuns(state, {settled: 'incarnation-rotated'});
    expect(rotated).toMatchObject({refused: null, runs: 1, update: null});
    expect(rotated.state).toEqual(compactYEmptyRuns(state, QUIESCED).state);
    expect((await reload(rotated.state)).json()).toEqual(t.a.json());
  });

  test('the generation does not change', async () => {
    const t = await emptied();
    const state = stored(t.a);
    const result = compactYEmptyRuns(state, QUIESCED);
    expect(result.runs).toBe(1);
    const before = createYDoc(state);
    const after = createYDoc(result.state);
    expect(getYGeneration(after, 'i1')).toBe(getYGeneration(before, 'i1'));
    expect(getYGeneration(after, 'i2')).not.toBe(getYGeneration(before, 'i1'));
    before.destroy();
    after.destroy();
  });

  test("'incarnation-rotated': a client without a handshake is refused only when the room stores inherited false", async () => {
    const t = await emptied();
    const state = stored(t.a);
    const before = createYDoc(state);
    const result = compactYEmptyRuns(state, {settled: 'incarnation-rotated'});
    expect(result.runs).toBe(1);
    const after = createYDoc(result.state);
    const room = (inherited: boolean) =>
      describeYRoom(after, {
        incarnation: 'i2',
        inherited,
        seedContract: SEED_LAYOUT,
      });
    // Stored with the new incarnation, as y-server.md says: a client from
    // before the fence is captured, never merged into the compacted state.
    expect(checkYSession(room(false), null)).toEqual({
      reason: 'not-inherited',
      verdict: 'legacy',
    });
    // A client that comes back with the old generation and edits hands
    // them off.
    expect(
      checkYSession(room(false), {
        generation: getYGeneration(before, 'i1'),
        layouts: [MIN_LAYOUT, LAYOUT_VERSION],
        material: true,
        seed: SEED_LAYOUT,
        v: 1,
      }),
    ).toMatchObject({verdict: 'stale'});
    // Control: the incarnation rotated but `inherited` left true admits the
    // client without a handshake, whose edits would merge into the
    // compacted document.
    expect(checkYSession(room(true), null)).toEqual({
      initialize: false,
      verdict: 'admit',
    });
    before.destroy();
    after.destroy();
  });

  test('a named root this release does not write is skipped', async () => {
    const t = await emptied();
    const cases: [string, unknown, string][] = [
      ['lexical-y:5', true, 'layout'],
      ['lexical-y:4', 'yes', 'layout'],
      ['lexical-y-require:later', true, 'requires'],
      ['lexical-y-require:later', 1, 'requires'],
      ['lexical-y-epoch', 'bad-epoch', 'epoch'],
      ['lexical-y-epoch', {v: 2}, 'epoch'],
    ];
    for (const [key, value, reason] of cases) {
      const doc = createYDoc(stored(t.a));
      doc.get('lexical-y').setAttr(key, value as never);
      const state = Y.encodeStateAsUpdate(doc);
      doc.destroy();
      const result = compactYEmptyRuns(state, QUIESCED);
      expect(result.state, key).toBe(state);
      expect(result, key).toEqual({
        refused: null,
        runs: 0,
        skipped: [{reason, root: 'lexical-y'}],
        state,
        update: null,
      });
    }
    // No root, and another root's name next to the layout root's.
    const empty = Y.encodeStateAsUpdate(createYDoc());
    expect(compactYEmptyRuns(empty, QUIESCED)).toMatchObject({
      runs: 0,
      skipped: [{reason: 'missing', root: 'lexical-y'}],
      update: null,
    });
    expect(
      compactYEmptyRuns(stored(t.a), {
        ...QUIESCED,
        roots: ['other', 'lexical-y', 'other'],
      }),
    ).toMatchObject({runs: 1, skipped: [{reason: 'missing', root: 'other'}]});
  });

  test('a state with material that is not integrated is refused: pending structs', async () => {
    const t = await setup(() => {
      $getRoot().append($p(P));
      $addId(insertionIds, 's1', $selectIn([0], 8, 15));
    });
    t.offline();
    const sent: Uint8Array[] = [];
    t.b.doc.on('update', (update: Uint8Array) => {
      sent.push(update);
    });
    t.a.update(() => $selectIn([0], 8, 15).removeText());
    // B types twice into the pending insertion; the server gets A's state
    // and only B's second update, which waits for the first.
    t.b.update(() => $selectIn([0], 10).insertText('A'));
    t.b.update(() => $selectIn([0], 11).insertText('B'));
    expect(sent.length).toBe(2);
    const server = createYDoc(stored(t.a));
    Y.applyUpdate(server, sent[1]);
    expect(server.store.pendingStructs).not.toBe(null);
    const state = Y.encodeStateAsUpdate(server);
    for (const settled of ['edits-quiesced', 'incarnation-rotated'] as const) {
      const result = compactYEmptyRuns(state, {settled});
      expect(result).toEqual({
        refused: 'incomplete',
        runs: 0,
        skipped: [],
        state,
        update: null,
      });
      expect(result.state).toBe(state);
    }
    // Once the missing update is in, the run holds text and stays.
    Y.applyUpdate(server, sent[0]);
    const whole = compactYEmptyRuns(Y.encodeStateAsUpdate(server), QUIESCED);
    expect(whole).toMatchObject({refused: null, runs: 0});
    await t.sync();
    expect(shown(t.a)).toBe('paragraph("Revenue " "AB"[+s1] " in Q3.")');
    server.destroy();
  });

  /** Both regimes refuse `state` and return it unchanged. */
  const expectRefused = (state: Uint8Array) => {
    for (const settled of ['edits-quiesced', 'incarnation-rotated'] as const) {
      const result = compactYEmptyRuns(state, {settled});
      expect(result, settled).toEqual({
        refused: 'incomplete',
        runs: 0,
        skipped: [],
        state,
        update: null,
      });
      expect(result.state, settled).toBe(state);
    }
  };

  /**
   * An emptied run's stored state, the updates of another client writing to
   * other roots of it, and a server document holding that state.
   */
  const withAuthor = async () => {
    const t = await emptied();
    const state = stored(t.a);
    const author = createYDoc(state, {gc: false});
    author.clientID = 99;
    const updates: Uint8Array[] = [];
    author.on('update', (update: Uint8Array) => {
      updates.push(update);
    });
    return {author, server: createYDoc(state), updates};
  };

  test('a state with material that is not integrated is refused: a pending delete alone', async () => {
    const {author, server, updates} = await withAuthor();
    author.get('notes').insert(0, 'x');
    author.get('notes').delete(0, 1);
    expect(updates.length).toBe(2);
    // The server gets the delete, not the insert it deletes.
    Y.applyUpdate(server, updates[1]);
    expect(server.store.pendingDs).not.toBe(null);
    expect(server.store.pendingStructs).toBe(null);
    expect(server.store.skips.isEmpty()).toBe(true);
    expectRefused(Y.encodeStateAsUpdate(server));
    // Control: once the insert is in, the run goes.
    Y.applyUpdate(server, updates[0]);
    expect(server.store.pendingDs).toBe(null);
    expect(
      compactYEmptyRuns(Y.encodeStateAsUpdate(server), QUIESCED),
    ).toMatchObject({refused: null, runs: 1});
    author.destroy();
    server.destroy();
  });

  test('a state with material that is not integrated is refused: a skipped range alone', async () => {
    const {author, server, updates} = await withAuthor();
    author.get('notes').insert(0, 'x');
    // Into another root: it depends on nothing the first update writes.
    author.get('later').insert(0, 'y');
    expect(updates.length).toBe(2);
    // The server gets the second update only: Yjs integrates it past the
    // gap in the author's clocks.
    Y.applyUpdate(server, updates[1]);
    expect(server.store.skips.isEmpty()).toBe(false);
    expect(server.store.pendingStructs).toBe(null);
    expect(server.store.pendingDs).toBe(null);
    expectRefused(Y.encodeStateAsUpdate(server));
    // Control: once the first update is in, the run goes.
    Y.applyUpdate(server, updates[0]);
    expect(server.store.skips.isEmpty()).toBe(true);
    expect(
      compactYEmptyRuns(Y.encodeStateAsUpdate(server), QUIESCED),
    ).toMatchObject({refused: null, runs: 1});
    author.destroy();
    server.destroy();
  });

  /** Deleted items of `state` by kind, read without collecting anything. */
  const tombstones = (state: Uint8Array) => {
    const doc = createYDoc(state, {gc: false});
    const out = {
      collected: 0,
      formats: 0,
      live: liveFormatItems(doc),
      strings: 0,
    };
    for (const structs of doc.store.clients.values()) {
      for (const s of structs) {
        if (!(s instanceof Y.Item)) {
          out.collected += s.length;
        } else if (s.deleted) {
          if (s.content instanceof Y.ContentString) {
            out.strings += s.length;
          } else if (s.content instanceof Y.ContentFormat) {
            out.formats += 1;
          } else if (s.content instanceof Y.ContentDeleted) {
            out.collected += s.length;
          }
        }
      }
    }
    doc.destroy();
    return out;
  };

  test('a state stored with gc off keeps its history', async () => {
    const t = await setup(
      () => {
        $getRoot().append($p(P));
        $addMarkID('c1', $selectIn([0], 8, 15));
      },
      {gc: false},
    );
    // An unrelated delete, and the delete that empties the comment.
    t.a.update(() => $selectIn([0], 0, 3).removeText());
    t.a.update(() => $selectIn([0], 5, 12).removeText());
    await t.sync();
    const json = t.a.json();
    const state = Y.encodeStateAsUpdate(t.a.doc);
    const before = tombstones(state);
    expect(before).toMatchObject({collected: 0, live: 2, strings: 10});

    // Default: only the two removed items are collected.
    const kept = compactYEmptyRuns(state, QUIESCED);
    expect(kept.runs).toBe(1);
    expect(tombstones(kept.state)).toEqual({
      collected: 2,
      formats: before.formats,
      live: 0,
      strings: 10,
    });
    // gc false: nothing is collected, the removed items keep their bytes.
    const all = compactYEmptyRuns(state, {...QUIESCED, gc: false});
    expect(tombstones(all.state)).toEqual({
      collected: 0,
      formats: before.formats + 2,
      live: 0,
      strings: 10,
    });
    // gc true: as a client with gc on stores it.
    const none = compactYEmptyRuns(state, {...QUIESCED, gc: true});
    expect(tombstones(none.state)).toMatchObject({
      formats: 0,
      live: 0,
      strings: 0,
    });
    expect(none.state.length).toBeLessThan(kept.state.length);
    expect(kept.state.length).toBeLessThan(all.state.length);
    expect(all.update).toEqual(kept.update);

    // The gc-off clients take the update and keep everything they held.
    for (const peer of t.peers) {
      peer.binding.undoManager?.clear();
      Y.applyUpdate(peer.doc, kept.update!, 'server');
    }
    await flush();
    await expectConverged(t.peers);
    expect(t.a.json()).toEqual(json);
    // The update carries deletions, not the gc policy: a gc-off document
    // that applies it keeps the removed items' payloads, so a relay that
    // stores its live document keeps the bytes `state` dropped.
    const live = Y.encodeStateAsUpdate(t.a.doc);
    expect(tombstones(live)).toEqual(tombstones(all.state));
    expect(live.length).toBeGreaterThan(kept.state.length);
    for (const result of [kept, all, none]) {
      expect((await reload(result.state)).json()).toEqual(json);
    }
  });

  test('a skipped root loses no run, and gc true still collects its deleted content', async () => {
    const t = await emptied();
    const doc = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
    const later = doc.get('later');
    later.setAttr('lexical-y:5', true);
    later.insert(0, 'history');
    later.delete(0, 7);
    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const roots = ['lexical-y', 'later'];
    const skipped = [{reason: 'layout', root: 'later'}];
    const strings = tombstones(state).strings;
    expect(strings).toBeGreaterThanOrEqual(7);
    const kept = compactYEmptyRuns(state, {...QUIESCED, roots});
    expect(kept).toMatchObject({runs: 1, skipped});
    expect(tombstones(kept.state).strings).toBe(strings);
    const collected = compactYEmptyRuns(state, {...QUIESCED, gc: true, roots});
    expect(collected).toMatchObject({runs: 1, skipped});
    expect(tombstones(collected.state).strings).toBe(0);
  });

  test('another root keeps its deleted content', async () => {
    const t = await emptied();
    const doc = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
    const other = doc.get('notes');
    other.insert(0, 'history');
    other.delete(0, 7);
    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const strings = tombstones(state).strings;
    expect(strings).toBeGreaterThanOrEqual(7);
    const result = compactYEmptyRuns(state, QUIESCED);
    expect(result.runs).toBe(1);
    expect(tombstones(result.state).strings).toBe(strings);
  });
});

// Stored shapes written item by item (what concurrent writers, undo copies
// and raw writers leave), read by the binding's fold (coreRead) and the
// frozen layout 4 reader (pureRead) before and after.
type Tok =
  | string // live text; `~text` is deleted text
  | ['o', string, unknown, string] // an opener: name, value, label
  | ['e', string, ('rel' | 'abs')?] // the end of the opener `label`
  | ['raw', string, unknown] // any format item: name, value
  | ['type', Y.Node] // a nested type
  | ['client', number]; // the items that follow are this client's

function build(doc: Y.Doc, node: Y.Node, toks: readonly Tok[]): void {
  const openers = new Map<string, Y.Item>();
  let last: Y.Item | null = node._start;
  while (last !== null && last.right !== null) {
    last = last.right;
  }
  doc.transact(tr => {
    const append = (
      content: Y.ContentFormat | Y.ContentString | Y.ContentType,
    ): Y.Item => {
      const item: Y.Item = new Y.Item(
        Y.createID(doc.clientID, doc.store.getClock(doc.clientID)),
        last,
        last && last.lastId,
        null,
        null,
        node,
        null,
        content,
      );
      item.integrate(tr, 0);
      last = item;
      return item;
    };
    for (const tok of toks) {
      if (typeof tok === 'string') {
        if (tok.startsWith('~')) {
          append(new Y.ContentString(tok.slice(1))).delete(tr);
        } else {
          append(new Y.ContentString(tok));
        }
      } else if (tok[0] === 'client') {
        doc.clientID = tok[1];
      } else if (tok[0] === 'o') {
        openers.set(
          tok[3],
          append(new Y.ContentFormat(tok[1], tok[2] as never)),
        );
      } else if (tok[0] === 'type') {
        append(new Y.ContentType(tok[1]));
      } else if (tok[0] === 'raw') {
        append(new Y.ContentFormat(tok[1], tok[2] as never));
      } else {
        const opener = openers.get(tok[1])!;
        const clock = doc.store.getClock(doc.clientID);
        const value =
          (tok[2] ?? 'rel') === 'rel'
            ? [clock - opener.id.clock]
            : [opener.id.client, opener.id.clock];
        if (tok[2] !== 'abs') {
          expect(opener.id.client).toBe(doc.clientID);
        }
        append(
          new Y.ContentFormat(
            (opener.content as Y.ContentFormat).key,
            value as never,
          ),
        );
      }
    }
  });
}

/** A layout 4 root named `name` in `doc`. */
function rawRoot(doc: Y.Doc, name = 'lexical-y'): Y.Node {
  const root = doc.get(name);
  root.setAttr('lexical-y:4', true);
  return root;
}

const rawDoc = (): Y.Doc => {
  const doc = createBindingYDoc(null, {gc: false});
  doc.clientID = 1;
  return doc;
};

const liveFormats = (node: Y.Node): string[] => {
  const out: string[] = [];
  for (let it = node._start; it !== null; it = it.right) {
    if (!it.deleted && it.content instanceof Y.ContentFormat) {
      out.push(`${it.content.key}=${JSON.stringify(it.content.value)}`);
    }
  }
  return out;
};

/** Compact the raw sequence `toks`; returns the runs removed. */
function compactRaw(toks: readonly Tok[]): number {
  const doc = rawDoc();
  const root = rawRoot(doc);
  build(doc, root, toks);
  const read = coreRead(root);
  const pure = pureRead(root);
  const live = liveFormats(root).length;
  const state = Y.encodeStateAsUpdate(doc);
  const result = compactYEmptyRuns(state, QUIESCED);
  const after = createBindingYDoc(result.state, {gc: false});
  const afterRoot = after.get('lexical-y');
  expect(coreRead(afterRoot)).toEqual(read);
  expect(pureRead(afterRoot)).toEqual(pure);
  expect(liveFormats(afterRoot).length).toBe(live - 2 * result.runs);
  if (result.update !== null) {
    Y.applyUpdate(doc, result.update);
    expect(coreRead(root)).toEqual(read);
    expect(liveFormats(root)).toEqual(liveFormats(afterRoot));
  }
  expect(compactYEmptyRuns(result.state, QUIESCED).runs).toBe(0);
  doc.destroy();
  after.destroy();
  return result.runs;
}

describe('stored shapes', () => {
  const B = 'f:bold';
  const CASES: [string, number, Tok[]][] = [
    ['an empty run', 1, ['a', ['o', B, true, 'x'], '~b', ['e', 'x'], 'z']],
    ['a run with text', 0, ['a', ['o', B, true, 'x'], 'b', ['e', 'x'], 'z']],
    [
      'a run with text and deleted text',
      0,
      ['a', ['o', B, true, 'x'], '~b', 'c', '~d', ['e', 'x'], 'z'],
    ],
    [
      'an end by another client ([client, clock])',
      1,
      ['a', ['o', B, true, 'x'], '~b', ['client', 2], ['e', 'x', 'abs'], 'z'],
    ],
    [
      'an end of the same client written as [client, clock]',
      1,
      ['a', ['o', B, true, 'x'], '~b', ['e', 'x', 'abs'], 'z'],
    ],
    [
      'same name, nested, both empty',
      2,
      [
        'a',
        ['o', B, true, 'x'],
        '~b',
        ['o', B, true, 'y'],
        '~c',
        ['e', 'y'],
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'same name, nested, text in the outer run only',
      1,
      [
        'a',
        ['o', B, true, 'x'],
        'b',
        ['o', B, true, 'y'],
        '~c',
        ['e', 'y'],
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'same name, nested, text in the inner run',
      0,
      [
        'a',
        ['o', B, true, 'x'],
        ['o', B, true, 'y'],
        'c',
        ['e', 'y'],
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'same name, crossing, both empty: both stay',
      0,
      [
        'a',
        ['o', B, true, 'x'],
        ['o', B, true, 'y'],
        '~c',
        ['e', 'x'],
        ['e', 'y'],
        'z',
      ],
    ],
    [
      'two names crossing, both empty',
      2,
      [
        'a',
        ['o', B, true, 'x'],
        ['o', 'f:italic', true, 'y'],
        '~c',
        ['e', 'x'],
        ['e', 'y'],
        'z',
      ],
    ],
    [
      'a [] mask inside an empty run',
      2,
      [
        'a',
        ['o', B, true, 'x'],
        '~b',
        ['o', B, [], 'm'],
        '~c',
        ['e', 'm'],
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'a [] mask over text inside a run',
      0,
      [
        'a',
        ['o', B, true, 'x'],
        ['o', B, [], 'm'],
        'c',
        ['e', 'm'],
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'an empty [] mask inside a run with text',
      1,
      [
        'a',
        ['o', B, true, 'x'],
        'b',
        ['o', B, [], 'm'],
        '~c',
        ['e', 'm'],
        'd',
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'a second end of the same opener stays',
      1,
      [
        'a',
        ['o', B, true, 'x'],
        '~b',
        ['e', 'x'],
        ['e', 'x', 'abs'],
        'c',
        ['raw', B, true],
        'z',
      ],
    ],
    [
      'a second end after text',
      1,
      ['a', ['o', B, true, 'x'], '~b', ['e', 'x'], 'c', ['e', 'x', 'abs'], 'z'],
    ],
    [
      'an unpaired value before an empty run',
      1,
      ['a', ['raw', B, true], ['o', B, true, 'x'], '~b', ['e', 'x'], 'z'],
    ],
    [
      'an unpaired value inside',
      0,
      ['a', ['o', B, true, 'x'], '~b', ['raw', B, 'v'], ['e', 'x'], 'z'],
    ],
    [
      'a plain null inside',
      0,
      ['a', ['o', B, true, 'x'], '~b', ['raw', B, null], ['e', 'x'], 'z'],
    ],
    [
      'a reserved shape inside',
      0,
      ['a', ['o', B, true, 'x'], '~b', ['raw', B, [1, 2, 3]], ['e', 'x'], 'z'],
    ],
    [
      'an end naming nothing inside',
      0,
      ['a', ['o', B, true, 'x'], '~b', ['raw', B, [9, 9]], ['e', 'x'], 'z'],
    ],
    [
      'an unpaired value under an end naming nothing, then an empty run',
      1,
      [
        'a',
        ['raw', B, true],
        ['raw', B, [9, 9]],
        ['o', B, true, 'x'],
        '~b',
        ['e', 'x'],
        'z',
      ],
    ],
    [
      'an empty run inside an unpaired value that an inner clearer ends',
      0,
      [
        'a',
        ['raw', B, 'u'],
        ['o', B, true, 'x'],
        ['raw', B, [1, 2, 3]],
        ['e', 'x'],
        'z',
      ],
    ],
    ['an opener without an end', 0, ['a', ['o', B, true, 'x'], '~b', 'z']],
    [
      'an end before live text, its opener before other text',
      0,
      ['a', ['o', B, true, 'x'], 'b', '~c', ['e', 'x'], 'z'],
    ],
    ...['t', 'k', 'p:style', 'w:link', 's:color', 's:ids\u001fm1'].map(
      (name): [string, number, Tok[]] => [
        `covered name ${JSON.stringify(name)}`,
        1,
        ['a', ['o', name, 'v', 'x'], '~b', ['e', 'x'], 'z'],
      ],
    ),
    ...['q:x', 'bold', '\u0002s:color', 'ff:bold', 'x'].map(
      (name): [string, number, Tok[]] => [
        `a name that is not the binding's, ${JSON.stringify(name)}`,
        0,
        ['a', ['o', name, 'v', 'x'], '~b', ['e', 'x'], 'z'],
      ],
    ),
    [
      "another name's items inside",
      1,
      [
        'a',
        ['o', B, true, 'x'],
        ['raw', 'q:x', 'v'],
        ['raw', 'f:italic', null],
        '~b',
        ['e', 'x'],
        'z',
      ],
    ],
  ];

  test.each(CASES)('%s: %i removed, same read', (_name, runs, toks) => {
    expect(compactRaw(toks)).toBe(runs);
  });

  test('the fold reads a run where the cases expect one', () => {
    const doc = rawDoc();
    const root = rawRoot(doc);
    build(doc, root, ['a', ['o', B, true, 'x'], 'b', ['e', 'x'], 'z']);
    expect(coreRead(root)).toEqual([{}, {[B]: true}, {}]);
    doc.destroy();
  });

  test('many runs of one name, nested and crossing', () => {
    const n = 1000;
    const opens = Array.from({length: n}, (_, i): Tok => [
      'o',
      B,
      true,
      `r${i}`,
    ]);
    const inOrder = Array.from({length: n}, (_, i): Tok => ['e', `r${i}`]);
    // Nested: every run is empty and goes, innermost first.
    expect(
      compactRaw(['a', ...opens, '~b', ...[...inOrder].reverse(), 'z']),
    ).toBe(n);
    // Ends in opening order: every run crosses the next, and all stay.
    expect(compactRaw(['a', ...opens, '~b', ...inOrder, 'z'])).toBe(0);
  });

  test('two roots compact in one update', () => {
    const doc = rawDoc();
    const one = rawRoot(doc, 'one');
    const two = rawRoot(doc, 'two');
    build(doc, one, ['a', ['o', B, true, 'x'], '~b', ['e', 'x'], 'z']);
    build(doc, two, [
      'c',
      ['o', 's:color', 'red', 'x'],
      '~d',
      ['e', 'x'],
      ['o', B, true, 'y'],
      'e',
      ['e', 'y'],
    ]);
    const state = Y.encodeStateAsUpdate(doc);
    expect(compactYEmptyRuns(state, QUIESCED)).toMatchObject({
      runs: 0,
      skipped: [{reason: 'missing', root: 'lexical-y'}],
    });
    expect(compactYEmptyRuns(state, {...QUIESCED, roots: ['two']}).runs).toBe(
      1,
    );
    const result = compactYEmptyRuns(state, {
      ...QUIESCED,
      roots: ['one', 'two'],
    });
    expect(result).toMatchObject({refused: null, runs: 2, skipped: []});
    Y.applyUpdate(doc, result.update!);
    expect(liveFormats(one)).toEqual([]);
    expect(liveFormats(two)).toEqual([`${B}=true`, `${B}=[2]`]);
    const after = createYDoc(result.state);
    expect(liveFormats(after.get('one'))).toEqual([]);
    expect(liveFormats(after.get('two'))).toEqual(liveFormats(two));
    doc.destroy();
    after.destroy();
  });

  test('a nested root is another document: never entered', () => {
    const RECORDS: [string, unknown][][] = [
      [['lexical-y:4', true]],
      [['lexical-y:5', true]],
      [['lexical-y:3', true]],
      [
        ['lexical-y:4', true],
        ['lexical-y-require:later', true],
      ],
      [
        ['lexical-y:4', true],
        ['lexical-y-epoch', 'bad-epoch'],
      ],
      [['lexical-y-epoch', {v: 2}]],
    ];
    for (const records of RECORDS) {
      for (const place of ['attribute', 'sequence']) {
        const doc = rawDoc();
        const root = rawRoot(doc);
        build(doc, root, ['a', ['o', B, true, 'x'], '~b', ['e', 'x'], 'z']);
        const nested = new Y.Node('editor-root');
        if (place === 'attribute') {
          root.setAttr('editor', nested);
        } else {
          build(doc, root, [['type', nested]]);
        }
        for (const [key, value] of records) {
          nested.setAttr(key, value as never);
        }
        // In a layout 3 root a flat NodeState array is a value, not an end.
        build(doc, nested, [
          ['o', 's:nums', 42, 'x'],
          ['e', 'x'],
          'hello',
          ['o', B, true, 'y'],
          '~b',
          ['e', 'y'],
        ]);
        const inside = liveFormats(nested);
        expect(inside.length).toBe(4);
        const result = compactYEmptyRuns(Y.encodeStateAsUpdate(doc), QUIESCED);
        expect(result.runs, JSON.stringify([records, place])).toBe(1);
        Y.applyUpdate(doc, result.update!);
        expect(liveFormats(root)).toEqual([]);
        expect(liveFormats(nested)).toEqual(inside);
        doc.destroy();
      }
    }
  });

  test("a container without records of its own is the root's", () => {
    const doc = rawDoc();
    const root = rawRoot(doc);
    build(doc, root, ['a']);
    const cell = new Y.Node('cell');
    build(doc, root, [['type', cell]]);
    cell.setAttr('p:colSpan', 1);
    build(doc, cell, ['a', ['o', B, true, 'x'], '~b', ['e', 'x'], 'z']);
    const result = compactYEmptyRuns(Y.encodeStateAsUpdate(doc), QUIESCED);
    expect(result.runs).toBe(1);
    doc.destroy();
  });
});

describe('through the editor', () => {
  test('a run emptied inside a table cell', async () => {
    const path = [0, 0, 0, 0];
    const t = await setup(() => {
      const table = $createTableNodeWithDimensions(1, 1, false);
      const cell = (
        table.getFirstChild() as ElementNode
      ).getFirstChild() as ElementNode;
      (cell.getFirstChild() as ElementNode).append(
        $p(P).getFirstChildOrThrow(),
      );
      $getRoot().append(table);
      $addMarkID('c1', $selectIn(path, 8, 15));
      $addId(insertionIds, 's1', $selectIn(path, 10, 19));
    });
    t.a.update(() => $selectIn(path, 8, 19).removeText());
    await t.sync();
    const json = t.a.json();
    const before = itemsOf(stored(t.a));
    const result = compact(t.a, t.peers);
    expect(result.runs).toBeGreaterThanOrEqual(2);
    expect(itemsOf(result.state)).toBe(before - 2 * result.runs);
    await flush();
    await expectConverged(t.peers);
    expect(t.a.json()).toEqual(json);
    expect((await reload(result.state)).json()).toEqual(json);
    // The cell goes on being edited.
    t.b.update(() => {
      $addMarkID('c2', $selectIn(path, 2, 9));
    });
    await t.sync();
    await expectConverged(t.peers);
  });

  test('a text style, a token and a link emptied', async () => {
    const t = await setup(() => {
      $getRoot().append($p('abcdefghijklmnopqrstuvwxyz'));
      for (const node of $texts($selectIn([0], 2, 6))) {
        node.setStyle('color: red');
      }
      for (const node of $texts($selectIn([0], 8, 12))) {
        node.setMode('token');
      }
      $selectIn([0], 14, 18);
      $toggleLink('https://example.com');
    });
    const names = (state: Uint8Array) => {
      const doc = createYDoc(state);
      const out = new Set(
        liveFormats(doc.get('lexical-y')).map(item => item.split('=')[0]),
      );
      doc.destroy();
      return [...out].sort();
    };
    const all = names(stored(t.a));
    expect(all).toEqual(expect.arrayContaining(['k', 'p:style', 'w:link']));
    t.a.update(() => $selectIn([0], 1, 19).removeText());
    await t.sync();
    expect(names(stored(t.a))).toEqual(all);
    const json = t.a.json();
    const result = compact(t.a, t.peers);
    expect(names(result.state)).toEqual([]);
    await flush();
    await expectConverged(t.peers);
    expect(t.a.json()).toEqual(json);
    expect((await reload(result.state)).json()).toEqual(json);
  });

  // Three clients, several blocks, compacted in the middle of the session
  // behind an edit-quiesce barrier, edited on afterwards: every client
  // ends with the document of the same session never compacted.
  const session = async (
    seed: number,
    compacting: boolean,
    withBlockIds: boolean,
  ) => {
    const gc = seed % 3 === 0;
    const rnd = mulberry32(seed * 7919 + 17);
    const int = (n: number) => Math.floor(rnd() * n);
    const t = await setup(
      () => {
        for (const line of ['abcdefghijklmnop', 'qrstuvwxyz012345', '6789']) {
          $getRoot().append($p(line));
        }
      },
      {
        delivery: seed % 2 === 0 ? 'sender' : 'causal',
        gc,
        ids: [1, 2, 3],
        withBlockIds,
      },
    );
    const $edit = () => {
      const blocks = $getRoot().getChildren();
      const at = int(blocks.length);
      const block = blocks[at] as ElementNode;
      const size = block.getTextContentSize();
      if (size < 3) {
        block.append($p('refill text').getFirstChildOrThrow());
        return;
      }
      const from = int(size - 1);
      const to = Math.min(size, from + 1 + int(6));
      const id = `i${int(3)}`;
      switch (int(11)) {
        case 0:
          $addMarkID(id, $selectIn([at], from, to));
          break;
        case 1:
          $addId(insertionIds, id, $selectIn([at], from, to));
          break;
        case 2:
          $removeId(insertionIds, id, $selectIn([at], from, to));
          break;
        case 3:
          $selectIn([at], from, to).formatText('bold');
          break;
        case 4:
          for (const node of $texts($selectIn([at], from, to))) {
            $setState(node, color, ['red', 'blue', ''][int(3)]);
          }
          break;
        case 5:
          $selectIn([at], from).insertText('XY');
          break;
        case 6:
          $selectIn([at], from, to);
          $toggleLink(int(2) === 0 ? 'https://example.com' : null);
          break;
        case 7:
          if (blocks.length < 6) {
            $selectIn([at], from).insertParagraph();
          }
          break;
        default:
          $selectIn([at], from, to).removeText();
      }
    };
    const rounds = async (count: number) => {
      for (let round = 0; round < count; round++) {
        if (int(3) === 0) {
          t.offline();
        }
        for (const peer of t.peers) {
          for (let n = 0; n < 2; n++) {
            peer.update($edit);
          }
        }
        if (int(4) === 0) {
          t.peers[int(3)].undo();
        }
        await t.sync();
      }
    };
    await rounds(5);
    await expectConverged(t.peers);
    // The barrier: every client synced, no history kept (in the control
    // too, so that both sessions undo the same steps afterwards).
    let runs = 0;
    if (compacting) {
      const json = t.a.json();
      const state = gc ? stored(t.a) : Y.encodeStateAsUpdate(t.a.doc);
      const result = compact(t.a, t.peers, state);
      runs = result.runs;
      await flush();
      await expectConverged(t.peers);
      expect(t.a.json(), `seed ${seed}`).toEqual(json);
      expect(
        (await reload(result.state, 77, withBlockIds)).json(),
        `seed ${seed}`,
      ).toEqual(json);
    } else {
      for (const peer of t.peers) {
        peer.binding.undoManager?.clear();
      }
    }
    await rounds(5);
    await expectConverged(t.peers);
    for (const peer of t.peers) {
      expect(peer.errors).toEqual([]);
    }
    const final = t.a.json();
    expect(
      (await reload(stored(t.a), 77, withBlockIds)).json(),
      `seed ${seed}`,
    ).toEqual(final);
    return {final, runs};
  };

  // The block-id dimension of the configuration catalog that the harness's
  // editors take: BlockIdExtension absent or enabled (the harness builds no
  // editor with it disabled).
  const BLOCK_IDS = CONFIG_DIMENSIONS.blockIds.filter(
    value => value !== 'disabled',
  );

  test.each(BLOCK_IDS)(
    'three clients, several blocks, block ids %s: the session compacted midway ends as its control',
    async blockIds => {
      const withBlockIds = blockIds === 'enabled';
      let removed = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const control = await session(seed, false, withBlockIds);
        const compacted = await session(seed, true, withBlockIds);
        expect(JSON.stringify(compacted.final).includes('"blockId"')).toBe(
          withBlockIds,
        );
        // Each session draws its own random block ids, so the two compare
        // without them; `session` checks that the compaction keeps them.
        expect(withoutBlockIds(compacted.final), `seed ${seed}`).toEqual(
          withoutBlockIds(control.final),
        );
        removed += compacted.runs;
      }
      expect(removed).toBeGreaterThan(0);
    },
    600_000,
  );
});
