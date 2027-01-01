/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  ContentFormat,
  ContentType,
  type Doc,
  encodeStateAsUpdate,
  type Item,
  type Node as YNode,
} from '@y/y';

import {DEFAULT_ROOT_NAME, IDENTITY_LAYOUT_VERSION} from './constants';
import {
  epochRecordOf,
  existingRoot,
  isGateKey,
  layoutRecordOf,
  readRequirements,
} from './Layouts';
import {isCoveredName, isEndValue, storedEndTarget} from './PairedNames';
import {createRawYDoc} from './RawYDoc';
import {assertSupportedMigrationYjs} from './YjsMigrationContract';

/*
 * Empty paired runs (D140).
 *
 * A delete keeps every format item it leaves (D24, D86): text a writer
 * inserts between a run's opener and its end takes the run's value from
 * those two items alone (an insert writes no format item where the cursor
 * already shows its values). So a run whose text is all deleted keeps its
 * two items, and no client may delete them of its own accord: whether a
 * writer still holds such an insert, or an undo that restores the text, is
 * not something a Yjs document can tell.
 *
 * Whoever stores the document can make it so, at a moment it chooses and
 * names (see YCompactEmptyRunsRegime). This module is that moment's tool:
 * it deletes, in place, the eligible pairs that hold nothing. Every id
 * stays. No Lexical import: it reads items only.
 */

/** An open run the walk may still find empty. */
type Candidate = {
  readonly opener: Item;
  /**
   * False once the run cannot be removed: a live item of its key that is
   * not a removed pair lies inside it. Set on the top of the stack only; a
   * run that stays passes it to the run around it when it leaves the stack
   * (a run below one that never leaves is never reached).
   */
  clean: boolean;
};

/**
 * The eligible empty paired runs of container `node`, as `[opener, end]`,
 * innermost first. A run is eligible when, between its live opener and a
 * live end that names it, the container holds:
 *
 * - no live item that is not a format item (no character, line marker,
 *   node or embed: deleted items do not count), and
 * - no live format item of the run's own name other than the items of
 *   eligible runs nested in it (an unpaired value, a plain null, a clearer,
 *   a reserved shape, an end naming an opener elsewhere and a run that
 *   stays all reach as far as the stack of paired runs lets them, so a run
 *   around one stays: an empty run that crosses another of its name stays).
 *
 * Live format items of other names may lie inside: each name reads by its
 * own stack. Such a run gives no unit a value, and pushing and popping it
 * leaves its name's stack as it was, so the container's units read the
 * same values with and without it.
 */
function emptyRunsIn(node: YNode): [Item, Item][] {
  const out: [Item, Item][] = [];
  const stacks = new Map<string, Candidate[]>();
  const spoil = (stack: Candidate[]) => {
    if (stack.length > 0) {
      stack[stack.length - 1].clean = false;
    }
  };
  for (let it = node._start; it !== null; it = it.right) {
    if (it.deleted) {
      continue;
    }
    const content = it.content;
    if (!(content instanceof ContentFormat)) {
      // Live content: no run open here is empty.
      stacks.clear();
      continue;
    }
    const key = content.key;
    if (!isCoveredName(key)) {
      continue;
    }
    const value = content.value as unknown;
    let stack = stacks.get(key);
    if (!isEndValue(value)) {
      // A value or `[]`: an opener, when an end below names it. A plain
      // null is an unpaired item too, and is never named.
      if (stack === undefined) {
        stack = [];
        stacks.set(key, stack);
      }
      stack.push({clean: value !== null, opener: it});
      continue;
    }
    if (stack === undefined || stack.length === 0) {
      continue;
    }
    const top = stack[stack.length - 1];
    const target = storedEndTarget(it);
    if (
      target === null ||
      target.client !== top.opener.id.client ||
      target.clock !== top.opener.id.clock
    ) {
      // An end of another run (one opened before live content, or a
      // crossing one), an end that names nothing, or a reserved shape: it
      // stays, inside every run open here.
      spoil(stack);
      continue;
    }
    // (A later live end naming the same opener finds it off the stack: it
    // names nothing with the run removed, and named a run not open with it
    // there. Both clear the same unpaired runs.)
    stack.pop();
    if (top.clean) {
      out.push([top.opener, it]);
    } else {
      // The run stays: its two items lie inside the run around it.
      spoil(stack);
    }
  }
  return out;
}

/** Whether `node` holds a gate record of its own: a root (see rootOf). */
function isRoot(node: YNode): boolean {
  for (const key in node.getAttrs() as Record<string, unknown>) {
    if (isGateKey(key)) {
      return true;
    }
  }
  return false;
}

/**
 * Every live container of `root`'s own document: the root and the live
 * types under it, stopping at a nested root (a type that holds gate records
 * of its own: another binding's document, read and written by its own
 * layout, never by the root's above it).
 */
