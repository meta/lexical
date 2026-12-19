/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The warnings the binding passes to the editor's `onWarn`, as
// `LexicalWarning`s typed by their code (see YWarning).

import {
  $getEditor,
  INTERNAL_getActiveEditorState,
  type LexicalEditor,
  LexicalWarning,
} from 'lexical';

/**
 * @experimental The document's layout is one this version cannot read or
 * write: read only. `data`: YUnsupportedLayoutData.
 */
export const UNSUPPORTED_LAYOUT_WARNING = '@lexical/y/unsupported-layout';
/**
 * @experimental The document has node types the editor cannot build, or
 * stored content its classes throw on: read only. `data`:
 * YUnknownNodeTypesData, or YUnreadableContentData.
 */
export const UNKNOWN_NODE_TYPES_WARNING = '@lexical/y/unknown-node-types';
/**
 * @experimental The document stores a node type in a way its class cannot be
 * stored: read only. `data`: YStorageMismatchData.
 */
export const STORAGE_MISMATCH_WARNING = '@lexical/y/storage-mismatch';
/**
 * @experimental The self-check (`selfCheck`, off by default) found the editor
 * and the document disagree. `data`: YSelfCheckData.
 */
export const SELF_CHECK_WARNING = '@lexical/y/self-check';
/**
 * @experimental A change could not be read: the editor was rebuilt from the
 * document. `data`: YRecoveredReadData.
 */
export const RECOVERED_READ_WARNING = '@lexical/y/recovered-read';
/**
 * @experimental A local change could not be written: the document was
 * rewritten from the editor. `data`: YRecoveredWriteData.
 */
export const RECOVERED_WRITE_WARNING = '@lexical/y/recovered-write';
/**
 * @experimental A class whose declarations make it a line, a format or a
 * group is stored as a nested node. Reported by every binding whose editor
 * has the class, once per binding, class and reason. `data`:
 * YNestedFallbackData.
 */
export const NESTED_FALLBACK_WARNING = '@lexical/y/nested-fallback';
/**
 * @experimental A node property or NodeState value is not plain JSON, so it
 * is not synchronized. Reported only by the binding (or headless call) whose
 * own read or write met the value, once per binding and property. `data`:
 * YUnsyncedValueData.
 */
export const UNSYNCED_VALUE_WARNING = '@lexical/y/unsynced-value';
/**
 * @experimental A node holds named slots where the document cannot store
 * them: not written, read only. `data`: YUnsupportedSlotsData.
 */
export const UNSUPPORTED_SLOTS_WARNING = '@lexical/y/unsupported-slots';
/**
 * @experimental The editor or the document is configured in a way the
 * binding cannot write with: nothing is written, read only. `data`:
 * YUnsupportedConfigData.
 */
export const UNSUPPORTED_CONFIG_WARNING = '@lexical/y/unsupported-config';
/**
 * @experimental A local change was not written; what it changed is read
 * again (once the document cannot be read, the editor shows what it showed
 * before the update again), so the editor keeps showing the document.
 * `data`: YUnsupportedEditData, with four reasons, and one condition
 * reported as `'other'` (YOtherWarningData):
 *
 * - `'read-only'`: the binding is read only (code edited the editor, which
 *   is not editable). Reported once each time the binding goes read only.
 * - `'refused-at-write'`: the binding is active, but the write's own
 *   transaction changed the layout or schema record (`record`). Reported for
 *   each such write; it promises nothing about the binding's later status.
 * - `'held-composition'`: the binding is active, and the change would delete
 *   or leave behind text a collaborator wrote in the line being composed,
 *   which the composition holds back. Reported for each such change.
 * - `'unstorable'`: a written local update left an empty text node Lexical
 *   keeps (not mergeable simple text), which the document does not store:
 *   the editor reads it back. Reported for each such update.
 * - `'other'`, `detailCode` `'held-line-retokenize'`: the binding is active,
 *   and a local update re-typed the line being composed (a transform's
 *   tokens for it, such as a code highlighter's) while the composition's
 *   hold shows that line as a block its shared counterpart no longer is (a
 *   collaborator changed its type, or joined it into the line before it).
 *   The re-typing is not written, the rest of the update is, and the line
 *   is read again as stored; its transforms then run again on it as the
 *   composer's own edit, and what they change in that line, in place, is
 *   saved (nothing where they would restructure the document, change or
 *   move the line's text, change another block, remove a decorator or an
 *   inline element, or leave a text format no reader shows; see
 *   DECISIONS.md D115).
 *   Reported once per composition.
 */
