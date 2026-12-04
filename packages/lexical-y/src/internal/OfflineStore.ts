/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Local persistence for Yjs 14 documents (`@lexical/y/offline`): a document's
// updates in IndexedDB, by an app-chosen key and the epoch (generation) the
// document was made against. No provider for Yjs 14 exists (`y-indexeddb`
// imports Yjs 13), and none keys by epoch or reports quota and corruption, so
// this one is written here on IndexedDB alone, with `@y/y` used only to merge
// updates.
//
// A slot (key, epoch) holds rows of two kinds:
//
// - `base`: a state the server is known to hold (written by `confirm`);
// - `since`: every update the document made or received after it.
//
// The document is their merge; what the server may lack is in `since`. Rows
// are keyed `[key, epoch, kind, writer, n]` with a random `writer` per slot
// handle, so two tabs on one key never overwrite each other. A handle only
// replaces rows it owns (the ones it loaded or wrote, all of which its
// document holds): another tab's rows stay until that tab, or a later load,
// replaces them.

import {applyUpdate, Doc, mergeUpdates} from '@y/y';

import {Sha256} from './RecordHash';

/**
 * @experimental The defaults of the optional fields of `@lexical/y/offline`,
 * by name, so code can say which it relies on.
 */
export const Y_OFFLINE_DEFAULTS: {
  readonly databaseName: string;
  readonly compactAfter: number;
  readonly openTimeout: number;
} = /* @__PURE__ */ Object.freeze({
  /** `since` rows a slot handle writes before it compacts them into one. */
  compactAfter: 64,
  databaseName: 'lexical-y-offline',
  /** Milliseconds openYOfflineStore waits for the database to open. */
  openTimeout: 10000,
});

/** @experimental What failed (see {@link YOfflineError}). */
export type YOfflineErrorCode =
  /** There is no IndexedDB here (a private window, Node without a fake). */
  | 'unavailable'
  /** Another tab holds an older version of the database open. */
  | 'blocked'
  /** The browser refused the write: the origin's storage quota is full. */
  | 'quota'
  /** A stored row is not what this module wrote, or does not decode. */
  | 'corrupt'
  /** The store was closed (`store.close()`, or the database was deleted). */
  | 'closed'
  /**
   * The write would pass one of the store's `limits` (see `limit`): it was
   * refused, and nothing was evicted.
   */
  | 'limit'
  /**
   * A stored row was written by a newer release of this module (a later
   * row format). Nothing is wrong with it: keep it, and update the app.
   */
  | 'newer'
  /** Any other IndexedDB failure; `cause` holds it. */
  | 'failed';

/** @experimental What every {@link YOfflineError} carries. */
interface YOfflineErrorBase {
  /** What happened and what the app can do about it. */
  readonly message: string;
  /** The underlying error, when there is one. */
  readonly cause?: unknown;
}

/**
 * @experimental A failure of the local store. Nothing here throws for a
 * storage failure: every call returns a {@link YOfflineResult}, and
 * `message` says what to do. A union by `code` (and `where`, for
 * `'corrupt'`): narrow on it to reach the fields that code carries, such as
 * the readable rows of a corrupt slot (`salvage`), which the app offers the
 * user before it clears the slot.
 */
export type YOfflineError =
  /** Rows of a slot are not readable (see {@link YOfflineSlot.load}). */
  | (YOfflineErrorBase & {
      readonly code: 'corrupt';
      readonly where: 'slot';
      /** The slot's epoch (null: the never-synced slot), for `store.clear`. */
      readonly epoch: string | null;
      /** What the readable rows hold: offer it before clearing the slot. */
      readonly salvage: YOfflineSalvage;
    })
  /** Stored captures are not readable (see {@link YOfflineStore.captures}). */
  | (YOfflineErrorBase & {
      readonly code: 'corrupt';
      readonly where: 'captures';
      /** How many: `store.clear(key, {slots: 'none', captures: 'unreadable'})` drops them. */
      readonly unreadable: number;
    })
  /** Rows a newer release wrote: keep them, and reload to update the tab. */
  | (YOfflineErrorBase & {
      readonly code: 'newer';
      /** The slot's epoch (null: the never-synced slot). */
      readonly epoch: string | null;
    })
  /** A write refused by the store's `limits` (nothing was evicted). */
  | (YOfflineErrorBase & {
      readonly code: 'limit';
      /** Which limit (see {@link YOfflineLimits}). */
      readonly limit: 'keys' | 'bytes';
    })
  | (YOfflineErrorBase & {
      readonly code: 'unavailable' | 'blocked' | 'quota' | 'closed' | 'failed';
    });

/**
 * @experimental Caps a store keeps by refusing writes (`'limit'`), never by
 * evicting: what is stored stays until the app clears it.
 */
export interface YOfflineLimits {
  /** Most keys stored per group (a new key past it is refused). */
  readonly keys?: number;
  /**
   * Most bytes stored per key: its rows' updates and its captures' states
   * and bases (a capture's JSON and text are not counted). Each connection
   * counts what it last read of the key plus what it wrote since; another
   * tab's writes count from its next read (a compaction, a confirmation, a
   * capture), so tabs writing at once can pass it by what they wrote since.
   */
  readonly bytesPerKey?: number;
  /**
   * The group a key counts in for `keys`, e.g. its viewer for keys
   * `viewer|doc`: `key => key.split('|')[0]`. Default: one group.
   */
  readonly group?: (key: string) => string;
}

/** @experimental What a corrupt slot still holds (see {@link YOfflineError}). */
export interface YOfflineSalvage {
  /** The merge of every readable row, or null when none is. */
  readonly state: Uint8Array | null;
  readonly readableRows: number;
  readonly unreadableRows: number;
}

/** @experimental A value, or the error that kept it from being made. */
export type YOfflineResult<T> =
  | {readonly ok: true; readonly value: T}
  | {readonly ok: false; readonly error: YOfflineError};

/** @experimental What a slot holds (see {@link YOfflineSlot.load}). */
export interface YOfflineStored {
  /** The whole document: `base` and `since` merged (a Yjs update). */
  readonly state: Uint8Array;
  /** The state the server is known to hold, or null when none was confirmed. */
  readonly base: Uint8Array | null;
  /** Whether updates were stored after `base`: the server may lack them. */
  readonly hasUnsyncedEdits: boolean;
  /**
   * When the server was known to hold `base` (Unix ms): the session's
   * `markSynced()` that made it, as passed to `confirm`. Null or absent
   * when unknown (a store of your own may leave it out).
   */
  readonly baseAt?: number | null;
}

/** @experimental One slot of a key (see {@link YOfflineStore.slots}). */
export interface YOfflineSlotInfo {
  readonly key: string;
  /** The epoch the slot's document was made against; null: never synced. */
  readonly epoch: string | null;
  /** When its newest row was written (Unix ms). */
  readonly updatedAt: number;
  readonly hasUnsyncedEdits: boolean;
  readonly rows: number;
}

/**
 * @experimental A frozen copy of a client's document that did not sync,
 * with the base it was made against: what the Offline edits panel shows.
 */
export interface YOfflineCapture {
  /** Unique per key. */
  readonly id: string;
  readonly key: string;
  /** The epoch the edits were made against; null: never synced. */
  readonly epoch: string | null;
  readonly reason: 'stale' | 'legacy' | 'expired';
  /** When it was captured (Unix ms). */
  readonly capturedAt: number;
  /**
   * When the base (the document the edits were made against) was last
   * known to be on the server (Unix ms): how old the copy the edits were
   * made on is. Null or absent when unknown (a capture of an earlier
   * release, or a store of your own); see `autoReplay`'s `maxBaseAge`.
   */
  readonly baseAt?: number | null;
  /** The whole document as the client held it (a Yjs update). */
  readonly state: Uint8Array;
  /**
   * The editor's content as Lexical JSON (`freeze()`'s), or null for a
   * capture made from storage alone (a tab that closed before it could
   * freeze).
   */
  readonly json: unknown | null;
  /** The plain text of the editor, for Copy; null as `json` is. */
  readonly text: string | null;
  /**
   * Whether the editor held edits the document did not (`freeze()`'s
   * `differs`): the report then reads `json`, else `state`.
   */
  readonly differs: boolean;
  /** The document the edits were made against, or null when unknown. */
  readonly base: Uint8Array | null;
  /** Set once a replay stage took the capture (see claimCapture). */
  readonly claimed: boolean;
  /**
   * When the capture was claimed (Unix ms): set by `claimCapture` of the
   * store of `openYOfflineStore`. A claim that is old and never resolved
   * was made by a tab that is gone (see `recoverYOfflineEdits`).
   */
  readonly claimedAt?: number;
  /**
   * The ids the first blocks the claimant writes for the leftovers get,
   * chosen before it writes (`recoverYOfflineEdits`, with block ids). A
   * retake whose document holds any of them holds the write, and resolves
   * the capture instead of writing it again.
   */
  readonly claimedWrite?: {readonly ids: readonly string[]};
  /**
   * Set once a recovery wrote everything of the capture into the document
   * (`recoverYOfflineEdits` with `leftovers: {wrap}`): when (Unix ms), and
   * the new ids of the top-level blocks written for the blocks that could
   * not be replayed. Nothing of a resolved capture is left to show; it is
   * deleted once the server holds the document.
   */
  readonly resolved?: {
    readonly at: number;
    readonly inserted: readonly string[];
    /**
     * The state vector of the document right after it was written: a
     * recovery on another document deletes the capture only once that
     * document holds this write, and takes it again when it still does not
     * a minute later (the tab that wrote it closed before it synced).
     */
    readonly vector: Uint8Array;
  };
}