function containersOf(root: YNode): YNode[] {
  const out: YNode[] = [];
  const visit = (node: YNode) => {
    if (node !== root && isRoot(node)) {
      return;
    }
    out.push(node);
    for (let it = node._start; it !== null; it = it.right) {
      if (!it.deleted && it.content instanceof ContentType) {
        visit(it.content.type as YNode);
      }
    }
    for (const it of node._map.values()) {
      if (!it.deleted && it.content instanceof ContentType) {
        visit(it.content.type as YNode);
      }
    }
  };
  visit(root);
  return out;
}

/**
 * @experimental Why {@link compactYEmptyRuns} left a named root as it was:
 * the document has no such root (`'missing'`); its layout records are not
 * exactly the layout this release writes, or are malformed (`'layout'`);
 * its epoch is malformed (`'epoch'`); it requires a feature this release
 * does not know, or a malformed one (`'requires'`).
 */
export type YCompactEmptyRunsSkipReason =
  'missing' | 'layout' | 'epoch' | 'requires';

/**
 * Why this release may not delete format items under `root`, null when it
 * may: the binding's own gate for a write (its layout records, its epoch,
 * its feature requirements).
 */
function whyNotCompactable(root: YNode): YCompactEmptyRunsSkipReason | null {
  const record = layoutRecordOf(root);
  if (record.kind !== 'layout' || record.layout !== IDENTITY_LAYOUT_VERSION) {
    return 'layout';
  }
  if (epochRecordOf(root).kind === 'malformed') {
    return 'epoch';
  }
  const requirements = readRequirements(root);
  return requirements.unknown.length === 0 &&
    requirements.malformed.length === 0
    ? null
    : 'requires';
}

/**
 * @experimental What the caller of {@link compactYEmptyRuns} guarantees
 * about the document's clients. One of the two must hold; the function
 * cannot check either.
 *
 * - `'incarnation-rotated'`: every client is disconnected, and the room
 *   stores, in one write, the compacted state, a new incarnation, the state
 *   before the compaction as the old incarnation's recovery base, and
 *   `inherited: false` (see `describeYRoom`): a room that keeps `inherited`
 *   true still admits a client with no handshake. A client that comes back
 *   holds another generation: it reloads (and has no undo history), and the
 *   edits it made meanwhile are handed off, never merged.
 * - `'edits-quiesced'`: nothing writes to the document from the moment the
 *   state was taken until every client has applied the returned `update`.
 *   The barrier stops every write path of every client (an editor that is
 *   not editable still writes on a programmatic `editor.update()`), and
 *   every update sent before it is received and integrated before the state
 *   is taken. Each client then clears every undo and redo stack (the
 *   binding's and the app's own `UndoManager`s) after applying `update`;
 *   applying it under an untracked origin is not a substitute. Every copy
 *   of the document must be one of the clients that acknowledged the
 *   barrier: any other copy at this incarnation (a closed tab's offline
 *   store, or a disconnected tab that edits later) is admitted when it
 *   reconnects and its text typed into a compacted run loses the run's
 *   value. When the caller cannot rule that out, it rotates the
 *   incarnation.
 */
export type YCompactEmptyRunsRegime = 'incarnation-rotated' | 'edits-quiesced';

/** @experimental The options of {@link compactYEmptyRuns}. */
export interface YCompactEmptyRunsOptions {
  /** The guarantee the caller gives (required). */
  readonly settled: YCompactEmptyRunsRegime;
  /** The top-level layout roots to compact. Default: `['lexical-y']`. */
  readonly roots?: readonly string[];
  /**
   * What the returned state garbage collects. Default: only the items this
   * call deletes; everything else the given state kept (deleted content of
   * a document stored with gc off, another root's history) is kept as it
   * was. `true`: everything deleted, as a client with gc on stores the
   * document. `false`: nothing, the deleted format items included (they
   * stop reading as live items, but keep their bytes).
   */
  readonly gc?: boolean;
}

/** @experimental What {@link compactYEmptyRuns} returns. */
export interface YCompactEmptyRunsResult {
  /**
   * The state to store: the given one (the same array) when nothing was
   * removed, otherwise the compacted document.
   */
  readonly state: Uint8Array;
  /**
   * With `'edits-quiesced'`: the deletions alone, for every client to
   * apply before it edits again (it inserts nothing, under no client id).
   * Null when nothing was removed, and always with
   * `'incarnation-rotated'`, where no client continues from the old state.
   * It does not carry the `gc` policy: a document that applies it collects
   * the deleted items by its own setting, so a relay with gc off that later
   * stores its live document keeps their bytes, unless it reloads from
   * `state` or collects them itself.
   */
  readonly update: Uint8Array | null;
  /** How many runs were removed (two format items each). */
  readonly runs: number;
  /**
   * `'incomplete'` when the state holds material that is not integrated
   * (a struct waiting for one it depends on, a pending delete, a skipped
   * range): what such material will put inside a run is not known yet, so
   * nothing is removed. Null otherwise.
   */
  readonly refused: 'incomplete' | null;
  /**
   * The named roots in which no run was deleted, in the order given, each
   * with why. Their deleted content is not kept by that: when the call
   * removes runs elsewhere, `gc: true` collects it in them too.
   */
  readonly skipped: readonly {
    readonly root: string;
    readonly reason: YCompactEmptyRunsSkipReason;
  }[];
}