export const UNSUPPORTED_EDIT_WARNING = '@lexical/y/unsupported-edit';
/**
 * @experimental A client of a newer version of the app (a higher
 * `schemaVersion`) wrote to the document: read only. `data`:
 * YUnsupportedSchemaData.
 */
export const UNSUPPORTED_SCHEMA_WARNING = '@lexical/y/unsupported-schema';
/**
 * @experimental Development builds only: a local transaction that is not
 * the binding's (nor a Y.UndoManager's, nor a migration's) changed the Yjs
 * content under the binding's root. The encoding under the root is private
 * to the binding and unsupported for direct writes: change the document
 * through the editor (or editYState). Once per binding and origin; nothing
 * else happens (the binding reads the change as it reads a remote one).
 * A diagnostic, not a complete detector: it judges a transaction by its
 * origin and locality, and only once the binding has read its document
 * (not while it is pending), so a raw write made through a provider-like
 * remote update, or before the binding reads, is not reported. A
 * transaction the binding also wrote in (an editor edit, `initialize()` or
 * `binding.undo()` inside an app's `doc.transact`, which joins it) is not
 * checked either, so an app's raw write in that same transaction goes
 * unreported: it may miss a raw write, never report the binding's own.
 * `data`:
 * YRawYjsWriteData.
 */
export const RAW_YJS_WRITE_WARNING = '@lexical/y/raw-yjs-write';

/**
 * Internal (not exported from the package): the codes of the
 * `LexicalWarning`s this version of the binding passes to the editor's
 * `onWarn`. It grows when a code is added, so it is not public: a public
 * closed union would break an exhaustive switch over it. Each code is
 * public (its constant); a code is never renamed, and never reused for
 * another condition.
 */
export type YKnownWarningCode =
  | typeof UNSUPPORTED_LAYOUT_WARNING
  | typeof UNKNOWN_NODE_TYPES_WARNING
  | typeof STORAGE_MISMATCH_WARNING
  | typeof SELF_CHECK_WARNING
  | typeof RECOVERED_READ_WARNING
  | typeof RECOVERED_WRITE_WARNING
  | typeof NESTED_FALLBACK_WARNING
  | typeof UNSYNCED_VALUE_WARNING
  | typeof UNSUPPORTED_SLOTS_WARNING
  | typeof UNSUPPORTED_CONFIG_WARNING
  | typeof UNSUPPORTED_EDIT_WARNING
  | typeof UNSUPPORTED_SCHEMA_WARNING
  | typeof RAW_YJS_WRITE_WARNING;

/**
 * @experimental A warning code: one this version reports (an editor
 * completes them) or one a later version adds. Open on purpose: handle the
 * codes you know, with `isYWarning(value, code)`, and keep a fallback for
 * the others.
 */
export type YWarningCode = YKnownWarningCode | (string & {});

/**
 * @experimental The `data` every code may carry besides its own variants: a
 * condition a later version reports under an existing code, `detailCode`
 * naming it (with optional `details`). Permanent: a switch over a code's
 * `reason` handles `'other'`, so a new condition never breaks it.
 */
export interface YOtherWarningData {
  readonly reason: 'other';
  readonly detailCode: string;
  readonly details?: unknown;
}

/**
 * @experimental `data` of an `UNSUPPORTED_LAYOUT_WARNING` (the binding is read
 * only). `supported`: the newest layout this version reads (it reads 1 to
 * `supported`).
 */