/** @experimental One (key, epoch) of a {@link YOfflineStore}. */
export interface YOfflineSlot {
  readonly key: string;
  /** Changes with {@link YOfflineSlot.adopt}. */
  readonly epoch: string | null;
  /**
   * Read the slot: null when it holds nothing. The rows read become this
   * handle's (create the document from `state`, so it holds them). With
   * `{writers: 'gone'}`, only rows whose writer is gone (no live tab holds
   * them): what recovery captures, leaving a live tab's rows to that tab.
   * Without Web Locks (`locks: null`) that is every row.
   */
  load(options?: {
    readonly writers?: 'all' | 'gone';
  }): Promise<YOfflineResult<YOfflineStored | null>>;
  /** Store one update the document made or received. */
  append(update: Uint8Array): Promise<YOfflineResult<void>>;
  /**
   * The server holds `state` (the whole document, which holds every row of
   * this handle): it becomes the base and this handle's rows are removed.
   * `confirmedAt`: when the server was known to hold it (Unix ms), which
   * `load` returns as `baseAt`; null or absent when unknown.
   */
  confirm(
    state: Uint8Array,
    confirmedAt?: number | null,
  ): Promise<YOfflineResult<void>>;
  /**
   * Replace this handle's `since` rows by one: `since` when given (what the
   * document holds beyond the base), else their merge.
   */
  compact(since?: Uint8Array): Promise<YOfflineResult<void>>;
  /**
   * Delete this handle's rows (the ones it loaded or wrote), and no other:
   * for a document that was captured, whose rows another tab at the same
   * epoch may still be adding to.
   */
  discard(): Promise<YOfflineResult<void>>;
  /**
   * Delete only the rows this handle wrote; the rows it loaded stay. What a
   * moved epoch does when the only unsynced edits the page loaded are a
   * live tab's (`YOfflineLoaded.unsyncedInLiveTabs`) and the page made none:
   * nothing is captured, and the rows that tab's recovery builds on (a base
   * row of a gone writer) are kept. Optional for stores of your own (the
   * session falls back to `discard()`).
   */
  discardWritten?(): Promise<YOfflineResult<void>>;
  /**
   * In one transaction: put `capture` (when not null) and delete the rows
   * `discard()` would, the capture checked against `limits` with those rows
   * already counted as removed. What a moved epoch does with a frozen
   * document. Optional for stores of your own (the session falls back to
   * `putCapture` then `discard`).
   */
  moveIntoCapture?(
    capture: YOfflineCapture | null,
  ): Promise<YOfflineResult<void>>;
  /** `since` rows this handle wrote since it last compacted or confirmed. */
  readonly rowsSinceCompaction: number;
  /**
   * Release the handle's writer lock (see `locks`): its rows become another
   * handle's to replace. Call it when the document is closed; a closed tab
   * releases it on its own.
   */
  close(): void;
  /**
   * Move a slot that never synced (`epoch` null) to the epoch the server
   * gave it: this handle's rows, and those it loaded whose writer is gone.
   * A live tab's rows stay for that tab to move.
   */
  adopt(epoch: string): Promise<YOfflineResult<void>>;
}

/**
 * @experimental What {@link YOfflineStore.clear} deletes for a key. Slots
 * hold the document and its unsynced edits; captures hold edits that did
 * not sync, for the Offline edits panel.
 * - `slots`: `{epoch}` one slot (null names the never-synced slot), `'all'`
 *   every slot of the key (every epoch's, every tab's: unsynced edits
 *   included), `'none'` no slot.
 * - `captures`: `'all'`, `'unreadable'` (only captures this release cannot
 *   read, what a `'corrupt'` error with `where: 'captures'` names) or
 *   `'none'`.
 */
export interface YOfflineClear {
  readonly slots: {readonly epoch: string | null} | 'all' | 'none';
  readonly captures: 'all' | 'unreadable' | 'none';
}

/** @experimental The local store (see {@link openYOfflineStore}). */
export interface YOfflineStore {
  /** A handle on one slot; nothing is read or written until it is used. */
  slot(key: string, epoch: string | null): YOfflineSlot;
  /** The slots stored for `key`, newest first. */
  slots(key: string): Promise<YOfflineResult<YOfflineSlotInfo[]>>;
  /** The captures stored for `key`, oldest first. */
  captures(key: string): Promise<YOfflineResult<YOfflineCapture[]>>;
  putCapture(capture: YOfflineCapture): Promise<YOfflineResult<void>>;
  /**
   * Mark a capture as taken by a replay: true for the one caller that gets
   * it (a second tab, or a second call, gets false), so a capture is
   * replayed automatically at most once. Set `claimedAt` to the time with
   * it, so a claim whose tab closed before it wrote the capture can be told
   * from one being written now (without it, such a claim counts as old).
   *
   * With `retake`, take a capture already claimed instead, only if its
   * `claimedAt` is still the one given (null: none), in the same atomic
   * step: set a new `claimedAt` and remove `resolved`. Of two tabs taking
   * the same old claim again, one gets true.
   */
  claimCapture(
    key: string,
    id: string,
    options?: {readonly retake?: {readonly claimedAt: number | null}},
  ): Promise<YOfflineResult<boolean>>;
  deleteCapture(key: string, id: string): Promise<YOfflineResult<void>>;
  /**
   * Delete what is stored for `key`: both choices are required, so a call
   * names what it deletes (see {@link YOfflineClear}).
   */
  clear(key: string, what: YOfflineClear): Promise<YOfflineResult<void>>;
  /**
   * In one transaction: read the rows of slot (key, epoch) whose writer is
   * gone, and when any is past the base, put the capture `build` makes of
   * them, and delete them. Two tabs that call it at once make one capture:
   * the second finds no rows. Resolves to the capture, or null when there
   * was nothing past the base (the rows are deleted either way). Rows it
   * cannot read stay, and the result is `'corrupt'` or `'newer'` with the
   * slot's epoch. Optional for stores of your own (recovery falls back to
   * `load`, `putCapture`, `discard`).
   */
  captureSlot?(
    key: string,
    epoch: string | null,
    build: (stored: YOfflineStored) => YOfflineCapture,
  ): Promise<YOfflineResult<YOfflineCapture | null>>;
  /** Every key that holds a slot or a capture (for clearing by owner). */
  keys(): Promise<YOfflineResult<string[]>>;
  /** Close the database: later calls return `'closed'`. */
  close(): void;
}

/** @experimental Options of {@link openYOfflineStore}. */
export interface YOfflineStoreOptions {
  /**
   * The IndexedDB to use. Required, so every caller decides: pass
   * `{indexedDB, IDBKeyRange}` from `globalThis` in a browser, or a fake's
   * in Node (the store works without a DOM).
   */
  readonly idb: {
    readonly indexedDB: IDBFactory | undefined;
    readonly IDBKeyRange: typeof IDBKeyRange | undefined;
  };
  /**
   * The database's name: one per app.
   * @defaultValue `Y_OFFLINE_DEFAULTS.databaseName`
   */
  readonly databaseName?: string;
  /** The clock, for tests. @defaultValue `Date.now` */
  readonly now?: () => number;
  /**
   * Milliseconds to wait for the database to open before answering
   * `'unavailable'` (some browsers never answer an open in some states).
   * A connection that opens later is closed.
   * @defaultValue `Y_OFFLINE_DEFAULTS.openTimeout`
   */
  readonly openTimeout?: number;
  /** Caps kept by refusing writes, never by evicting. Default: none. */
  readonly limits?: YOfflineLimits;
  /**
   * The Web Locks the store tells live tabs by: each writing handle holds a
   * lock, and no handle removes rows a live handle wrote (they may be what
   * that tab's later rows build on). Rows of a handle that is gone (a
   * closed tab, an earlier page load) are replaced by the next handle that
   * loads them. Null: every other handle counts as live, so rows of earlier
   * page loads are kept until the app clears them.
   * @defaultValue `navigator.locks`, where there is one, else null
   */
  readonly locks?: YOfflineLocks | null;
}