/** The origin of the compaction's transaction. */
class EmptyRunsOrigin {}

/** Whether `doc` holds no skipped range and no pending material. */
function isWhole(doc: Doc): boolean {
  const store = doc.store;
  return (
    store.skips.isEmpty() &&
    store.pendingStructs === null &&
    store.pendingDs === null
  );
}

/**
 * @experimental Remove the eligible empty format runs from a stored
 * `@lexical/y` document: the two format items a comment, a suggestion, a
 * text format or any other value on text leaves behind once every character
 * between them is deleted. What Lexical reads from the document (the editor
 * state) is the same before and after, and every content id is kept. It is
 * not a promise about raw Yjs reads: a delta of the stored sequence no
 * longer lists the removed items, and a historical snapshot that showed
 * the run's text shows it without the run's value unless `gc` is `false`.
 *
 * Clients never do this themselves, because those two items are what gives
 * its value to text another writer puts between them: text typed into the
 * emptied run (an insert there writes no format item of its own, whether
 * the writer still saw the run's characters or already saw it empty), or
 * the characters themselves when their delete is undone. Removed first,
 * that text arrives without the value: a pending suggestion reads as
 * accepted text, a comment loses its anchor. So the caller names, in
 * `options.settled`, which guarantee it gives (see
 * {@link YCompactEmptyRunsRegime}); without one of them there is no safe
 * moment for a document any client may still have open. Throws a
 * `TypeError` when `settled` is neither.
 *
 * The call itself checks what a state can show:
 *
 * - a state with material that is not integrated is refused
 *   (`refused: 'incomplete'`);
 * - a named root is skipped (`skipped`) unless it records exactly the
 *   layout this release writes, with no malformed epoch and no feature
 *   requirement this release does not know;
 * - a nested root (a binding bound to a type inside the document) is never
 *   entered: it is another document with its own records;
 * - a run that is not empty in `state` is never touched.
 *
 * Nothing is written but deletions: no layout record, no epoch. The
 * document's generation (`getYGeneration`) is the same before and after for
 * the same incarnation.
 */
export function compactYEmptyRuns(
  state: Uint8Array,
  options: YCompactEmptyRunsOptions,
): YCompactEmptyRunsResult {
  const settled = options == null ? undefined : options.settled;
  if (settled !== 'incarnation-rotated' && settled !== 'edits-quiesced') {
    throw new TypeError(
      "@lexical/y: compactYEmptyRuns needs options.settled, 'incarnation-rotated' or 'edits-quiesced': the guarantee the caller gives that no client still edits from, or can undo into, the state before the compaction.",
    );
  }
  const unchanged = (
    refused: 'incomplete' | null,
    skipped: YCompactEmptyRunsResult['skipped'],
  ): YCompactEmptyRunsResult => ({
    refused,
    runs: 0,
    skipped,
    state,
    update: null,
  });
  // The store's pending material and skips are read below: the server
  // entry's part of the Yjs contract (as Server's createYDoc).
  assertSupportedMigrationYjs();
  // Loaded without garbage collection unless asked for: what the given
  // state kept stays as it was.
  const doc = createRawYDoc(state, {gc: options.gc === true});
  try {
    if (!isWhole(doc)) {
      return unchanged('incomplete', []);
    }
    const skipped: {root: string; reason: YCompactEmptyRunsSkipReason}[] = [];
    const pairs: [Item, Item][] = [];
    for (const name of new Set(options.roots ?? [DEFAULT_ROOT_NAME])) {
      const root = existingRoot(doc, name);
      const reason = root === null ? 'missing' : whyNotCompactable(root);
      if (root === null || reason !== null) {
        skipped.push({reason: reason ?? 'missing', root: name});
        continue;
      }
      for (const container of containersOf(root)) {
        for (const pair of emptyRunsIn(container)) {
          pairs.push(pair);
        }
      }
    }
    if (pairs.length === 0) {
      return unchanged(null, skipped);
    }
    if (options.gc === undefined) {
      // Collect what this transaction deletes, and nothing else.
      const removed = new Set<Item>(pairs.flat());
      doc.gcFilter = item => removed.has(item);
      doc.gc = true;
    }
    // The deletions-only update, for the clients that continue from the
    // state; with the incarnation rotated none does.
    let update: Uint8Array | null = null;
    const collect = (deletions: Uint8Array) => {
      update = deletions;
    };
    if (settled === 'edits-quiesced') {
      doc.on('update', collect);
    }
    // One transaction: the deletions of every root in one update.
    doc.transact(tr => {
      for (const [opener, end] of pairs) {
        opener.delete(tr);
        end.delete(tr);
      }
    }, new EmptyRunsOrigin());
    doc.off('update', collect);
    return {
      refused: null,
      runs: pairs.length,
      skipped,
      state: encodeStateAsUpdate(doc),
      update,
    };
  } finally {
    doc.destroy();
  }
}