export type YUnsupportedLayoutData =
  /** The layout record names a newer layout, `found`. */
  | {
      readonly reason: 'newer';
      readonly found: number;
      readonly supported: number;
    }
  /** The record at `key` is not a layout record; `found` is its value. */
  | {
      readonly reason: 'malformed';
      readonly key: string;
      readonly found: unknown;
      readonly supported: number;
    }
  /**
   * The root has content, or records such as an epoch, but no layout
   * record (`'missing'`), or the record was removed while the binding was
   * writing (`'removed'`).
   */
  | {readonly reason: 'missing' | 'removed'; readonly supported: number}
  /**
   * The root records layout `found`, older than `min`, the oldest this
   * version reads (MIN_LAYOUT): migrate the document (see
   * @lexical/y/migrate). A document below the floor is an expected state
   * for an app whose server migrates: handle this reason in `onWarn` (its
   * development default throws).
   */
  | {
      readonly reason: 'older';
      readonly found: number;
      readonly min: number;
      readonly supported: number;
      /**
       * What the app declared (`layoutUpgrade`): `'server'` (its server
       * upgrades such documents, so this one should have been migrated) or
       * `'read-only'` (none, or not declared). A later release may add
       * kinds.
       */
      readonly upgrade: 'server' | 'read-only' | (string & {});
    }
  /**
   * The root requires features this version does not support, `features`
   * (`lexical-y-require:<feature>`): shown, kept, never rewritten.
   */
  | {
      readonly reason: 'requires';
      readonly features: readonly string[];
      readonly supported: number;
    }
  /** Older layouts' roots, `roots`, hold content. */
  | {
      readonly reason: 'legacy-roots';
      readonly roots: readonly string[];
      readonly supported: number;
    };

/**
 * @experimental `data` of an `UNSUPPORTED_SCHEMA_WARNING` (the binding is read
 * only). `supported`: the binding's `schemaVersion`.
 */
export type YUnsupportedSchemaData =
  /**
   * A client whose `schemaVersion` is `found`, higher than `supported`, wrote
   * to the document: the app is out of date (render your own banner, such as
   * one that asks to reload).
   */
  | {
      readonly reason: 'newer';
      readonly found: number;
      readonly supported: number;
    }
  /** The record at `key` is not a schema record; `found` is its value. */
  | {
      readonly reason: 'malformed';
      readonly key: string;
      readonly found: unknown;
      readonly supported: number;
    };

/** @experimental How the document stores a node type, or how a class would. */
export interface YStoredAs {
  readonly kind: 'line' | 'format' | 'group' | 'nested';
  /** A group's or format's identity: the fields it merges by. */
  readonly by?: readonly string[];
}

/**
 * @experimental `data` of a `STORAGE_MISMATCH_WARNING` (the binding is read
 * only), one per node type.
 */
export type YStorageMismatchData =
  /** The record at `key` for `type` is not a storage record. */
  | {
      readonly reason: 'malformed';
      readonly type: string;
      readonly key: string;
      readonly found: unknown;
    }
  /**
   * The class of `type` cannot be stored as the document stores it. With
   * `replacement`: this editor built a stored node of `type` as that type
   * (a node replacement), whose class cannot be stored as `stored` (it is
   * stored as `declared`), so edits to it could not be written.
   */
  | {
      readonly reason: 'declaration-changed';
      readonly type: string;
      readonly stored: YStoredAs;
      readonly declared: YStoredAs;
      readonly replacement?: string;
    };

/**
 * @experimental `data` of an `UNKNOWN_NODE_TYPES_WARNING` (the binding is read
 * only): types the editor does not register (`'unregistered'`), or slots the
 * document holds that are not a block node (`'malformed-slot'`: the slot's
 * key, or the type of the inline node in it).
 */
export interface YUnknownNodeTypesData {
  readonly reason: 'unregistered' | 'malformed-slot';
  readonly types: readonly string[];
}