/** @experimental The part of the Web Locks API the store uses. */
export interface YOfflineLocks {
  request(
    name: string,
    callback: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown>;
  query(): Promise<{readonly held?: readonly {readonly name?: string}[]}>;
}

/** Wraps a request callback so that what it throws fails the transaction. */
type Guard = (fn: () => void) => () => void;

const UPDATES = 'updates';
const CAPTURES = 'captures';
const DB_VERSION = 1;
const ROW_VERSION = 1;

type RowKind = 'b' | 's';
/** `[key, epoch (0 for null), kind, writer, n]`. */
type RowKey = [string, string | 0, RowKind, string, number];

interface Row {
  readonly v: number;
  /** The update. */
  readonly u: Uint8Array;
  /** FNV-1a of `u`: a row cut short or changed does not read as an update. */
  readonly h: number;
  /** When it was written (Unix ms). */
  readonly t: number;
  /**
   * A base row only: when the server was known to hold it (Unix ms), as
   * `confirm` was told; absent when unknown. Not `t`: a base is stored
   * again later (on the first edit after a sync with `persist` of unsynced
   * edits only, or when a clean document is loaded) without a new sync.
   */
  readonly c?: number;
}

const ok = <T>(value: T): YOfflineResult<T> => ({ok: true, value});
const fail = <T>(error: YOfflineError): YOfflineResult<T> => ({
  error,
  ok: false,
});
const DONE: YOfflineResult<void> = /* @__PURE__ */ ok(undefined);

/**
 * Deterministic capture id attached by `Store.captureSlot` to the
 * `YOfflineStored` passed to its `build` callback, so `recoverYOfflineEdits`
 * names the same persisted source rows the same way `Slot.moveIntoCapture`
 * does, without changing public types.
 */
const CAPTURE_SLOT_SOURCE_ID = /* @__PURE__ */ new WeakMap<
  YOfflineStored,
  string
>();

/**
 * Own-enumerable symbols carry internal store coordination on capture objects
 * so both `Proxy` wrappers and shallow-copying wrappers (`{...c}`) preserve
 * them, while `toStoredCapture` strips them before writing to IndexedDB.
 */
const SOURCE_MOVE_SYM = /* @__PURE__ */ Symbol('lexical-y-offline-source-move');
const INSERT_IF_ABSENT_SYM = /* @__PURE__ */ Symbol(
  'lexical-y-offline-insert-if-absent',
);
const EXISTING_CAPTURE_UPDATE_SYM = /* @__PURE__ */ Symbol(
  'lexical-y-offline-existing-capture-update',
);

export interface SourceMoveMeta {
  readonly onlyIfSourcePresent: boolean;
  /** Stored capture when written (possibly rebuilt for partial overlap), or null when skipped. */
  storedCapture?: YOfflineCapture | null;
}

export interface InsertIfAbsentToken {
  inserted: boolean;
}

export interface ExistingCaptureUpdate {
  applied: boolean;
}

type TaggedCapture = YOfflineCapture & {
  [SOURCE_MOVE_SYM]?: SourceMoveMeta;
  [INSERT_IF_ABSENT_SYM]?: InsertIfAbsentToken;
  [EXISTING_CAPTURE_UPDATE_SYM]?: ExistingCaptureUpdate;
};

function integratesCleanly(state: Uint8Array): boolean {
  const scratch = new Doc();
  try {
    applyUpdate(scratch, state);
    return (
      scratch.store.pendingStructs === null && scratch.store.pendingDs === null
    );
  } catch {
    return false;
  } finally {
    scratch.destroy();
  }
}

function toStoredCapture(
  capture: YOfflineCapture,
  id: string = capture.id,
): YOfflineCapture {
  const clean: Record<string, unknown> = {};
  for (const k of Object.keys(capture)) {
    clean[k] = (capture as unknown as Record<string, unknown>)[k];
  }
  clean.id = id;
  clean.base = capture.base === null ? null : exact(capture.base);
  clean.state = exact(capture.state);
  return clean as unknown as YOfflineCapture;
}

export function sourceIdOf(stored: YOfflineStored): string | undefined {
  return CAPTURE_SLOT_SOURCE_ID.get(stored);
}

export function markSourceMove(
  capture: YOfflineCapture,
  onlyIfSourcePresent: boolean,
): {readonly capture: YOfflineCapture; readonly meta: SourceMoveMeta} {
  const meta: SourceMoveMeta = {onlyIfSourcePresent};
  const tagged: TaggedCapture = {...capture, [SOURCE_MOVE_SYM]: meta};
  return {capture: tagged, meta};
}

export function markInsertIfAbsent(capture: YOfflineCapture): {
  readonly capture: YOfflineCapture;
  readonly token: InsertIfAbsentToken;
} {
  const token: InsertIfAbsentToken = {inserted: true};
  const tagged: TaggedCapture = {...capture, [INSERT_IF_ABSENT_SYM]: token};
  return {capture: tagged, token};
}

export function markExistingCaptureUpdate(capture: YOfflineCapture): {
  readonly capture: YOfflineCapture;
  readonly token: ExistingCaptureUpdate;
} {
  const token: ExistingCaptureUpdate = {applied: true};
  const tagged: TaggedCapture = {
    ...capture,
    [EXISTING_CAPTURE_UPDATE_SYM]: token,
  };
  return {capture: tagged, token};
}

function feedString(hash: Sha256, value: string): void {
  const bytes = new TextEncoder().encode(value);
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, bytes.length);
  hash.update(len).update(bytes);
}

function feedBytes(hash: Sha256, bytes: Uint8Array | null): void {
  if (bytes === null) {
    hash.update(new Uint8Array([0]));
    return;
  }
  const header = new Uint8Array(5);
  header[0] = 1;
  new DataView(header.buffer).setUint32(1, bytes.length);
  hash.update(header).update(bytes);
}

/**
 * Deterministic capture id derived from the exact persisted slot rows being
 * consumed (`key`, `epoch`, and each unsynced row's writer, sequence number
 * and FNV-1a checksum): two tabs restoring the same closed writer compute the
 * same id, while two distinct writers (different random writer ids) never
 * collide even for identical edits or deletions.
 */
function sourceCaptureId(
  key: string,
  epoch: string | null,
  sinceRows: readonly [RowKey, number][],
): string {
  const hash = new Sha256();
  feedString(hash, 'lexical-y-offline-source-v1');
  feedString(hash, key);
  feedString(hash, epoch === null ? '' : `e:${epoch}`);
  const sorted = [...sinceRows].sort(([a], [b]) =>
    a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : a[4] - b[4],
  );
  for (const [rowKey, h] of sorted) {
    feedString(hash, rowKey[3]);
    feedString(hash, String(rowKey[4]));
    feedString(hash, String(h));
  }
  return `src-${hash.hex().slice(0, 32)}`;
}

/**
 * Deterministic fallback capture id for stores that do not expose internal
 * row identity (`captureSlot` / `moveIntoCapture` absent): covers key, epoch,
 * full CRDT state (including deletions) and base.
 */
export function contentCaptureId(
  key: string,
  epoch: string | null,
  state: Uint8Array,
  base: Uint8Array | null,
): string {
  const hash = new Sha256();
  feedString(hash, 'lexical-y-offline-content-v1');
  feedString(hash, key);
  feedString(hash, epoch === null ? '' : `e:${epoch}`);
  feedBytes(hash, state);
  feedBytes(hash, base);
  return `src-${hash.hex().slice(0, 32)}`;
}

function checksum(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A Uint8Array of any realm: a value read back from IndexedDB in an iframe,
 * or under a test runner's VM, is not `instanceof` this realm's.
 */
function isBytes(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) &&
    Object.prototype.toString.call(value) === '[object Uint8Array]'
  );
}

/**
 * `bytes` with a buffer of its own size: IndexedDB stores a view's whole
 * buffer, and an update can be a short view of an encoder's long one.
 */
function exact(bytes: Uint8Array): Uint8Array {
  return bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
}

function isRow(value: unknown): value is Row {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const row = value as Partial<Row>;
  return (
    row.v === ROW_VERSION &&
    isBytes(row.u) &&
    row.u.length > 0 &&
    typeof row.t === 'number' &&
    (row.c === undefined || typeof row.c === 'number') &&
    row.h === checksum(row.u)
  );
}

/** A row a later release wrote (a newer row format): kept, never read. */
function isNewerRow(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as {v?: unknown}).v === 'number' &&
    (value as {v: number}).v > ROW_VERSION
  );
}

function merge(updates: readonly Uint8Array[]): Uint8Array | null {
  return updates.length === 0
    ? null
    : updates.length === 1
      ? updates[0]
      : mergeUpdates(updates as Parameters<typeof mergeUpdates>[0]);
}

const epochKey = (epoch: string | null): string | 0 =>
  epoch === null ? 0 : epoch;
const epochOf = (key: string | 0): string | null => (key === 0 ? null : key);

function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error
    ? String((error as {name: unknown}).name)
    : '';
}

/** A typed refusal (a limit, a row it cannot read), thrown to abort a transaction. */
class Refused {
  constructor(readonly error: YOfflineError) {}
}

/** The typed error of an IndexedDB failure. */
function storageError(cause: unknown, doing: string): YOfflineError {
  if (cause instanceof Refused) {
    return cause.error;
  }
  const name = errorName(cause);
  if (name === 'QuotaExceededError') {
    return {
      cause,
      code: 'quota',
      message: `@lexical/y/offline: the browser's storage quota is full, so ${doing} was not stored. The edits are still in the page: tell the user they are not saved on this device, free space (store.clear(key, {slots: 'all', captures: 'all'}) for documents no longer needed) and the next write retries.`,
    };
  }
  if (name === 'InvalidStateError' || name === 'TransactionInactiveError') {
    return {
      cause,
      code: 'closed',
      message: `@lexical/y/offline: the store is closed, so ${doing} did not run; open a new one with openYOfflineStore().`,
    };
  }
  return {
    cause,
    code: 'failed',
    message: `@lexical/y/offline: IndexedDB failed while ${doing} (${
      name || String(cause)
    }); the edits are still in the page. Retry, or tell the user they are not saved on this device.`,
  };
}

