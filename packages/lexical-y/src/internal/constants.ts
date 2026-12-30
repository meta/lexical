/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The names and versions a document is recognized by: the shared root's
// default name, the layout record (see LAYOUT_PREFIX), and the older
// layouts' roots.

/**
 * @experimental The default name of the shared root, which `@lexical/yjs`
 * clients never write to (they use `root` and `root-v2`).
 */
export const DEFAULT_ROOT_NAME = 'lexical-y';
/**
 * Prefix of the root attributes that record the layout versions a document
 * needs (internal): `lexical-y:<version>` = true, one per version. The record
 * only grows: a writer records a version in the same transaction as the
 * first content that needs it (a new document's layout before its
 * content), so no client receives that content without it, and the binding
 * never deletes one. A reader takes the highest version recorded, so two
 * clients that upgrade a document at once agree on it. Any change to how a
 * stored shape is read is a new version.
 */
export const LAYOUT_PREFIX = 'lexical-y:';
/**
 * @experimental The newest layout version this binding reads and writes.
 */
// Typed `number`, not its literal: a later release raises it, and code that
// names its type must not stop compiling (so do MIN_LAYOUT and SEED_LAYOUT).
export const LAYOUT_VERSION: number = 4;
/**
 * The layout every document this binding writes records (`lexical-y:4`):
 * every name the binding writes on text is stored as paired runs (an end
 * naming its opener, or a `[]` opener; see Ident), flat NodeState
 * (`s:<key>`) included. A new document records only this version; a
 * migrated one keeps its earlier records beside it.
 */
export const IDENTITY_LAYOUT_VERSION = 4;
/**
 * @experimental The oldest layout version this binding reads and writes: layout
 * 4 only. A root below it binds read only (UNSUPPORTED_LAYOUT_WARNING,
 * `'older'`), showing its content, until it is migrated (see
 * @lexical/y/migrate, @lexical/y/migrate/3to4); the migration runner's default
 * target.
 */
export const MIN_LAYOUT: number = 4;
/** The first layout version (the oldest a record can name). */
export const BASE_LAYOUT_VERSION = 1;
/**
 * @experimental The layout a new document's seed records (written by
 * `initialize()` and `seedYState`): what a client sends as `seed` in the
 * handshake of @lexical/y/server, so an authority admits a seeder of a
 * pristine room only at its own seed layout (D22).
 */
export const SEED_LAYOUT: number = IDENTITY_LAYOUT_VERSION;
/**
 * The root attribute a migration records (see @lexical/y/migrate and
 * YMigrationEpoch): `{v: 1, kind: 'layout', layout, client, clock, step,
 * revision}` (and an optional `schema`), where `(client, clock)` is the id
 * of the transition's first newly written item. Outside the layout records'
 * namespace (LAYOUT_PREFIX); each migration replaces it with its own, and
 * nothing else writes it. Readers accept fields they do not know; another
 * `v`, or a known field that is not well formed, opens the document read
 * only, as a malformed layout record does.
 */
export const EPOCH_KEY = 'lexical-y-epoch';
/**
 * Prefix of the root attributes that declare a feature the root's content
 * needs (`lexical-y-require:<feature> = true`, grow-only, the feature id an
 * opaque string). A reader that does not support every required feature, or
 * finds a requirement that is not well formed (an empty id, a value other
 * than true), opens the root read only: it shows it, keeps it and never
 * rewrites it. This release supports no feature. Any other `lexical-y-*`
 * attribute it does not know is kept and ignored.
 */
export const REQUIRE_PREFIX = 'lexical-y-require:';
/**
 * Prefix of the root attributes that record the versions of the app's own
 * schema (`schemaVersion`: its node types and their stored fields) that
 * wrote to a document (internal): `lexical-y-schema:<version>` = true, one
 * per version. Like the layout record, it only grows: a client records its
 * version in the same transaction as its first write to the document (a new
 * document's before its content), undo never deletes it, and a reader takes
 * the highest, so two clients that write at once agree on it. A client whose
 * `schemaVersion` is lower opens the document read only.
 */
export const SCHEMA_PREFIX = 'lexical-y-schema:';
/**
 * Whether root attribute `name` holds a value of the root node, its
 * NodeState (`s:`, D142) or a field of it (`p:`, D155; one a later release
 * adds included): not a record of the binding's, and not content.
 */
export const isRootValue = (name: string): boolean =>
  name.startsWith('s:') || name.startsWith('p:');
/** The roots of the Yjs 13 bindings' layouts. */
export const LEGACY_ROOTS: readonly string[] = ['root', 'root-v2'];