/**
 * @experimental `data` of an `UNKNOWN_NODE_TYPES_WARNING` whose `reason` is
 * `'unreadable'` (the binding is read only): stored content the editor's
 * classes throw on when they read it (its importJSON or updateFromJSON, a
 * NodeState parse), of `types`, with the first `error` thrown. The editor
 * shows the rest of the document. `types` is empty, and the editor keeps
 * what it showed before and reads nothing more, where a read failed without
 * a class to name (it threw again on a fresh read of the document).
 */
export interface YUnreadableContentData {
  readonly reason: 'unreadable';
  readonly types: readonly string[];
  readonly error: unknown;
}

/**
 * @experimental `data` of an `UNSUPPORTED_SLOTS_WARNING` (the change is not
 * written and the binding is read only): `types` hold named slots on a node
 * stored as a line, a format or a group (`'stored-host'`), or on the root
 * (`'root'`).
 */
export interface YUnsupportedSlotsData {
  readonly reason: 'stored-host' | 'root';
  readonly types: readonly string[];
}

/**
 * @experimental `data` of an `UNSUPPORTED_CONFIG_WARNING` (nothing is written
 * and the binding is read only), one warning per reason.
 */
export type YUnsupportedConfigData =
  /**
   * `options` (`'<extension>.<option>'`) are set to a value the binding
   * cannot write with.
   */
  | {readonly reason: 'repair-transforms'; readonly options: readonly string[]}
  /**
   * The document runs Yjs's format cleanup (`doc.cleanupFormatting` is not
   * false): it was not made by `createYDoc`.
   */
  | {readonly reason: 'cleanup-formatting'}
  /**
   * No `layoutUpgrade` was declared (a config written without
   * createYCollabConfig, or plain JavaScript), and the document is below
   * MIN_LAYOUT: read only, as with `layoutUpgrade: null`. Sent with the
   * `'older'` layout warning.
   */
  | {readonly reason: 'missing-layout-upgrade'};

/**
 * @experimental `data` of an `UNSUPPORTED_EDIT_WARNING`, a local change that
 * was not written:
 *
 * - `'read-only'`: the binding is read only (code edited the editor, which
 *   is not editable); an earlier warning says why.
 * - `'refused-at-write'`: the binding is active, but as the change was
 *   written the root's `record` (`'layout'`: the layout record, or the
 *   epoch or a feature requirement; `'schema'`: a schema record) did not
 *   admit writes. It changed in the same transaction (an app's, or a
 *   remote update a provider applied while the editor was updating). Not
 *   retried; the binding may stay active (when the record is put back), so
 *   this is not a read-only state.
 */
export type YUnsupportedEditData =
  | {readonly reason: 'read-only'}
  | {
      readonly reason: 'refused-at-write';
      readonly record: 'layout' | 'schema';
    }
  /**
   * While the binding is active: a local change that would delete or leave
   * behind text a collaborator wrote in the line being composed with an IME,
   * which the composition holds back until it ends (it moves, replaces or
   * removes what holds that text, or takes text out of the inline element
   * composed in). Nothing is written, the editor reads the document again
   * (the change is undone), and the composition goes on; edit again.
   */
  | {readonly reason: 'held-composition'}
  /**
   * A written local update (or an app's edit in the update of a remote
   * change's read) left an empty text node Lexical keeps (not mergeable
   * simple text), which the document does not store: the editor reads it
   * back, as every peer and a fresh reader show it.
   */
  | {readonly reason: 'unstorable'};

/**
 * @experimental `data` of a `SELF_CHECK_WARNING`: the self-check found the
 * editor and the document disagree after a local change (`'local'`) or a
 * remote one (`'remote'`, read again in full).
 */
export interface YSelfCheckData {
  readonly reason: 'local' | 'remote';
  readonly problems: readonly string[];
}

/**
 * @experimental `data` of a `RECOVERED_READ_WARNING`: a remote change
 * (`'remote-change'`) or a read of the binding's own (`'reread'`) threw
 * `error`, and the editor was rebuilt from the document.
 */