class Store implements YOfflineStore {
  private closed = false;
  /**
   * Bytes stored per key, as this store last read them plus what it wrote
   * since (only with `limits.bytesPerKey`, so an append reads nothing). A
   * write that removes rows forgets the key: the next write reads it again.
   */
  private readonly sizes = new Map<string, number>();
  constructor(
    private readonly db: IDBDatabase,
    private readonly range: typeof IDBKeyRange,
    readonly now: () => number,
    private readonly limits: YOfflineLimits | null,
    private readonly locks: YOfflineLocks | null,
    private readonly name: string,
  ) {
    // Another tab upgrades or deletes the database: let it.
    db.onversionchange = () => this.close();
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
      for (const release of this.held) {
        release();
      }
      this.held.clear();
    }
  }

  /** Releases of the writer locks this store's handles hold. */
  private readonly held = new Set<() => void>();

  private lockName(writer: string): string {
    return `lexical-y-offline:${this.name}:${writer}`;
  }

  /**
   * Hold `writer`'s lock: resolves once it is held (a row of a writer only
   * exists while its lock is held, or after its handle is gone). Returns
   * its release.
   */
  async hold(writer: string): Promise<() => void> {
    const locks = this.locks;
    if (locks === null) {
      return () => {};
    }
    let release = () => {};
    await new Promise<void>(granted => {
      void locks.request(this.lockName(writer), () => {
        granted();
        return new Promise<void>(done => {
          release = () => {
            this.held.delete(release);
            done();
          };
          this.held.add(release);
        });
      });
    });
    return release;
  }

  /** The writers whose handles are live, or null when that is unknown. */
  async liveWriters(): Promise<ReadonlySet<string> | null> {
    if (this.locks === null) {
      return null;
    }
    const prefix = this.lockName('');
    const {held = []} = await this.locks.query();
    const live = new Set<string>();
    for (const lock of held) {
      if (typeof lock.name === 'string' && lock.name.startsWith(prefix)) {
        live.add(lock.name.slice(prefix.length));
      }
    }
    return live;
  }

  /** Every key that starts with `prefix` (arrays sort after every string and number). */
  prefix(prefix: readonly (string | number)[]): IDBKeyRange {
    return this.range.bound(prefix, [...prefix, []]);
  }

  /**
   * One transaction: `work` issues its requests (more from their callbacks)
   * and the result is what it left in `out` once the transaction commits.
   */
  run<T>(
    stores: string[],
    mode: IDBTransactionMode,
    doing: string,
    work: (tx: IDBTransaction, out: {value: T}, guard: Guard) => void,
    initial: T,
  ): Promise<YOfflineResult<T>> {
    if (this.closed) {
      return Promise.resolve(
        fail(storageError({name: 'InvalidStateError'}, doing)),
      );
    }
    return new Promise(resolve => {
      const out = {value: initial};
      let tx: IDBTransaction;
      try {
        tx = this.db.transaction(stores, mode);
      } catch (error) {
        resolve(fail(storageError(error, doing)));
        return;
      }
      let failure: unknown = null;
      tx.oncomplete = () => resolve(ok(out.value));
      tx.onabort = () =>
        resolve(fail(storageError(failure ?? tx.error, doing)));
      tx.onerror = event => {
        // The request's error (a quota failure arrives here, or as the
        // transaction's own error on abort).
        const target = event.target as IDBRequest | null;
        failure = failure ?? (target === null ? null : target.error);
      };
      const abort = (error: unknown) => {
        failure = failure ?? error;
        try {
          tx.abort();
        } catch {
          resolve(fail(storageError(error, doing)));
        }
      };
      // A request callback that throws would abort the transaction with no
      // error to report (and throw at the window): it is reported instead.
      const guard: Guard = fn => () => {
        try {
          fn();
        } catch (error) {
          abort(error);
        }
      };
      try {
        work(tx, out, guard);
      } catch (error) {
        abort(error);
      }
    });
  }

  slot(key: string, epoch: string | null): YOfflineSlot {
    requireKey(key);
    requireEpoch(epoch);
    return new Slot(this, key, epoch);
  }

  keys(): Promise<YOfflineResult<string[]>> {
    return this.run<string[]>(
      [UPDATES, CAPTURES],
      'readonly',
      'listing the keys',
      (tx, out, guard) => {
        const keys = new Set<string>();
        const updates = tx.objectStore(UPDATES).getAllKeys();
        updates.onsuccess = guard(() => {
          for (const k of updates.result as RowKey[]) {
            keys.add(k[0]);
          }
          const captures = tx.objectStore(CAPTURES).getAllKeys();
          captures.onsuccess = guard(() => {
            for (const k of captures.result as [string, string][]) {
              keys.add(k[0]);
            }
            out.value = [...keys].sort();
          });
        });
      },
      [],
    );
  }

  async captureSlot(
    key: string,
    epoch: string | null,
    build: (stored: YOfflineStored) => YOfflineCapture,
  ): Promise<YOfflineResult<YOfflineCapture | null>> {
    requireKey(key);
    requireEpoch(epoch);
    const live = await this.liveWriters();
    this.forget(key);
    return this.run<YOfflineCapture | null>(
      [UPDATES, CAPTURES],
      'readwrite',
      'capturing a stored document',
      (tx, out, guard) => {
        readRows(tx, this.prefix([key, epochKey(epoch)]), guard, all => {
          const rows = all.filter(
            ([rowKey]) => live === null || !live.has(rowKey[3]),
          );
          if (rows.length === 0) {
            return;
          }
          const base: Uint8Array[] = [];
          const since: Uint8Array[] = [];
          const sinceRows: [RowKey, number][] = [];
          let baseAt: number | null = null;
          let newer = 0;
          let unreadable = 0;
          for (const [rowKey, value] of rows) {
            if (isRow(value)) {
              if (rowKey[2] === 'b') {
                base.push(value.u);
                if (value.c !== undefined) {
                  baseAt = Math.max(baseAt ?? 0, value.c);
                }
              } else {
                since.push(value.u);
                sinceRows.push([rowKey, value.h]);
              }
            } else if (isNewerRow(value)) {
              newer++;
            } else {
              unreadable++;
            }
          }
          if (newer > 0 || unreadable > 0) {
            throw new Refused(
              unreadable > 0
                ? {
                    code: 'corrupt',
                    epoch,
                    message: `@lexical/y/offline: ${unreadable} stored rows of '${key}' at epoch ${String(
                      epoch,
                    )} are not readable, so they were not captured and were kept. Offer the user error.salvage.state if it is not null (createYDoc(state) reads it), then store.clear(key, {slots: {epoch: error.epoch}, captures: 'none'}).`,
                    // Every readable row of the slot, a live tab's too: the
                    // clear the message names removes them all.
                    salvage: salvageOfRows(all),
                    where: 'slot',
                  }
                : {
                    code: 'newer',
                    epoch,
                    message: `@lexical/y/offline: stored rows of '${key}' at epoch ${String(
                      epoch,
                    )} were written by a newer release of the app; they were kept. Reload to update this tab.`,
                  },
            );
          }
          const removing = new Set(
            rows.map(([rowKey]) => JSON.stringify(rowKey)),
          );
          const remove = () => {
            this.forget(key);
            const store = tx.objectStore(UPDATES);
            for (const [rowKey] of rows) {
              store.delete(rowKey);
            }
          };
          if (since.length === 0) {
            remove();
            return;
          }
          const stored: YOfflineStored = {
            base: merge(base),
            baseAt,
            hasUnsyncedEdits: true,
            state: merge([...base, ...since]) as Uint8Array,
          };
          CAPTURE_SLOT_SOURCE_ID.set(
            stored,
            sourceCaptureId(key, epoch, sinceRows),
          );
          const capture = build(stored);
          const capturesStore = tx.objectStore(CAPTURES);
          const existingReq = capturesStore.get([capture.key, capture.id]);
          existingReq.onsuccess = guard(() => {
            if (isCapture(existingReq.result)) {
              // Already stored under this id (e.g. locks: null where a
              // restored session already captured the same rows): remove the
              // stale slot rows and leave the existing capture (and its
              // claim/resolution) untouched.
              remove();
              return;
            }
            this.withinLimits(
              tx,
              guard,
              key,
              captureBytes(capture),
              removing,
              () => {
                remove();
                capturesStore.put(toStoredCapture(capture), [
                  capture.key,
                  capture.id,
                ]);
                out.value = capture;
              },
              capture.id,
            );
          });
        });
      },
      null,
    ).then(result => {
      if (result.ok) {
        this.forget(key);
      }
      return result;
    });
  }

  /**
   * The object stores a write needs: with limits, both (the check reads
   * the key's rows and captures).
   */
  stores(store: string): string[] {
    return this.limits === null ? [store] : [UPDATES, CAPTURES];
  }

  /** The store forgets what it knew of `key`'s size (rows were removed). */
  forget(key: string): void {
    this.sizes.delete(key);
  }

  /**
   * Inside a write transaction, before it writes `adding` bytes for `key`
   * (and removes the rows `removing`, whose bytes then do not count): run
   * `then`, or abort with `'limit'` when the write would pass a limit.
   * Reads nothing without limits, nor for an append whose key's size is
   * known.
   */
  withinLimits(
    tx: IDBTransaction,
    guard: Guard,
    key: string,
    adding: number,
    removing: ReadonlySet<string> | null,
    then: () => void,
    replacingCapture: string | null = null,
  ): void {
    const limits = this.limits;
    if (limits === null) {
      then();
      return;
    }
    const known = this.sizes.get(key);
    if (removing === null && known !== undefined) {
      this.check(key, known + adding, false, limits);
      this.sizes.set(key, known + adding);
      then();
      return;
    }
    // Read the key's rows and captures (a first write, or one that removes).
    readRows(tx, this.prefix([key]), guard, rows => {
      const captures = tx.objectStore(CAPTURES).getAll(this.prefix([key]));
      captures.onsuccess = guard(() => {
        let bytes = 0;
        for (const [rowKey, value] of rows) {
          if (
            (removing === null || !removing.has(JSON.stringify(rowKey))) &&
            isRow(value)
          ) {
            bytes += value.u.byteLength;
          }
        }
        for (const capture of captures.result as unknown[]) {
          // A capture put again under its id replaces itself.
          if (
            replacingCapture === null ||
            (capture as {id?: unknown}).id !== replacingCapture
          ) {
            bytes += captureBytes(capture);
          }
        }
        const isNew = rows.length === 0 && captures.result.length === 0;
        const finish = () => {
          this.check(key, bytes + adding, false, limits);
          this.sizes.set(key, bytes + adding);
          then();
        };
        if (!isNew || limits.keys === undefined) {
          finish();
          return;
        }
        // A new key: count its group's keys.
        const group = limits.group ?? (() => '');
        const mine = group(key);
        const updates = tx.objectStore(UPDATES).getAllKeys();
        updates.onsuccess = guard(() => {
          const all = tx.objectStore(CAPTURES).getAllKeys();
          all.onsuccess = guard(() => {
            const keys = new Set<string>();
            for (const k of updates.result as RowKey[]) {
              keys.add(k[0]);
            }
            for (const k of all.result as [string, string][]) {
              keys.add(k[0]);
            }
            let inGroup = 0;
            for (const k of keys) {
              if (group(k) === mine) {
                inGroup++;
              }
            }
            this.check(key, inGroup + 1, true, limits);
            finish();
          });
        });
      });
    });
  }

  /** Throws (aborting the transaction) when `amount` passes a limit. */
  private check(
    key: string,
    amount: number,
    isKeys: boolean,
    limits: YOfflineLimits,
  ): void {
    const max = isKeys ? limits.keys : limits.bytesPerKey;
    if (max !== undefined && amount > max) {
      this.forget(key);
      throw new Refused({
        code: 'limit',
        limit: isKeys ? 'keys' : 'bytes',
        message: isKeys
          ? `@lexical/y/offline: storing '${key}' would make ${amount} keys in its group, past limits.keys (${max}); it was refused and nothing was evicted. The edits are still in the page: tell the user they are not saved on this device, or clear documents no longer needed (store.clear(key, {slots: 'all', captures: 'all'})).`
          : `@lexical/y/offline: storing '${key}' would hold ${amount} bytes, past limits.bytesPerKey (${max}); it was refused and nothing was evicted. The edits are still in the page: tell the user they are not saved on this device.`,
      });
    }
  }

  async slots(key: string): Promise<YOfflineResult<YOfflineSlotInfo[]>> {
    requireKey(key);
    const read = await this.rows([key], 'listing the slots');
    if (!read.ok) {
      return read;
    }
    const byEpoch = new Map<string | 0, YOfflineSlotInfo>();
    for (const [rowKey, value] of read.value) {
      const before = byEpoch.get(rowKey[1]);
      const t = isRow(value) ? value.t : 0;
      byEpoch.set(rowKey[1], {
        epoch: epochOf(rowKey[1]),
        hasUnsyncedEdits:
          (before !== undefined && before.hasUnsyncedEdits) ||
          rowKey[2] === 's',
        key,
        rows: (before === undefined ? 0 : before.rows) + 1,
        updatedAt: Math.max(before === undefined ? 0 : before.updatedAt, t),
      });
    }
    return ok([...byEpoch.values()].sort((a, b) => b.updatedAt - a.updatedAt));
  }

  /** The rows under a key prefix, with their keys, in key order. */
  rows(
    prefix: readonly (string | number)[],
    doing: string,
  ): Promise<YOfflineResult<[RowKey, unknown][]>> {
    return this.run<[RowKey, unknown][]>(
      [UPDATES],
      'readonly',
      doing,
      (tx, out, guard) =>
        readRows(tx, this.prefix(prefix), guard, rows => (out.value = rows)),
      [],
    );
  }

  async captures(key: string): Promise<YOfflineResult<YOfflineCapture[]>> {
    requireKey(key);
    const read = await this.run<unknown[]>(
      [CAPTURES],
      'readonly',
      'reading the captures',
      (tx, out) => {
        const request = tx.objectStore(CAPTURES).getAll(this.prefix([key]));
        request.onsuccess = () => (out.value = request.result);
      },
      [],
    );
    if (!read.ok) {
      return read;
    }
    const captures = read.value.filter(isCapture);
    if (captures.length !== read.value.length) {
      return fail({
        code: 'corrupt',
        message: `@lexical/y/offline: ${
          read.value.length - captures.length
        } stored capture(s) of '${key}' are not readable. They were kept; store.clear(key, {slots: 'none', captures: 'unreadable'}) drops them alone (slots and readable captures stay).`,
        unreadable: read.value.length - captures.length,
        where: 'captures',
      });
    }
    return ok(captures.sort((a, b) => a.capturedAt - b.capturedAt));
  }

  putCapture(capture: YOfflineCapture): Promise<YOfflineResult<void>> {
    const tagged = capture as TaggedCapture;
    const existingUpdate = tagged[EXISTING_CAPTURE_UPDATE_SYM];
    const insertIfAbsent = tagged[INSERT_IF_ABSENT_SYM];
    return this.run<void>(
      this.stores(CAPTURES),
      'readwrite',
      'storing a capture',
      (tx, _out, guard) => {
        const write = () => {
          // A capture replaces any of the same id: forget the key's size so
          // the check reads it.
          this.forget(capture.key);
          this.withinLimits(
            tx,
            guard,
            capture.key,
            captureBytes(capture),
            new Set(),
            () => {
              tx.objectStore(CAPTURES).put(toStoredCapture(capture), [
                capture.key,
                capture.id,
              ]);
              if (existingUpdate !== undefined) {
                existingUpdate.applied = true;
              }
              if (insertIfAbsent !== undefined) {
                insertIfAbsent.inserted = true;
              }
            },
            capture.id,
          );
        };
        if (existingUpdate !== undefined || insertIfAbsent !== undefined) {
          const req = tx.objectStore(CAPTURES).get([capture.key, capture.id]);
          req.onsuccess = guard(() => {
            const exists = isCapture(req.result);
            if (existingUpdate !== undefined && !exists) {
              existingUpdate.applied = false;
              return;
            }
            if (insertIfAbsent !== undefined && exists) {
              insertIfAbsent.inserted = false;
              return;
            }
            write();
          });
          return;
        }
        write();
      },
      undefined,
    );
  }

  claimCapture(
    key: string,
    id: string,
    options?: {readonly retake?: {readonly claimedAt: number | null}},
  ): Promise<YOfflineResult<boolean>> {
    const retake = options === undefined ? undefined : options.retake;
    return this.run<boolean>(
      [CAPTURES],
      'readwrite',
      'claiming a capture',
      (tx, out, guard) => {
        const store = tx.objectStore(CAPTURES);
        const request = store.get([key, id]);
        request.onsuccess = guard(() => {
          const capture: unknown = request.result;
          if (!isCapture(capture)) {
            return;
          }
          if (
            retake === undefined
              ? !capture.claimed
              : capture.claimed &&
                (capture.claimedAt ?? null) === retake.claimedAt
          ) {
            const {resolved: _resolved, ...rest} = capture;
            store.put({...rest, claimed: true, claimedAt: this.now()}, [
              key,
              id,
            ]);
            out.value = true;
          }
        });
      },
      false,
    );
  }

  deleteCapture(key: string, id: string): Promise<YOfflineResult<void>> {
    return this.run<void>(
      [CAPTURES],
      'readwrite',
      'deleting a capture',
      tx => {
        this.forget(key);
        tx.objectStore(CAPTURES).delete([key, id]);
      },
      undefined,
    );
  }

  clear(key: string, what: YOfflineClear): Promise<YOfflineResult<void>> {
    requireKey(key);
    const slots: unknown =
      typeof what === 'object' && what !== null ? what.slots : undefined;
    const captures: unknown =
      typeof what === 'object' && what !== null ? what.captures : undefined;
    if (
      !(
        slots === 'all' ||
        slots === 'none' ||
        (typeof slots === 'object' &&
          slots !== null &&
          'epoch' in slots &&
          (slots.epoch === null || typeof slots.epoch === 'string'))
      ) ||
      !(captures === 'all' || captures === 'unreadable' || captures === 'none')
    ) {
      throw new TypeError(
        `@lexical/y/offline: clear(key, what) needs what.slots ({epoch} for one slot, null naming the never-synced one; 'all' for every slot of the key, unsynced edits included; 'none') and what.captures ('all', 'unreadable' or 'none'); got slots ${JSON.stringify(
          slots,
        )}, captures ${JSON.stringify(captures)}.`,
      );
    }
    return this.run<void>(
      [UPDATES, CAPTURES],
      'readwrite',
      'clearing',
      (tx, _out, guard) => {
        this.forget(key);
        if (slots !== 'none') {
          tx.objectStore(UPDATES).delete(
            this.prefix(
              slots === 'all'
                ? [key]
                : [key, epochKey((slots as {epoch: string | null}).epoch)],
            ),
          );
        }
        if (captures === 'all') {
          tx.objectStore(CAPTURES).delete(this.prefix([key]));
        } else if (captures === 'unreadable') {
          // Keys and values of one range come in the same order.
          const store = tx.objectStore(CAPTURES);
          const range = this.prefix([key]);
          const keys = store.getAllKeys(range);
          keys.onsuccess = guard(() => {
            const values = store.getAll(range);
            values.onsuccess = guard(() => {
              (values.result as unknown[]).forEach((value, i) => {
                if (!isCapture(value)) {
                  store.delete(keys.result[i]);
                }
              });
            });
          });
        }
      },
      undefined,
    );
  }
}