export interface YRecoveredReadData {
  readonly reason: 'remote-change' | 'reread';
  readonly error: unknown;
}

/**
 * @experimental `data` of a `RECOVERED_WRITE_WARNING`: writing a local change
 * threw `error`, and the document was rewritten from the editor.
 */
export interface YRecoveredWriteData {
  readonly reason: 'local-change';
  readonly error: unknown;
}

/**
 * @experimental Why a class `type` whose declarations make it a line, a
 * format or a group is stored as a nested node.
 */
export type YNestedFallbackReason =
  /** It overrides `method`, so its merge rule is not its declaration. */
  | 'merge-override'
  /** It holds inline content and declares slots. */
  | 'inline-slots'
  /** It holds inline content and its serialization is not schema-complete. */
  | 'inline-incomplete-schema'
  /** Its type contains ":", which a format's key cannot hold. */
  | 'type-name'
  /** It merges adjacent siblings and is not schema-complete. */
  | 'merge-incomplete-schema'
  /** It merges adjacent siblings and declares slots. */
  | 'merge-slots'
  /** Not all its children are stored as lines. */
  | 'group-children'
  /** It merges by NodeState (a group merges by schema fields only). */
  | 'group-state-merge'
  /** It is a group and is not schema-complete, or declares slots. */
  | 'group-incomplete-schema'
  /** Its instances have `properties` outside its `$config()` schema. */
  | 'undeclared-properties';

/** @experimental `data` of a `NESTED_FALLBACK_WARNING`. */
export type YNestedFallbackData =
  | {
      readonly reason: 'merge-override';
      readonly type: string;
      readonly method: string;
    }
  | {
      readonly reason: 'undeclared-properties';
      readonly type: string;
      readonly properties: readonly string[];
    }
  | {
      readonly reason: Exclude<
        YNestedFallbackReason,
        'merge-override' | 'undeclared-properties'
      >;
      readonly type: string;
    };

/**
 * @experimental `data` of a `RAW_YJS_WRITE_WARNING` (development builds).
 */
export interface YRawYjsWriteData {
  /**
   * `'raw-write'`: a transaction not the binding's changed the content under
   * its root. `'remote-in-write'`: another client's insertions appeared
   * inside one of the binding's own write transactions (`origin` is that
   * client's id), which the binding does not read as a remote change.
   * Development builds only, and not a complete detector: a remote deletion
   * there, or a remote update applied inside an app's outer `transact` the
   * write joins, is not reported.
   */
  readonly reason: 'raw-write' | 'remote-in-write';
  /** The binding's root, by its name in the document (`'lexical-y'`). */
  readonly root: string;
  /**
   * What the transaction changed first under the root: a text format
   * (`'format'`, `key` its name), a node attribute (`'attribute'`, `key`
   * its name) or other content (`'content'`, `key` null).
   */
  readonly kind: 'format' | 'attribute' | 'content';
  readonly key: string | null;
  /**
   * `'raw-write'`: the transaction origin's constructor name (`'null'` for
   * none). `'remote-in-write'`: the other client's id, as a string.
   */
  readonly origin: string;
}

/**
 * @experimental `data` of an `UNSYNCED_VALUE_WARNING`: `property`
 * (`'<type>.<field>'` or `'NodeState <key>'`) holds a value that is not plain
 * JSON, so it is not synchronized.
 */
export interface YUnsyncedValueData {
  readonly reason: 'not-json';
  readonly property: string;
}

/** The `data` of each code. */
interface YWarningDataByCode {
  [UNSUPPORTED_LAYOUT_WARNING]: YUnsupportedLayoutData;
  [UNKNOWN_NODE_TYPES_WARNING]: YUnknownNodeTypesData | YUnreadableContentData;
  [STORAGE_MISMATCH_WARNING]: YStorageMismatchData;
  [SELF_CHECK_WARNING]: YSelfCheckData;
  [RECOVERED_READ_WARNING]: YRecoveredReadData;
  [RECOVERED_WRITE_WARNING]: YRecoveredWriteData;
  [NESTED_FALLBACK_WARNING]: YNestedFallbackData;
  [UNSYNCED_VALUE_WARNING]: YUnsyncedValueData;
  [RAW_YJS_WRITE_WARNING]: YRawYjsWriteData;
  [UNSUPPORTED_SLOTS_WARNING]: YUnsupportedSlotsData;
  [UNSUPPORTED_CONFIG_WARNING]: YUnsupportedConfigData;
  [UNSUPPORTED_EDIT_WARNING]: YUnsupportedEditData;
  [UNSUPPORTED_SCHEMA_WARNING]: YUnsupportedSchemaData;
}

/**
 * @experimental The `data` of the warnings with code `C`: its variants (and
 * YOtherWarningData) for a code this version knows, `unknown` for another.
 */
export type YWarningData<C extends string = string> =
  C extends YKnownWarningCode
    ? YWarningDataByCode[C] | YOtherWarningData
    : unknown;

/**
 * The `data` this version emits under code `C`, besides the conditions it
 * reports as `'other'` (see UNSUPPORTED_EDIT_WARNING).
 */
export type YEmittedWarningData<C extends YKnownWarningCode> =
  YWarningDataByCode[C];

/**
 * @experimental A warning the binding passes to the editor's `onWarn`: a
 * `LexicalWarning` whose `code` decides the type of its `data`.
 * `YWarning` (any code) is open: its `data` is `unknown` until narrowed.
 * Narrow it with `isYWarning(value, code)`, which gives `YWarning<code>`,
 * then switch over `data.reason`, `'other'` included. Comparing the code
 * alone does not narrow `data`: after `isYWarning(value)`,
 * `value.code === SELF_CHECK_WARNING` leaves `value.data` unknown, since
 * the code is open and TypeScript narrows `data` by `code` only in a closed
 * union. Write `isYWarning(value, SELF_CHECK_WARNING)` instead.
 */
export type YWarning<C extends string = YWarningCode> = LexicalWarning & {
  readonly code: C;
  readonly data: YWarningData<C>;
};

/**
 * Internal (not exported, for the same reason as YKnownWarningCode): the
 * warnings this version reports, one member per code.
 */
export type YKnownWarning = {
  [C in YKnownWarningCode]: YWarning<C>;
}[YKnownWarningCode];

const CODES: ReadonlySet<string> = new Set<YKnownWarningCode>([
  UNSUPPORTED_LAYOUT_WARNING,
  UNKNOWN_NODE_TYPES_WARNING,
  STORAGE_MISMATCH_WARNING,
  SELF_CHECK_WARNING,
  RECOVERED_READ_WARNING,
  RECOVERED_WRITE_WARNING,
  NESTED_FALLBACK_WARNING,
  UNSYNCED_VALUE_WARNING,
  UNSUPPORTED_SLOTS_WARNING,
  UNSUPPORTED_CONFIG_WARNING,
  UNSUPPORTED_EDIT_WARNING,
  UNSUPPORTED_SCHEMA_WARNING,
  RAW_YJS_WRITE_WARNING,
]);

/**
 * @experimental Whether `value` (what the editor's `onWarn` receives) is a
 * warning of the binding's: with `code`, one with that code, its `data`
 * typed by it; without, any of its codes (an open YWarning, whose `data` a
 * later comparison of its `code` does not narrow: pass the code here).
 */
export function isYWarning<C extends YKnownWarningCode>(
  value: unknown,
  code: C,
): value is YWarning<C>;
export function isYWarning(value: unknown): value is YWarning;
export function isYWarning(value: unknown, code?: unknown): boolean {
  if (!(value instanceof LexicalWarning) || !CODES.has(value.code)) {
    return false;
  }
  // A code that is not a string (an array method's index) is no code.
  return typeof code !== 'string' || value.code === code;
}