/**
 * What the readable rows of a slot hold (their merge), for a `'corrupt'`
 * error: null when none is readable or they do not merge.
 */
function salvageOfRows(rows: readonly [RowKey, unknown][]): YOfflineSalvage {
  const readable: Uint8Array[] = [];
  let unreadable = 0;
  for (const [, value] of rows) {
    if (isRow(value)) {
      readable.push(value.u);
    } else if (!isNewerRow(value)) {
      unreadable++;
    }
  }
  let state: Uint8Array | null = null;
  try {
    state = merge(readable);
  } catch {
    state = null;
  }
  return {readableRows: readable.length, state, unreadableRows: unreadable};
}

/** The bytes a stored capture counts for `limits.bytesPerKey`. */
function captureBytes(value: unknown): number {
  if (typeof value !== 'object' || value === null) {
    return 0;
  }
  const c = value as {state?: unknown; base?: unknown};
  return (
    (isBytes(c.state) ? c.state.byteLength : 0) +
    (isBytes(c.base) ? c.base.byteLength : 0)
  );
}

function isCapture(value: unknown): value is YOfflineCapture {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const c = value as Partial<YOfflineCapture>;
  return (
    typeof c.id === 'string' &&
    typeof c.key === 'string' &&
    (c.epoch === null || typeof c.epoch === 'string') &&
    typeof c.capturedAt === 'number' &&
    isBytes(c.state) &&
    (c.base === null || isBytes(c.base))
  );
}

function readRows(
  tx: IDBTransaction,
  range: IDBKeyRange,
  guard: Guard,
  then: (rows: [RowKey, unknown][]) => void,
): void {
  const store = tx.objectStore(UPDATES);
  const keys = store.getAllKeys(range);
  keys.onsuccess = guard(() => {
    const values = store.getAll(range);
    values.onsuccess = guard(() => {
      // Both in key order, read in one transaction.
      then(
        (keys.result as RowKey[]).map((key, i): [RowKey, unknown] => [
          key,
          values.result[i],
        ]),
      );
    });
  });
}

function requireKey(key: unknown): asserts key is string {
  if (typeof key !== 'string' || key === '') {
    throw new TypeError(
      `@lexical/y/offline: key must be a non-empty string that names the document in your app (its id), got ${
        key === '' ? "''" : typeof key
      }.`,
    );
  }
}

function requireEpoch(epoch: unknown): asserts epoch is string | null {
  if (epoch !== null && (typeof epoch !== 'string' || epoch === '')) {
    throw new TypeError(
      `@lexical/y/offline: epoch must be the string your server names the document's epoch or generation with (String(epoch) for a number), or null for a document that never synced; got ${
        epoch === '' ? "''" : typeof epoch
      }.`,
    );
  }
}

let writers = 0;
/** A writer id no other handle has, in this tab or another. */
function newWriter(): string {
  const random = new Uint32Array(2);
  globalThis.crypto.getRandomValues(random);
  return `${random[0].toString(36)}${random[1].toString(36)}.${writers++}`;
}

class Slot implements YOfflineSlot {
  private writer = newWriter();
  private n = 0;
  /** Rows this handle loaded or wrote: its document holds them all. */
  private owned: RowKey[] = [];
  /**
   * Unsynced (`'s'`) rows loaded from other writers (and any compacted
   * replacement this handle made of them), keyed by serialized `RowKey`:
   * value-keyed so `adopt()`, repeated `load()`, `replace()` and
   * `moveIntoCapture()` never rely on `RowKey` object identity.
   */
  private loadedUnsynced = new Map<string, {key: RowKey; h: number}>();
  private epochValue: string | null;
  /** The writer lock, held from this handle's first write until close(). */
  private holding: Promise<() => void> | null = null;
  rowsSinceCompaction = 0;

  constructor(
    private readonly store: Store,
    readonly key: string,
    epoch: string | null,
  ) {
    this.epochValue = epoch;
  }

  get epoch(): string | null {
    return this.epochValue;
  }

  close(): void {
    const holding = this.holding;
    this.holding = null;
    if (holding !== null) {
      void holding.then(release => release());
    }
  }

  /** Before a write: this handle's writer lock is held. */
  private hold(): Promise<() => void> {
    if (this.holding === null) {
      this.holding = this.store.hold(this.writer);
    }
    return this.holding;
  }

  /**
   * Of `keys` (rows this handle owns), the ones it may remove: its own, and
   * those whose writer is gone. A live handle's rows stay.
   */
  private async removable(keys: readonly RowKey[]): Promise<RowKey[]> {
    const live = await this.store.liveWriters();
    return keys.filter(
      key => key[3] === this.writer || (live !== null && !live.has(key[3])),
    );
  }

  private nextKey(kind: RowKind): RowKey {
    return [this.key, epochKey(this.epochValue), kind, this.writer, this.n++];
  }

  private row(update: Uint8Array, confirmedAt: number | null = null): Row {
    const row: Row = {
      h: checksum(update),
      t: this.store.now(),
      u: exact(update),
      v: ROW_VERSION,
    };
    return confirmedAt === null ? row : {...row, c: confirmedAt};
  }

  async load(options?: {
    readonly writers?: 'all' | 'gone';
  }): Promise<YOfflineResult<YOfflineStored | null>> {
    const all = await this.store.rows(
      [this.key, epochKey(this.epochValue)],
      'loading the document',
    );
    if (!all.ok) {
      return all;
    }
    let rows: [RowKey, unknown][] = all.value;
    if (options !== undefined && options.writers === 'gone') {
      const live = await this.store.liveWriters();
      // Without Web Locks nothing tells a live tab: every row is read (a
      // capture that repeats is better than one never made).
      rows = rows.filter(
        ([key]) =>
          key[3] !== this.writer && (live === null || !live.has(key[3])),
      );
    }
    const read = {value: rows};
    if (read.value.length === 0) {
      return ok(null);
    }
    const base: Uint8Array[] = [];
    const since: Uint8Array[] = [];
    // When the newest base was confirmed (confirm()'s confirmedAt).
    let baseAt: number | null = null;
    let unreadable = 0;
    let newer = 0;
    for (const [key, value] of read.value) {
      if (isRow(value)) {
        (key[2] === 'b' ? base : since).push(value.u);
        if (key[2] === 'b' && value.c !== undefined) {
          baseAt = Math.max(baseAt ?? 0, value.c);
        }
      } else if (isNewerRow(value)) {
        newer++;
      } else {
        unreadable++;
      }
    }
    if (newer > 0 && unreadable === 0) {
      return fail({
        code: 'newer',
        epoch: this.epochValue,
        message: `@lexical/y/offline: ${newer} stored row(s) of '${this.key}' were written by a newer release of the app. Keep them (do not clear the slot): this tab runs an older release; reload to update it.`,
      });
    }
    let stored: YOfflineStored | null = null;
    let cause: unknown;
    try {
      const mergedBase = merge(base);
      const state = merge([...base, ...since]);
      stored =
        state === null
          ? null
          : {
              base: mergedBase,
              baseAt: mergedBase === null ? null : baseAt,
              hasUnsyncedEdits: since.length > 0,
              state,
            };
    } catch (error) {
      cause = error;
      unreadable = read.value.length;
    }
    if (unreadable > 0) {
      return fail({
        cause,
        code: 'corrupt',
        epoch: this.epochValue,
        message: `@lexical/y/offline: ${unreadable} of ${
          read.value.length
        } stored rows of '${this.key}' are not readable (the store was changed or damaged). Offer the user error.salvage.state if it is not null (createYDoc(state) reads it), then call store.clear(key, {slots: {epoch: error.epoch}, captures: 'none'}) and load the document from the server.`,
        salvage: {
          readableRows: read.value.length - unreadable,
          state: stored === null ? null : stored.state,
          unreadableRows: unreadable,
        },
        where: 'slot',
      });
    }
    const ownedIds = new Set(this.owned.map(k => JSON.stringify(k)));
    for (const [key, value] of read.value) {
      const id = JSON.stringify(key);
      if (!ownedIds.has(id)) {
        ownedIds.add(id);
        this.owned.push(key);
      }
      if (isRow(value) && key[2] === 's' && key[3] !== this.writer) {
        this.loadedUnsynced.set(id, {h: value.h, key});
      }
    }
    return ok(stored);
  }