/** A warning found outside a binding's own state (class derivation, values). */
type WarningNote = {
  [C in YKnownWarningCode]: {
    readonly code: C;
    readonly message: string;
    readonly data: YEmittedWarningData<C>;
  };
}[YKnownWarningCode];

const noted = new Set<string>();
const notes: WarningNote[] = [];

/**
 * Note a warning about a class, once per message in the process: what is
 * found about a class is cached with it, so it is found once, by whichever
 * binding derives the class first, and it is true of every editor that
 * registers the class. Every binding reports it once, where its editor has
 * the class (see `notesSince`). A warning about a value goes through
 * `$noteValue` instead.
 */
export function noteOnce<C extends YKnownWarningCode>(
  code: C,
  message: string,
  data: YEmittedWarningData<C>,
): void {
  if (!noted.has(message)) {
    noted.add(message);
    notes.push({code, data, message} as WarningNote);
  }
}

/**
 * The notes made since a binding last took them (`seen` of them, oldest
 * first), and the new count. The list only grows by distinct messages, so it
 * stays as small as the set of classes warned about.
 */
export function notesSince(
  seen: number,
): [notes: readonly WarningNote[], seen: number] {
  return [notes.slice(seen), notes.length];
}

/**
 * Who reports a warning about a value: the binding (a headless call's
 * included) whose own read, write or seed is running (see `withValueNotes`).
 */
export interface ValueNoteCollector {
  noteValue<C extends YKnownWarningCode>(
    code: C,
    message: string,
    data: YEmittedWarningData<C>,
  ): void;
}

let valueCollector: ValueNoteCollector | null = null;
/** The collector of each started binding, by its editor. */
const editorCollectors = new WeakMap<LexicalEditor, ValueNoteCollector>();

/**
 * Run `fn` with `collector` taking the warnings about values found in it,
 * then put back the collector that was active before (another binding's,
 * when one binding's work runs inside another's: a transaction on a shared
 * document, an update of another editor; or the same one, re-entered).
 */
export function withValueNotes<T>(
  collector: ValueNoteCollector,
  fn: () => T,
): T {
  const prev = valueCollector;
  valueCollector = collector;
  try {
    return fn();
  } finally {
    valueCollector = prev;
  }
}

/**
 * Make `collector` take the warnings about values found in an update or a
 * read of `editor` (its binding's transforms, an update its binding queued,
 * which Lexical runs once the binding's own work has returned, even inside
 * another binding's work), until the returned function is called.
 */
export function registerEditorValueNotes(
  editor: LexicalEditor,
  collector: ValueNoteCollector,
): () => void {
  editorCollectors.set(editor, collector);
  return () => {
    if (editorCollectors.get(editor) === collector) {
      editorCollectors.delete(editor);
    }
  };
}

/** The editor of the running Lexical update or read, if there is one. */
function $activeEditor(): LexicalEditor | null {
  if (INTERNAL_getActiveEditorState() === null) {
    return null;
  }
  try {
    return $getEditor();
  } catch (_e) {
    // A state read without its editor (`editorState.read(fn)`).
    return null;
  }
}

/**
 * Note a warning about a value (a NodeState value or a property that is not
 * plain JSON): true of one document only, so it goes to the binding whose
 * own work met the value, which reports each message once. That is the
 * binding of the editor whose update or read is running (the value is read
 * from that editor's state, so it is that binding's document, whichever
 * binding's work the update runs inside), else the active collector's (a
 * binding's Yjs work, which runs without an active editor; see
 * withValueNotes). Found outside any binding's work, it is noted for the
 * process as a class note is (`noteOnce`), so that it is not lost.
 */
export function $noteValue<C extends YKnownWarningCode>(
  code: C,
  message: string,
  data: YEmittedWarningData<C>,
): void {
  const editor = $activeEditor();
  const collector =
    (editor && editorCollectors.get(editor)) ?? valueCollector ?? null;
  if (collector !== null) {
    collector.noteValue(code, message, data);
  } else {
    noteOnce(code, message, data);
  }
}