  async append(update: Uint8Array): Promise<YOfflineResult<void>> {
    await this.hold();
    const key = this.nextKey('s');
    const result = await this.store.run<void>(
      this.store.stores(UPDATES),
      'readwrite',
      'an edit',
      (tx, _out, guard) => {
        this.store.withinLimits(
          tx,
          guard,
          this.key,
          update.byteLength,
          null,
          () => {
            tx.objectStore(UPDATES).put(this.row(update), key);
          },
        );
      },
      undefined,
    );
    if (result.ok) {
      this.owned.push(key);
      this.rowsSinceCompaction++;
    }
    return result;
  }

  async confirm(
    state: Uint8Array,
    confirmedAt?: number | null,
  ): Promise<YOfflineResult<void>> {
    return this.replace(
      await this.removable(this.owned),
      'b',
      state,
      'the synced document',
      confirmedAt ?? null,
    );
  }

  async moveIntoCapture(
    capture: YOfflineCapture | null,
  ): Promise<YOfflineResult<void>> {
    if (capture === null) {
      return this.discard();
    }
    const meta = (capture as TaggedCapture)[SOURCE_MOVE_SYM];
    const live = await this.store.liveWriters();
    const mine = this.owned.filter(
      key => key[3] === this.writer || (live !== null && !live.has(key[3])),
    );
    const sourceEntries =
      meta !== undefined && meta.onlyIfSourcePresent
        ? [...this.loadedUnsynced.entries()].filter(
            ([, entry]) =>
              entry.key[3] === this.writer ||
              live === null ||
              !live.has(entry.key[3]),
          )
        : null;
    this.store.forget(this.key);
    let removedKeys: RowKey[] = [];
    let storedCapture: YOfflineCapture | null = toStoredCapture(capture);
    const result = await this.store.run<void>(
      [UPDATES, CAPTURES],
      'readwrite',
      'storing a capture',
      (tx, _out, guard) => {
        const updatesStore = tx.objectStore(UPDATES);
        const capturesStore = tx.objectStore(CAPTURES);
        const storeOrSkip = (
          candidate: YOfflineCapture,
          checkExisting: boolean,
        ) => {
          const writeCandidate = () => {
            const removing = new Set(mine.map(k => JSON.stringify(k)));
            this.store.withinLimits(
              tx,
              guard,
              this.key,
              captureBytes(candidate),
              removing,
              () => {
                this.store.forget(this.key);
                for (const k of mine) {
                  updatesStore.delete(k);
                }
                removedKeys = mine;
                capturesStore.put(candidate, [candidate.key, candidate.id]);
                storedCapture = candidate;
              },
              candidate.id,
            );
          };
          if (!checkExisting) {
            writeCandidate();
            return;
          }
          const existingReq = capturesStore.get([candidate.key, candidate.id]);
          existingReq.onsuccess = guard(() => {
            if (isCapture(existingReq.result)) {
              // A capture for this exact source already exists (e.g. locks:
              // null where the first tab could not remove the source rows):
              // keep the existing capture (and its claim/resolution) intact.
              this.store.forget(this.key);
              for (const k of mine) {
                updatesStore.delete(k);
              }
              removedKeys = mine;
              storedCapture = null;
              return;
            }
            writeCandidate();
          });
        };
        if (sourceEntries === null) {
          storeOrSkip(storedCapture!, meta !== undefined);
          return;
        }
        readRows(
          tx,
          this.store.prefix([this.key, epochKey(this.epochValue)]),
          guard,
          allSlotRows => {
            const presentById = new Map<string, [RowKey, unknown]>();
            for (const pair of allSlotRows) {
              presentById.set(JSON.stringify(pair[0]), pair);
            }
            const stillPresent = sourceEntries.filter(([id]) =>
              presentById.has(id),
            );
            const dropOwnOnly = () => {
              // Every loaded gone-writer unsynced row was already consumed
              // (captured, synced, compacted or cleared). Drop only rows this
              // handle wrote itself and store no duplicate capture.
              this.store.forget(this.key);
              const ownWritten = mine.filter(k => k[3] === this.writer);
              for (const k of ownWritten) {
                updatesStore.delete(k);
              }
              removedKeys = ownWritten;
              storedCapture = null;
            };
            if (stillPresent.length === 0) {
              dropOwnOnly();
              return;
            }
            if (stillPresent.length === sourceEntries.length) {
              const rowsWithChecksums: [RowKey, number][] = stillPresent.map(
                ([, entry]) => [entry.key, entry.h],
              );
              const finalId = sourceCaptureId(
                this.key,
                this.epochValue,
                rowsWithChecksums,
              );
              storeOrSkip(toStoredCapture(capture, finalId), true);
              return;
            }
            // Partial overlap: some loaded source rows were already captured
            // by another tab, while others remain. Rebuild from only the
            // remaining unconsumed rows ONLY when every remaining writer still
            // has all of the rows this handle loaded from it AND the rebuilt
            // state integrates cleanly (no pending structs or delete set);
            // otherwise store this tab's full document so an incremental row
            // whose earlier rows another tab deleted is never lost (D134/D136).
            const remainingWriters = new Set(
              stillPresent.map(([, entry]) => entry.key[3]),
            );
            const partialWriter = sourceEntries.some(
              ([id, entry]) =>
                remainingWriters.has(entry.key[3]) && !presentById.has(id),
            );
            const baseRows: Uint8Array[] = [];
            let baseAt: number | null = capture.baseAt ?? null;
            for (const [rowKey, val] of allSlotRows) {
              if (
                rowKey[2] === 'b' &&
                isRow(val) &&
                (live === null || !live.has(rowKey[3]))
              ) {
                baseRows.push(val.u);
                if (val.c !== undefined) {
                  baseAt = Math.max(baseAt ?? 0, val.c);
                }
              }
            }
            const mergedBase =
              baseRows.length > 0 ? merge(baseRows) : capture.base;
            const sinceUpdates: Uint8Array[] = [];
            const sinceWithChecksums: [RowKey, number][] = [];
            for (const [id, entry] of stillPresent) {
              const pair = presentById.get(id);
              if (pair !== undefined && isRow(pair[1])) {
                sinceUpdates.push(pair[1].u);
                sinceWithChecksums.push([entry.key, pair[1].h]);
              }
            }
            if (sinceUpdates.length === 0) {
              dropOwnOnly();
              return;
            }
            const finalId = sourceCaptureId(
              this.key,
              this.epochValue,
              sinceWithChecksums,
            );
            const mergedState = partialWriter
              ? null
              : merge([
                  ...(mergedBase === null ? [] : [mergedBase]),
                  ...sinceUpdates,
                ]);
            if (mergedState === null || !integratesCleanly(mergedState)) {
              storeOrSkip(toStoredCapture(capture, finalId), true);
              return;
            }
            const rebuilt: YOfflineCapture = toStoredCapture(
              {
                ...capture,
                base: mergedBase,
                baseAt: mergedBase === null ? null : baseAt,
                differs: false,
                json: null,
                state: mergedState,
                text: null,
              },
              finalId,
            );
            storeOrSkip(rebuilt, true);
          },
        );
      },
      undefined,
    );
    if (result.ok) {
      this.store.forget(this.key);
      const removedIds = new Set(removedKeys.map(key => JSON.stringify(key)));
      this.owned = this.owned.filter(
        key => !removedIds.has(JSON.stringify(key)),
      );
      for (const id of removedIds) {
        this.loadedUnsynced.delete(id);
      }
      if (meta !== undefined) {
        meta.storedCapture = storedCapture;
      }
    }
    return result;
  }

  async discard(): Promise<YOfflineResult<void>> {
    const mine = await this.removable(this.owned);
    if (mine.length === 0) {
      return DONE;
    }
    const result = await this.store.run<void>(
      [UPDATES],
      'readwrite',
      'removing a captured document',
      tx => {
        this.store.forget(this.key);
        const store = tx.objectStore(UPDATES);
        for (const key of mine) {
          store.delete(key);
        }
      },
      undefined,
    );
    if (result.ok) {
      this.store.forget(this.key);
      const removedIds = new Set(mine.map(key => JSON.stringify(key)));
      this.owned = this.owned.filter(
        key => !removedIds.has(JSON.stringify(key)),
      );
      for (const id of removedIds) {
        this.loadedUnsynced.delete(id);
      }
    }
    return result;
  }

  async discardWritten(): Promise<YOfflineResult<void>> {
    const writer = this.writer;
    const mine = this.owned.filter(key => key[3] === writer);
    if (mine.length === 0) {
      return DONE;
    }
    const result = await this.store.run<void>(
      [UPDATES],
      'readwrite',
      'removing a captured document',
      tx => {
        this.store.forget(this.key);
        const store = tx.objectStore(UPDATES);
        for (const key of mine) {
          store.delete(key);
        }
      },
      undefined,
    );
    if (result.ok) {
      this.store.forget(this.key);
      this.owned = this.owned.filter(key => key[3] !== writer);
    }
    return result;
  }

  async compact(since?: Uint8Array): Promise<YOfflineResult<void>> {
    const mine = await this.removable(this.owned.filter(key => key[2] === 's'));
    if (mine.length <= 1 && since === undefined) {
      return DONE;
    }
    return this.replace(mine, 's', since ?? null, 'a compaction');
  }

  /**
   * In one transaction: remove `remove` (rows of this handle) and write one
   * row of `kind` holding `update`, or the merge of the removed rows that
   * are still stored when `update` is null.
   */
  private async replace(
    remove: readonly RowKey[],
    kind: RowKind,
    update: Uint8Array | null,
    doing: string,
    confirmedAt: number | null = null,
  ): Promise<YOfflineResult<void>> {
    await this.hold();
    const key = this.nextKey(kind);
    let writtenChecksum: number | null = null;
    const result = await this.store.run<void>(
      this.store.stores(UPDATES),
      'readwrite',
      doing,
      (tx, _out, guard) => {
        const store = tx.objectStore(UPDATES);
        const write = (value: Uint8Array | null, keep?: Set<string>) => {
          for (const old of remove) {
            // A row that does not read stays, for load() to report.
            if (keep === undefined || !keep.has(JSON.stringify(old))) {
              store.delete(old);
            }
          }
          if (value !== null) {
            const built = this.row(value, confirmedAt);
            writtenChecksum = built.h;
            store.put(built, key);
          }
        };
        if (update !== null) {
          this.store.withinLimits(
            tx,
            guard,
            this.key,
            update.byteLength,
            new Set(remove.map(old => JSON.stringify(old))),
            () => write(update),
          );
          return;
        }
        readRows(
          tx,
          this.store.prefix([this.key, epochKey(this.epochValue), kind]),
          guard,
          rows => {
            // Keys read back are copies: compare them by value.
            const ids = new Set(remove.map(old => JSON.stringify(old)));
            const updates: Uint8Array[] = [];
            const keep = new Set<string>();
            for (const [rowKey, value] of rows) {
              const id = JSON.stringify(rowKey);
              if (ids.has(id)) {
                if (isRow(value)) {
                  updates.push(value.u);
                } else {
                  keep.add(id);
                }
              }
            }
            const merged = merge(updates);
            const removing = new Set(
              remove
                .map(old => JSON.stringify(old))
                .filter(id => !keep.has(id)),
            );
            this.store.withinLimits(
              tx,
              guard,
              this.key,
              merged === null ? 0 : merged.byteLength,
              removing,
              () => write(merged, keep),
            );
          },
        );
      },
      undefined,
    );
    if (result.ok) {
      const removedIds = new Set(remove.map(old => JSON.stringify(old)));
      this.owned = this.owned.filter(
        old => !removedIds.has(JSON.stringify(old)),
      );
      this.owned.push(key);
      if (kind === 's') {
        let replacedLoaded = false;
        for (const id of removedIds) {
          if (this.loadedUnsynced.delete(id)) {
            replacedLoaded = true;
          }
        }
        if (replacedLoaded && writtenChecksum !== null) {
          this.loadedUnsynced.set(JSON.stringify(key), {
            h: writtenChecksum,
            key,
          });
        }
      } else {
        for (const id of removedIds) {
          this.loadedUnsynced.delete(id);
        }
      }
      this.rowsSinceCompaction = 0;
    }
    return result;
  }

  async adopt(epoch: string): Promise<YOfflineResult<void>> {
    requireEpoch(epoch);
    if (this.epochValue !== null) {
      throw new Error(
        `@lexical/y/offline: adopt(epoch) moves a slot that never synced (epoch null); this one is at '${this.epochValue}'. A document made against another epoch is captured, not moved: call session.serverEpoch(epoch).`,
      );
    }
    const from = this.store.prefix([this.key, 0]);
    // This handle's rows and those it loaded whose writer is gone; a live
    // tab's rows stay at null for it to move (its later rows build on them).
    const moving = new Set(
      (await this.removable(this.owned)).map(key => JSON.stringify(key)),
    );
    const result = await this.store.run<void>(
      [UPDATES],
      'readwrite',
      'adopting an epoch',
      (tx, _out, guard) => {
        const store = tx.objectStore(UPDATES);
        readRows(tx, from, guard, rows => {
          for (const [key, value] of rows) {
            if (moving.has(JSON.stringify(key))) {
              store.delete(key);
              store.put(value, [key[0], epoch, key[2], key[3], key[4]]);
            }
          }
        });
      },
      undefined,
    );
    if (result.ok) {
      this.epochValue = epoch;
      this.owned = this.owned
        .filter(key => moving.has(JSON.stringify(key)))
        .map((key): RowKey => [key[0], epoch, key[2], key[3], key[4]]);
      const nextLoaded = new Map<string, {key: RowKey; h: number}>();
      for (const [oldId, entry] of this.loadedUnsynced) {
        if (moving.has(oldId)) {
          const nextKey: RowKey = [
            entry.key[0],
            epoch,
            entry.key[2],
            entry.key[3],
            entry.key[4],
          ];
          nextLoaded.set(JSON.stringify(nextKey), {h: entry.h, key: nextKey});
        }
      }
      this.loadedUnsynced = nextLoaded;
    }
    return result;
  }
}

/**
 * @experimental Open the local store: one IndexedDB database per app, which
 * holds every document's slots and captures. Never throws for a storage
 * failure: a browser without IndexedDB returns `'unavailable'`, and the app
 * goes on without local persistence.
 *
 * @example
 * ```ts
 * const opened = await openYOfflineStore({
 *   idb: {indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange},
 * });
 * if (!opened.ok) showNotSavedLocally(opened.error.message);
 * ```
 */
export function openYOfflineStore(
  options: YOfflineStoreOptions,
): Promise<YOfflineResult<YOfflineStore>> {
  if (
    typeof options !== 'object' ||
    options === null ||
    typeof options.idb !== 'object' ||
    options.idb === null
  ) {
    throw new TypeError(
      '@lexical/y/offline: openYOfflineStore needs options.idb: pass {indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange} in a browser, or the two from a fake IndexedDB in Node.',
    );
  }
  const {indexedDB, IDBKeyRange: range} = options.idb;
  const name = options.databaseName ?? Y_OFFLINE_DEFAULTS.databaseName;
  const now = options.now ?? Date.now;
  const openTimeout = options.openTimeout ?? Y_OFFLINE_DEFAULTS.openTimeout;
  const nav = (globalThis as {navigator?: {locks?: YOfflineLocks}}).navigator;
  const locks =
    options.locks !== undefined
      ? options.locks
      : nav !== undefined && nav.locks !== undefined
        ? nav.locks
        : null;
  if (indexedDB == null || range == null) {
    return Promise.resolve(
      fail({
        code: 'unavailable',
        message:
          '@lexical/y/offline: there is no IndexedDB here (options.idb.indexedDB or IDBKeyRange is undefined: a private window, or Node without a fake). Run without local persistence and tell the user edits are kept in this tab only.',
      }),
    );
  }
  return new Promise(resolve => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(name, DB_VERSION);
    } catch (error) {
      resolve(fail(storageError(error, 'opening the store')));
      return;
    }
    // Answered once: blocked, failed, timed out or opened. A connection that
    // opens after another answer is closed: nobody holds it, and it must not
    // block the next upgrade.
    let answered = false;
    const answer = (result: YOfflineResult<YOfflineStore>) => {
      if (!answered) {
        answered = true;
        clearTimeout(timer);
        resolve(result);
      }
    };
    const timer = setTimeout(
      () =>
        answer(
          fail({
            code: 'unavailable',
            message: `@lexical/y/offline: IndexedDB did not open the store within ${openTimeout} ms. Run without local persistence for now and tell the user edits are kept in this tab only; open the store again later.`,
          }),
        ),
      openTimeout,
    );
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of [UPDATES, CAPTURES]) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store);
        }
      }
    };
    request.onblocked = () => {
      answer(
        fail({
          code: 'blocked',
          message:
            '@lexical/y/offline: another tab holds an older version of the database open. Ask the user to close the other tabs of this app, then open the store again.',
        }),
      );
    };
    request.onerror = () =>
      answer(fail(storageError(request.error, 'opening the store')));
    request.onsuccess = () => {
      if (answered) {
        request.result.close();
        return;
      }
      answer(
        ok(
          new Store(
            request.result,
            range,
            now,
            options.limits ?? null,
            locks,
            name,
          ),
        ),
      );
    };
  });
}

export {fail as offlineFail, ok as offlineOk};
