---
sidebar_position: 2
---

# Yjs 14 (`@lexical/y`)

:::warning Experimental

`@lexical/y` is experimental: every export is marked `@experimental`, and
`@y/y` (Yjs 14) is itself a release candidate. Pin both versions. The
document layout carries a version, so a client that meets a newer layout
opens the document read only instead of misreading it.

`@experimental` is not an exception to API compatibility. Once released,
the public API and its types change only additively: no export is removed or
renamed, and no published migration step or revision is removed or changes
what it writes. Stored layouts are the exception while the package is
experimental: a release may stop reading an older one, and rooms stored in
it then need a server-side migration (see
[Layout upgrades](#layout-upgrades)).

:::

`@lexical/y` is a collaboration binding for Lexical on Yjs 14 (the `@y/y`
package). It is separate from `@lexical/yjs`, the Yjs 13 binding that the
[React guide](./react.md) uses: the two use different Yjs libraries and
different document layouts, and a document uses one or the other.

## Start here

1. `const doc = createYDoc()`: the shared document, for your provider.
2. `yCollab({doc, schemaVersion, synced, onStatus})` in the editor's
   `dependencies` (`createYBinding(editor, {...})` for an editor built
   without extensions).
3. Connect your provider, sending `collab.handshake(generation)` before any
   sync message.
4. `collab.markSynced()` after its first sync.
5. `collab.freeze()` when the server says the room moved on (a stale
   generation): store what it returns before any reload.
   [`@lexical/y/offline`](#offline-local-persistence-and-edits-that-did-not-sync)
   does this for you, with local persistence and a replay.

```ts
import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  createYDoc,
  Y_DEFAULTS,
  yCollab,
  YCollabExtension,
  type YStatus,
} from '@lexical/y';
import {defineExtension} from 'lexical';

// Bump it when you add, remove or change a node class or its fields.
const SCHEMA_VERSION = 1;
const showStatus = (status: YStatus) => {
  // Tell the user when the document is read only, and why (status.cause).
};

const doc = createYDoc();
const editor = buildEditorFromExtensions(
  defineExtension({
    dependencies: [
      RichTextExtension,
      yCollab({
        doc,
        history: Y_DEFAULTS.history, // the default
        onStatus: status => showStatus(status),
        root: Y_DEFAULTS.root, // the default
        schemaVersion: SCHEMA_VERSION,
        synced: false, // markSynced() after the provider's first sync
      }),
    ],
    name: 'app',
  }),
);
const {collab} = getExtensionDependencyFromEditor(
  editor,
  YCollabExtension,
).output;
// Connect `doc` to a Yjs 14 provider, sending collab.handshake(generation)
// (null for a client with no local state) first; then, after its first sync:
collab.markSynced();
```

The sections below describe the binding in full, with the earlier setup
(`createYCollabConfig`, `binding.initialize()`), which keeps working.

## When to use it

Use `@lexical/y` for a **new** collaborative editor that can run Yjs 14 on
every client and on its server:

- **Concurrent edits keep each other's text.** A paragraph, heading or list
  item is stored as its characters followed by a marker, and a link as a
  format over the characters it wraps. Splitting or joining a paragraph,
  changing its type, indenting a list item, or linking text keeps the
  characters, so what a collaborator types at the same time is not lost.
- **Smaller documents.** Enter, Backspace, heading and list changes write
  only a marker or its attributes.
- **No React or DOM requirement.** The binding is a Lexical extension, so it
  works with any framework and in a headless editor.

Stay on `@lexical/yjs` when you have documents stored in its layouts (see
[Moving from `@lexical/yjs`](#moving-from-lexicalyjs)), when your server or
other clients cannot move to Yjs 14, or when you need the
`LexicalCollaborationPlugin` React API.

## Install

```bash
# @lexical/rich-text, @lexical/list and @y/websocket are for the example
# below; use the extensions and the provider your app needs.
npm i --save-exact @lexical/y @lexical/extension lexical \
  @lexical/rich-text @lexical/list @y/websocket@4.0.0-rc.2 \
  @y/y@$(npm view @lexical/y peerDependencies.@y/y)
```

**`@lexical/y` supports exactly one Yjs version: install the `@y/y`
version it names** (its exact peer dependency, also exported as
`SUPPORTED_YJS_VERSION`), and only one copy of it. npm's `latest` tag points
at an older release candidate, so name the version: the command above asks
npm for it (`npm view`). The exact version is
enforced by that peer dependency: `@y/y` exposes no version at run time, so
`@lexical/y` cannot compare it there. What it checks at run time is the
Yjs it writes through: `createYDoc`, `YBinding` (and so `YCollabExtension`)
and the headless helpers check, once per app, that the `@y/y` they loaded
provides the exports, fields and events the binding uses, and throw a
`YUnsupportedYjsError` before anything is written when it does not (each
entry, `@lexical/y/migrate` and `@lexical/y/server` included, throws its
own copy of the class, so match it by its `code`,
`'@lexical/y/unsupported-yjs'`, rather than with `instanceof` across
entries):

- `data.reason: 'changed-internals'`: the app runs a `@y/y` without
  something the binding uses (pnpm only warns about an unmet peer
  dependency, and npm installs one with `--legacy-peer-deps`); `data.found`
  lists what differs.
- `data.reason: 'other-copy'`: the document (or `root`) comes from a second
  copy of `@y/y`.

A release candidate older than `14.0.0-rc.25` (npm's `latest` among them)
fails earlier, when the app is built or loaded, because it lacks the
`Node` export: esbuild reports `No matching export in
"node_modules/@y/y/src/index.js" for import "Node"` (other bundlers word it
their own way), and native ES modules throw `SyntaxError: The requested module
'@y/y' does not provide an export named 'Node'`. One that provides
everything the binding uses passes the check (`14.0.0-rc.25` to `rc.29`
do), and so would a later one that kept the same shape with different
behaviour, which is why the peer dependency names one version.

The fix in every case is the same: install `@y/y@<data.supported>` once
(`npm ls @y/y` shows one version, deduped) and create documents with
`createYDoc`. There is no option to skip the check. The check makes two
scratch documents, once, and each draws a client id: a test that seeds
Yjs's randomness to replay documents sees the random ids of later
documents shift (give those documents explicit client ids).

The type declarations `@y/y` ships do not type-check on their own (an
upstream issue): if you run `tsc`, set `skipLibCheck: true`. Lexical's types
also need TypeScript 5.2 or later with `moduleResolution` set to `bundler`,
`node16` or `nodenext`. With an older setting (`node`, `node10`), TypeScript
reads a stub instead, and every import fails with "Module '@lexical/y' has
no exported member" rather than an error that names the setting.

- **Keep every Lexical package of your app on the same version.** Install
  them in one command, as above. Each `@lexical/y` depends on the `lexical` of
  its own version, so a `lexical` from another version puts
  [two copies of Lexical](/docs/concepts/one-lexical-per-app) in the app.
- **Use the nightly for what is not released yet.** This guide follows `main`,
  so it can describe something the latest release does not have. To get it,
  write `@nightly` after the name of every Lexical package in the command,
  the one inside `npm view` included. An app already on the nightly stays on
  it until the next release: the command above would take it back to the
  latest release.
  Not in 0.54.0: `binding.detachUndo()`, NodeState stored on the root, the
  [root's direction, alignment and indent](#the-roots-direction-alignment-and-indent),
  [lists whose items hold blocks](#lists-whose-items-hold-blocks) and
  [`compactYEmptyRuns`](./y-server.md#compacting-empty-format-runs).
- **Known problem in 0.54.0.** With the `@y/y` it needs (14.0.0-rc.29), a
  client's document can emit an update that cannot be decoded
  ([yjs/yjs#825](https://github.com/yjs/yjs/issues/825)): every peer fails to
  apply it, and that client can no longer sync or store its state. It is rare
  (a long soak session hit it once). Reload such a client from the server's
  state. The nightly has the fix (14.0.0-rc.31), and so will the next release.
- **Name the version of the `@y/*` packages you install.** The `latest`
  tags of `@y/websocket` (4.0.0-0) and `@y/protocols` (1.0.6-0) are builds
  for the earlier `yjs@14.0.0-*` prereleases, not `@y/y`: npm installs that
  `yjs` next to `@y/y`, and the provider then applies updates to your
  document with a second copy of Yjs that `@lexical/y` is not tested with.
  The release candidates that peer on `@y/y` (`@y/websocket@4.0.0-rc.2`,
  `@y/protocols@1.0.6-rc.1`) are the ones the Lexical playground is tested
  with. `npm ls yjs` should show no `yjs@14.0.0-*` (a Yjs 13 `yjs` for
  `@lexical/yjs` documents is fine).

## Set up an editor

`YCollabExtension` connects an editor to a Yjs document. It also provides
collaborative undo (`UNDO_COMMAND` and `REDO_COMMAND` undo only this
client's changes), so leave out `HistoryExtension`: the two conflict. Any
Yjs 14 provider can carry the document; this example uses `@y/websocket`.

```ts
import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {ListExtension} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {createYCollabConfig, createYDoc, YCollabExtension} from '@lexical/y';
import {WebsocketProvider} from '@y/websocket';
import {defineExtension} from 'lexical';

const doc = createYDoc();

const editor = buildEditorFromExtensions(
  defineExtension({
    dependencies: [
      RichTextExtension,
      ListExtension,
      // schemaVersion, layoutUpgrade, synced and onYStatus are required:
      // see "Versioning your schema" and "Layout upgrades". layoutUpgrade
      // null: no server migrates this provider's stored documents, so one
      // below the floor opens read only. An app whose server migrates
      // passes createYServerLayoutUpgrade() and sends its handshake.
      createYCollabConfig({
        doc,
        layoutUpgrade: null,
        // Show the user a read-only document and its cause.
        onYStatus: status => showStatus(status),
        schemaVersion: 1,
        // binding.initialize() after the provider's first sync.
        synced: false,
      }),
    ],
    name: 'my-app/editor',
  }),
);
editor.setRootElement(document.getElementById('editor'));

const {binding, status} = getExtensionDependencyFromEditor(
  editor,
  YCollabExtension,
).output;

const provider = new WebsocketProvider('wss://example.com', 'my-room', doc);
provider.once('sync', () => {
  // Writes the editor's content if the document is new; otherwise the
  // editor shows the shared content.
  binding.initialize();
});
```

:::warning Initial content must be the same on every client

`binding.initialize()` writes this client's initial content into a new
document. When two clients open a new document at once, each writes its
own, and the document keeps one copy only if the two are identical: a
welcome line with the user's name, a template with random block ids, or a
`$initialEditorState` that differs between app versions shows twice, with
no warning. Create such documents in one place instead, on the server with
[`seedYState`](./y-server.md), and have clients start empty (see "Initial
content with random values" in [Limits](#limits)).

:::

- Create the document with **`createYDoc`** (`createYDoc(stored)` for a
  stored state) and hand it to the provider: it turns Yjs's format cleanup
  off before anything is applied to it. In a plain `new Y.Doc()` the
  cleanup deletes format items the binding keeps for concurrent edits
  (already before the binding is attached, when a state is applied first),
  and that write reaches every client. So `doc` takes no other document,
  and the binding is read only on one that has the cleanup on (see
  [Warnings](#warnings)).
- The editor stays **read only** until the document has been read and
  found writable. `status` is a signal: `'pending'`, then `'active'`, or
  `'readonly'` when the binding cannot write the document safely (a newer
  version of your app wrote to it, a newer layout, a node type this editor
  does not register, stored content its classes throw on; a
  [warning](#warnings) says why).
  Register the same node classes on every client. A read-only editor keeps
  showing the document: what a local update changes there (code that calls
  `editor.update()`, as the editor is not editable) is not written and is
  read again, with a warning (`UNSUPPORTED_EDIT_WARNING`); once the
  document cannot be read at all, the editor shows what it showed before
  the update again. A binding that went read only to keep showing a change
  it cannot store (a slot, see
  [How content is stored](#how-content-is-stored)) leaves later updates as
  they are too.
- `binding.initialize()`, called after the provider's first sync, writes the
  editor's content into an empty document (an `editor.update()` still
  pending is part of it). Two clients that initialize the same content in a
  document at once write it once, when they would write the same items
  (clients with different block id configurations, or different
  `schemaVersion`s, write different ones, so the content shows twice). Root
  NodeState in the initial content is written right after it in the same
  transaction, but is not part of the content's bytes, so it does not keep
  the content from merging: equal root
  NodeState is written once, and different values of one key resolve as two
  writes of that key do. That
  holds for a root inside another shared type and for a root that held
  content before, when both clients loaded the same state of the document
  (the initial content of such a root is written on a copy of the whole
  document, a cost that grows with the other content the document holds;
  seed large documents in one place instead). The editor then shows the content as stored, as
  every reader does (a line break written inside a text node shows as a
  line break node), with its selection kept (a node selection keeps its
  nodes, found by the Yjs identity they are stored or shown by: a node's
  item, a line's marker, a text node's first character, and for a list or
  a link the first of those inside it). It
  does nothing on a document that already has content, and it refuses a
  document whose `@lexical/yjs` roots hold content.
- The binding starts once the editor has its initial state
  (`$initialEditorState`, and what extensions write while they register),
  so that state is only ever the content of an empty document. On a
  document that has content (an editor built again on the same document, a
  document loaded from a cache before the editor), the editor shows the
  document and writes nothing. `binding.initialize()` called before the
  binding starts (from an extension's `register`) runs when it starts. An
  extension that depends on `YCollabExtension` and changes content in its
  own `afterRegistration` makes an edit, as an update made after
  `buildEditorFromExtensions` returns does.
- Pass `synced: true` instead when the document is already loaded (a test,
  an editor bound to a stored state, `createYDoc(stored)`): the extension
  initializes as soon as the binding starts.
- Several `editor.update()` calls made in one task are committed, written
  and sent together, as in any Lexical editor. Once the editor has
  committed in a task (an update an app's listener queues after a commit),
  an update that changes content commits at once, as with `discrete: true`,
  so that a remote change the provider applies in the same task finds no
  local update waiting to be written; so does one made while the binding
  has updates of its own waiting. An update a mutation listener makes while
  Lexical notifies a commit's listeners commits after them instead; a
  remote change applied in the same task meanwhile is read after it is
  written. A remote change a provider applies
  synchronously in the same task as updates made before any commit is
  integrated before them, and they are written after it, on the document as
  it was before that change, which they were made on: their edits land
  where they were made, and the change is read after them (providers that
  apply changes from network or channel events never do this). A remote
  change applied inside an update (in `editor.update()`, a command, a
  transform or a listener) is read after that update has committed and been
  written, in a commit of its own tagged `COLLABORATION_TAG`; where the
  update commits nothing or throws, a microtask after `editor.update()`
  returns.
- To seed or convert a document on a server, use `seedYState` (see
  [Server-side editing](./y-server.md)).

Configure the extension with `createYCollabConfig(input)`, whose input
(`YCollabInput`) requires `doc`, `schemaVersion`, `layoutUpgrade`, `synced`
and `onYStatus`; every other option is optional, so options a later release
adds never break it. (`YCollabConfig`, what
`configExtension(YCollabExtension, ...)` takes, keeps its fields; any field
a later release adds to it is optional too. A config's fields cannot be
required by its type, so the extension throws at build when `onYStatus` is
left out, and the `@lexical/y-collab-status` rule of
`@lexical/eslint-plugin`, in its recommended config, reports
`configExtension(YCollabExtension, {doc, ...})` without it.)

| Option | Default | |
| -- | -- | -- |
| `doc` | (required) | The Yjs document, from `createYDoc`. |
| `layoutUpgrade` | (required) | How documents below `MIN_LAYOUT` are upgraded: `createYServerLayoutUpgrade()` (the document's server migrates them on load) or `null` (they stay read only). See [Layout upgrades](#layout-upgrades). |
| `schemaVersion` | (required) | The version of your editor's nodes: registered node classes, their fields and NodeState. Bump it when you add, remove or change one, not on every release. An integer from 1: see [Versioning your schema](#versioning-your-schema). The extension throws without one. |
| `synced` | (required) | `true`: initialize as soon as the binding starts (the document already holds what the server has: headless, tests, loaded from storage). `false`: call `binding.initialize()` after the provider's first sync; until then the editor is not editable. Never `true` to make a pending editor editable: the editor's initial content would be written into a document that has not synced, and duplicate on merge. (`configExtension(YCollabExtension, ...)` keeps `false` as its default.) |
| `onYStatus` | (required) | Called with the binding's `YStatus` when it changes, the cause of a read-only status included: show it to the user. Read only with `unstorable-change`, the editor holds an edit the document does not, until the app takes it (`collab.freeze()`). `null` only where the app reads the extension's `yStatus` output signal instead (the same value). |
| `root` | `doc.get('lexical-y')` | The shared root to bind. |
| `captureTimeout` | `500` | Undo capture timeout in ms; `null` turns collaborative undo off. |
| `selfCheck` | `false` | Reads every local write (and every container a remote change rebuilt) back from Yjs and compares it with the editor; a mismatch is a `'@lexical/y/self-check'` [warning](#warnings). A debugging aid: turn it on in tests and development builds. |
| `selfCheckSample` | `1` | The fraction of changes the self-check samples: local writes, and remote changes (where a sampled check that finds the editor differing from the shared content also reads those containers again). |
| `convert` | `false` | Initialize even when a `@lexical/yjs` root has content. |

Only a client's own edits are written. A client that loads a document or
applies a collaborator's change writes nothing back. The binding's refresh
of list numbering, which runs after a client reads content and after its
own edits, runs the list classes' own transforms (not those an app
registers) and writes nothing: every client derives the same numbers from
the same document. The update Lexical makes when a transform is registered
while a document is open (it runs the transform over the whole document, as
a table plugin that pads ragged tables or recomputes column widths when it
mounts, or mounts again, does) is no one's edit either: it writes nothing,
and the binding reads what it changed again, so the editor keeps showing
what is stored; the author's next edit of that content makes the change, and
writes it. Wherever the transform is registered (inside an update, in a
listener, in a read), that update runs once the editor is idle, as an
update of its own, never committed with an edit; the transform itself is
registered at once, so an edit made before then runs it on what it changes,
and is written. Transforms registered in a row in one microtask (a plugin
host enabling plugins in a loop) share one such update; each microtask that
registers some makes its own (a host that awaits between plugins). A
listener that registers a transform after every commit makes a new one each
time. After 100 such updates before the event loop turns, the binding drops
the next ones with a development warning (Lexical caps updates that
listeners keep queuing the same way), so those transforms do not run over
the existing document. With [`BlockIdExtension`](/docs/extensions/block-ids), the blocks
a remote change brings without a unique id are named as they are read, from
the document (see [Block IDs](/docs/collaboration/block-ids)), so there is
nothing to name after a read. BlockIdExtension's naming update, when one
still follows a commit, may set attributes or delete. An element's text
format and style are stored where no text is below it (an empty paragraph,
one holding only inline decorators), and the naming update writes them
there as any update does; where text is below it, Lexical's reconciler
derives them on each client, and the naming update's change of them is not
written (read again). Anything else it changes is not written and is read
again (a development warning names the change). After the naming update is
written, the binding compares the part of each container it touched with
what a fresh reader shows for the document there, and reads that container
again where they differ, so that no shape the rules above miss leaves the
editor showing what is not stored. Every client's editor shows the
document: the binding reads remote changes without running transforms, and
a transform never rewrites what a client read.

`YCollabExtension` configures `BlockIdExtension` with
`repairTransforms: false`, so that its naming update sets ids and nothing
else. With `true` (the extension's default, which an editor that uses
`YBinding` directly gets unless it sets the option), the naming update would
also run transforms over what a remote change brought, and what they derive
(the start of a list they split) can disagree between clients, which would
then show different content. So the binding fails closed: when it finds
`repairTransforms: true`, it writes nothing, is read only and warns
(`@lexical/y/unsupported-config`). Set it to `false` there too. An update
another listener queues in the same listener phase as the naming update is
committed with it and counts as part of it: what it inserts is not written,
and the editor reads it back as stored.

A line that concurrent edits leave without its marker (text typed into a
paragraph a collaborator removed) has no stored id: every client derives the
same one from the document (the Yjs id of its first character), and the edit
that next changes the line stores it. A naming update that changes such a
line's content is not written, as only a marker (an insert) could keep it:
the editor reads it again. So does any block stored without an
id, or with an id an earlier block stores too (from its marker, its node (a
list stored as a node included), or for another list or a wrapper item, its
first item). Each list level owns its state: a list
that is not an identified block (a nested list, by default) keeps no block
id, nor one that a list it is inside holds, and when concurrent edits split
a list in two (both parts' items still carry its id), the second part reads
with an id derived from its first item. A list item that holds a nested list
derives one from that list's first item only where it is an identified block
(a root-only `$isIdentifiedBlock` identifies none), as the client that made
it shows. Every client reads these the same
way, and the next edit there stores them.

Without the extension API, `new YBinding(editor, doc, options)` does the
same (`options.schemaVersion` is required there too, and so is
`options.onStatus`: a function that shows the user the status, or `null`
where code of your own reads `binding.status`): call `binding.start()` to connect it once the editor has its initial
state (an update made after it, on a document that has content, is an
edit), `binding.initialize()` after the first sync, and `binding.undo()` /
`binding.redo()` for undo. An undo puts back the selection from before the
step it undoes (as `HistoryExtension` does), and a redo the one from when it
was undone. Called while the editor
is updating (from a command handler, an update or its `$onUpdate`), it runs
right after that update commits, in an update of its own.

An app that unmounts an editor while its document stays live (switching
tabs) and binds a new editor to the same document and root can hand the undo
history over, detaching it right before `binding.dispose()` and adopting it
in the new binding:

```ts
// Null when there is no history to hand over (no undo, not started, or
// already detached or disposed).
const handle = binding.detachUndo();
binding.dispose();
const next = new YBinding(editor, doc, {
  ...options,
  undo: handle === null ? undefined : {adopt: handle},
});
```

The new binding goes on with the same undo and redo stacks (and the same
`UndoManager` object), and the format items their steps read stay kept from
garbage collection in between, so a collaborator's change that deletes them
while no editor is mounted does not change what an undo does. Each step keeps
its selection across the handoff: an undo puts back the one from before its
step, and a redo the one from when it was undone. Until a binding adopts it,
the history captures and undoes nothing, also a write with an origin or in a
scope the app added to the `UndoManager`. `detachUndo()` tells the binding's
editor it has nothing to undo or redo (`CAN_UNDO_COMMAND`,
`CAN_REDO_COMMAND`), so call it outside a read. A handle is adopted once, by
one binding on the same document and root (anything else throws);
`handle.dispose()` releases what it keeps when nothing will adopt it, and
destroying the document releases it too. Listeners, origins and scope an app
added to the `UndoManager` stay on it: remove them with the editor. Only
`new YBinding` takes a handle (`undo.adopt`): `YCollabExtension`, `yCollab`
and `createYBinding` do not yet, though their bindings can `detachUndo()`.

`binding.getCursor()` and `binding.$resolveCursor()` convert the selection
to and from Yjs relative positions for an awareness-based cursor UI; the
binding does not render remote cursors itself.
`getCursor()` returns plain JSON, so it can go in the awareness state the
provider shares. While a remote change is not read yet (one applied inside an
update, or one an app's own document observers see before the binding has
read it), `getCursor()` takes the positions, and `$resolveCursor()` resolves
them, in a Yjs transaction that changes nothing and emits no `update` (the
document's transaction observers, `afterAllTransactions` included, see it);
called again from those observers, or from those of any transaction being
cleaned up, they open no other:

```ts
// Share this client's selection.
editor.registerUpdateListener(() => {
  provider.awareness.setLocalStateField('cursor', binding.getCursor());
});

// Find where each collaborator's selection is.
provider.awareness.on('change', () => {
  for (const [clientID, state] of provider.awareness.getStates()) {
    if (clientID === provider.awareness.clientID || !state.cursor) {
      continue;
    }
    editor.read(() => {
      const points = binding.$resolveCursor(state.cursor);
      if (points === null) {
        // The text the cursor was in is gone: remove its caret.
        return;
      }
      // Lexical points ({key, offset, type}): draw the caret from them here,
      // for example at editor.getElementByKey(points.anchor.key).
    });
  }
});
```

To tear a client down (a test, a closed tab in a single-page app), dispose
of the editor, which disconnects the binding, and destroy the provider and
the awareness it created: `provider.destroy()` leaves the awareness's
timers running, which keeps a Node process from exiting.

```ts
editor.dispose();
provider.destroy();
provider.awareness.destroy();
```

### Warnings

The binding reports to the editor's `onWarn` (set it on your root
extension, see [Errors and warnings](/docs/extensions/defining-extensions#errors-and-warnings)).
Each warning is a `LexicalWarning` with a stable `code` and typed `data`.
`isYWarning(error, code)` narrows it to `YWarning<code>`, whose `data` is
that code's, and `data.reason` says which case it is; `isYWarning(error)`
alone narrows it to the open `YWarning` (any code, `data` unknown).
Comparing the code afterwards does not narrow `data`, because the code is
open and TypeScript narrows `data` by `code` only in a closed union: write
`isYWarning(error, SELF_CHECK_WARNING)`, not
`isYWarning(error) && error.code === SELF_CHECK_WARNING`. A
`switch (error.code)` does not narrow `data` either: check each code you
handle with `isYWarning(error, CODE)`, then fall back. Every
code's `data` may also be `{reason: 'other', detailCode, details?}`: a
condition a later version reports under an existing code. Handle it, and
keep a fallback for codes you do not know (`YWarningCode` is open: the
package exports no closed list of codes, so a switch over them always
needs a fallback). The `message` is
for developers (what happened and what to do): render your own text from
`code` and `data`.

| Constant | Reported when | `data` (`reason`: other fields) |
| -- | -- | -- |
| `UNSUPPORTED_SCHEMA_WARNING` | A client of a newer version of your app (a higher `schemaVersion`) wrote to the document, on open or mid-session; see [Versioning your schema](#versioning-your-schema). Read only. | `'newer'`: `found`; `'malformed'`: `key`, `found`. All: `supported` (your `schemaVersion`) |
| `UNSUPPORTED_LAYOUT_WARNING` | The layout is one this version cannot read, or one below `MIN_LAYOUT` (`'older'`, once per read-only period: an expected state for an app whose server migrates, so handle it in `onWarn`), or the root requires a feature this version does not support (`'requires'`, see the wire format). Read only. | `'newer'`: `found`; `'older'`: `found`, `min`, `upgrade`; `'requires'`: `features`; `'malformed'`: `key`, `found`; `'missing'`, `'removed'`; `'legacy-roots'`: `roots`. All: `supported` |
| `UNKNOWN_NODE_TYPES_WARNING` | The document has node types the editor cannot build: types it does not register, however they are stored (a link class it lacks too), or content its classes throw on; or the document could not be read at all (`'unreadable'` with empty `types`, the cause in `error`). Read only. | `'unregistered'`, `'malformed-slot'`: `types`; `'unreadable'`: `types`, `error` |
| `STORAGE_MISMATCH_WARNING` | A node type is stored in a way its class cannot be (one warning per type), including a stored line that a node replacement builds as a class that cannot be stored as a line: the binding could not write edits to it. Read only. | `'declaration-changed'`: `type`, `stored`, `declared`, and `replacement` (the replacement's type) when a node replacement causes it; `'malformed'`: `type`, `key`, `found` |
| `UNSUPPORTED_SLOTS_WARNING` | Named slots where the document cannot store them. Not written; read only. | `'stored-host'`, `'root'`: `types` |
| `UNSUPPORTED_CONFIG_WARNING` | `BlockIdExtension` with `repairTransforms: true`, or a document with Yjs's format cleanup on (not from `createYDoc`), see [Set up an editor](#set-up-an-editor); or a document below `MIN_LAYOUT` with no `layoutUpgrade` declared (`'missing-layout-upgrade'`, with the `'older'` layout warning, see [Layout upgrades](#layout-upgrades)). Nothing is written; read only. | `'repair-transforms'`: `options`; `'cleanup-formatting'`; `'missing-layout-upgrade'` |
| `NESTED_FALLBACK_WARNING` | A class that declares a line, format or group is stored as a node of its own (see [How content is stored](#how-content-is-stored)). Reported by every binding whose editor registers the class, once per binding, class and reason. | `'merge-override'`: `type`, `method`; `'undeclared-properties'`: `type`, `properties`; `'inline-slots'`, `'inline-incomplete-schema'`, `'type-name'`, `'merge-incomplete-schema'`, `'merge-slots'`, `'group-children'`, `'group-state-merge'`, `'group-incomplete-schema'`: `type` |
| `UNSYNCED_VALUE_WARNING` | A property or NodeState value is not plain JSON, so it is not synchronized. Reported only by the binding, or headless call, whose own read or write met the value (not by the bindings of other documents in the process), once per binding and property. | `'not-json'`: `property` |
| `UNSUPPORTED_EDIT_WARNING` | A local update changed the editor while the binding is read only (`'read-only'`, reported once each time it goes read only), or, on an active binding, a write refused at write time because the layout or schema record changed inside its transaction (`'refused-at-write'`, each such write, not retried; the binding may stay active, so it is not a read-only state). Not written; what it changed is read again, or, once the document cannot be read, the editor shows again the last state it showed before the update. With `'held-composition'`, the binding stays active: a local change that inserts no character would have deleted or left behind text a collaborator wrote in the line being composed with an IME, which the composition holds back; it is not written and is read again (undone): every non-character change in the refused update, including NodeState, is undone, and the composition goes on. A change that inserts a character is always written. With `'unstorable'`, a written local update left an empty text node Lexical keeps (not mergeable simple text), which the document does not store (each such update): the update is written, and the container holding the empty node is read again. With `'other'` and `detailCode: 'held-line-retokenize'`, the binding stays active: a local update re-typed the line being composed (a transform's tokens for it, such as a code highlighter's) while the composition's hold shows that line as a block its shared counterpart no longer is (a collaborator changed its type, or joined it into the line before it); the re-typing is not written, the rest of the update is, and the line is read again as stored; its transforms then run again on it as the composer's own edit, and what they change in that line, in place, is saved (once per composition; see [Limits](#limits)). | `'read-only'`; `'refused-at-write'`: `record` (`'layout'` or `'schema'`, see below); `'held-composition'`; `'unstorable'`; `'other'`: `detailCode` (`'held-line-retokenize'`) |
| `SELF_CHECK_WARNING` | The self-check (`selfCheck`) found the editor and the document disagree. | `'local'`, `'remote'`: `problems` |
| `RECOVERED_READ_WARNING` | A change could not be read; the editor was rebuilt from the document. | `'remote-change'`, `'reread'`: `error` |
| `RAW_YJS_WRITE_WARNING` | Development builds only: a local transaction that is not the binding's (nor a Y.UndoManager's) changed the Yjs content under the binding's root, which is private and unsupported for direct writes (see [Wire format](#wire-format)), or another client's insertions appeared inside one of the binding's own write transactions, which is unsupported (see [Wire format](#wire-format); remote deletions there, and updates applied inside an app's outer `doc.transact`, are not detected). Once per binding and origin (once per binding for the second); nothing else happens. | `'raw-write'`: `root`, `kind` (`'format'`, `'attribute'`, `'content'`), `key`, `origin` (the origin's constructor name); `'remote-in-write'`: `root`, `kind` `'content'`, `key` null, `origin` (the other client's id) |
| `RECOVERED_WRITE_WARNING` | A local change could not be written; the document was rewritten. | `'local-change'`: `error` |

`'refused-at-write'`'s `record` names the admission family that refused the
write: `'layout'` (the layout record, the epoch or a feature requirement) or
`'schema'` (a schema record). Its two values never grow: the layout is
checked first, so when both refuse it says `'layout'`, and a later family
arrives as `reason: 'other'` with a `detailCode`. The warning describes the
refused write only and promises nothing about the binding's later status:
read `binding.status` (or `onStatus`) for that. The binding stays active
when the record was put back, and goes read only, with its own warning,
when it was not.

A read-only banner of your own, from the fields:

```ts
import {
  isYWarning,
  UNSUPPORTED_LAYOUT_WARNING,
  UNSUPPORTED_SCHEMA_WARNING,
  type YWarning,
} from '@lexical/y';
import {defineExtension} from 'lexical';

function banner(warning: YWarning): string | null {
  if (isYWarning(warning, UNSUPPORTED_SCHEMA_WARNING)) {
    return warning.data.reason === 'newer'
      ? t('doc.reloadForNewerVersion')
      : t('doc.cannotOpen');
  }
  if (isYWarning(warning, UNSUPPORTED_LAYOUT_WARNING)) {
    switch (warning.data.reason) {
      case 'newer':
      case 'requires':
        return t('doc.needsNewerApp');
      case 'older':
        return t('doc.beingUpgraded');
      default:
        // 'malformed', 'missing', 'removed', 'legacy-roots', 'other'
        return t('doc.cannotOpen');
    }
  }
  // ...
  return null;
}

defineExtension({
  // ...
  name: 'my-app/editor',
  onWarn(error) {
    if (isYWarning(error)) {
      showBanner(banner(error));
      log(error.code, error.data);
    } else {
      console.warn(error);
    }
  },
});
```

- Warnings arrive once a change has been applied in full: never from inside
  a Yjs observer or transaction. A handler that throws does not affect
  syncing; its error is rethrown in a microtask.
- Without a handler, Lexical's default `onWarn` applies: it throws in
  development (each warning shows up as an uncaught error) and calls
  `console.warn` in production.
- Codes are never renamed or reused; new ones may be added, and a new
  condition under an existing code arrives as `reason: 'other'` with its
  `detailCode`. So a handler keeps a fallback for both; a `switch` over a
  code's `reason` that handles `'other'` stays exhaustive across releases.

## Versioning your schema

Your app's node types and the fields they store are its document schema.
`schemaVersion` (required, on `YCollabExtension` and in the
[headless config](./y-server.md#api)) is its version: the version of your
editor's nodes (registered node classes, their fields and NodeState). Start
at 1, and bump it when you add, remove or change one, not on every
release. Ship each
release's clients with the version of the schema they were built with.

- **What is recorded.** A client records its version in the document with
  its first write there (an edit, `initialize()` of a new document, a
  `seedYState` or an `editYState`), in the same Yjs update, so no one
  receives that write without it. Opening a document records nothing; an
  update your app or one of its extensions makes as the document opens (a
  value it assigns on open) is a write, and records the version. The
  record only grows (undo never removes it), and two versions that write at
  once both record theirs: every client reads the highest.
- **What an older client sees.** A client whose `schemaVersion` is lower
  than the highest recorded opens the document read only (`status`
  `'readonly'`, as for a newer layout) and reports
  `UNSUPPORTED_SCHEMA_WARNING` with `{reason: 'newer', found, supported}`.
  It keeps showing the document and the newer clients' edits, and what code
  changes in its editor is not written (see
  [Set up an editor](#set-up-an-editor)). This also happens mid-session,
  the moment a newer client's first write arrives: the older client keeps
  what it shows and its edits made until then, and turns read only. It is
  read only for good; reloading the newer app makes it editable. Servers
  behave the same way: an older `editYState` or `readYState` refuses with
  a `YHeadlessError` (`'read-only'`) that carries the warning, and writes
  nothing.
- **What an equal or newer client does.** It edits as before. It keeps the
  fields, text formats and NodeState it does not declare when it edits a
  node, so a field you remove in a newer version is kept for the documents
  that have it (see [Changing the layout and migrating](#changing-the-layout-and-migrating)).
- **When to bump.** Adding, removing or renaming a node type, adding or
  removing a stored field, changing what a field's values mean, or anything
  else an older client would show or edit wrongly. A change that touches no
  stored data (rendering, commands) needs no bump. When in doubt, bump: an
  older client then only loses the ability to edit documents a newer one
  wrote to, never what they hold. Keep reading the node types and values
  older versions stored, also once you have converted your documents: an
  older client can still write them until it learns of the newer version,
  which for edits made offline can be much later (see "Older app versions"
  in [Limits](#limits)). An app that never bumps keeps today's
  behavior between versions (see "Older app versions" in [Limits](#limits)).
- **Rendering the warning.** The message is for developers.
  Render your own banner from `code` and `data`, for example "This document
  was edited with a newer version of the app. Reload to get the latest
  version." (see the banner example in [Warnings](#warnings)). Where the
  newer version also added node types or changed how one is stored, the
  binding reports `UNKNOWN_NODE_TYPES_WARNING` or
  `STORAGE_MISMATCH_WARNING` after it: prefer the schema warning in your
  banner, it says what to do.

## How content is stored

`@lexical/y` does not copy the Lexical tree node for node. Each container
(the root, a table cell, a collapsible's content) is one Yjs sequence of
characters, `¶` markers and nested nodes. Splitting a paragraph, changing its
type or linking a word then only writes a marker or an attribute, and the
characters a collaborator is typing into stay where they are. Three rules
decide how a node is stored.

**1. A block that holds text is its text followed by a `¶` marker.** The
marker carries the block's type, fields and NodeState; text formats are
attributes of the characters.

```mermaid
block-beta
  columns 6
  l1["Lexical"] h["Heading (h2)"]:2 p["Paragraph"]:3
  l2["@lexical/y"] s1("Title") m1["¶ heading<br/>tag: h2"] s2("Hello ") s3("world<br/>bold") m2["¶ paragraph"]
  style l1 fill:none,stroke:none
  style l2 fill:none,stroke:none
```

_The heading and the paragraph above, as one sequence._

**2. Lists and links have no node of their own.** A list is rebuilt from its
items, whose markers carry the list's type and the item's level, and a link
is an attribute over the characters it wraps.

```mermaid
block-beta
  columns 5
  l1["Lexical"] i1["List item<br/>in a bullet list"]:2 i2["List item<br/>in a nested bullet list"]:2
  l2["@lexical/y"] s1("One") m1["¶ list item<br/>bullet, level 0"] s2("Two") m2["¶ list item<br/>bullet, level 1"]
  style l1 fill:none,stroke:none
  style l2 fill:none,stroke:none
```

_A nested list: the second item's marker says level 1._

```mermaid
block-beta
  columns 4
  l0["Lexical"] p["Paragraph"]:3
  l1[" "] t1("'Read the '") lk["Link to lexical.dev<br/>'docs'"] e[" "]
  l2["@lexical/y"] s1("Read the ") s2("docs<br/>link: lexical.dev") m1["¶ paragraph"]
  style l0 fill:none,stroke:none
  style l1 fill:none,stroke:none
  style l2 fill:none,stroke:none
  style e fill:none,stroke:none
```

_A link: the characters carry its URL._

**3. Everything else is a node of its own**, with its fields as attributes:
tables, rows and cells, decorators, custom containers. An element holds its
own sequence.

NodeState on the root (`$setState($getRoot(), …)`, where Lexical keeps
document-level values such as a title) is stored on the root itself, one
attribute per key, and reaches every client, a fresh load and a server's
headless read. Each key merges on its own: two collaborators who set
different keys at once both keep theirs, and when they set the same key,
one value wins on every client. A set-valued state (`arraySetValue`) merges
by member, as on any node. A key holding one object (or one JSON string)
is one value: two collaborators who change different entries of it at once
keep one of the two. Where collaborators edit entries independently (a list
of options, say), use a set-valued state or one key per entry. Keep values
that belong to one client (its own view settings, say) out of root
NodeState: every collaborator gets them.

#### The root's direction, alignment and indent

`$getRoot().setDirection()`, `setFormat()` and `setIndent()` are stored too,
one root attribute per field, and reach every client, a fresh load and a
headless read. Two collaborators who set different fields at once both keep
theirs, and when they set the same field, one value wins on every client. The
root's `textFormat`, `textStyle` and `style` are not stored: Lexical shows
nothing for them on the root, and its JSON leaves them out.

They belong to the document, not to one person's view:

- **For one person's direction** (their own language, say), leave the root's
  unset: each block then takes its own from its text (`dir="auto"`). To lay
  out every such block from right to left for that person, use CSS on an
  element around the editor, `.my-rtl [dir="auto"] { direction: rtl }`;
  setting `dir` on that element moves no block.
- **What you set before the content arrives is replaced** by what the document
  holds, unset included, and is not written. In a new document it is part of
  the initial content, and everyone gets it. Set after it, it is a change for
  everyone, written once, and only where it differs.
- **A code block follows it too.** With the root right to left, `const a = 1;`
  shows its semicolon on the left: give the code block a direction of its own,
  `codeNode.setDirection('ltr')`.
- **JSON saved before Lexical 0.35.0 has one that nobody chose.** The editor
  then wrote the direction of the document's text on the root. Loaded into a
  new document it reaches everyone, and a block without a direction of its own
  (a line that was empty, one pasted later) follows it instead of its text.
  Clear `root.direction` in that JSON first, or call
  `$getRoot().setDirection(null)` after loading it, unless you want it.
- **Never keep it at one value from an update listener** (`if (direction !==
  mine) editor.update(…)`). Two open clients that each want another value
  answer each other for as long as both are open, one update per network trip,
  and the document grows. The same listener on any block does the same. A
  RootNode transform that sets it does not answer a collaborator's change, but
  sets it again with each of its own edits, so the direction changes back and
  forth as people type.

```mermaid
block-beta
  columns 5
  l1["@lexical/y"] t["Table node"]:4
  l2[" "] r["Row node"]:4
  l3[" "] c1["Cell node"]:2 c2["Cell node"]:2
  l4[" "] a("A") ma["¶ paragraph"] b("B") mb["¶ paragraph"]
  style l1 fill:none,stroke:none
  style l2 fill:none,stroke:none
  style l3 fill:none,stroke:none
  style l4 fill:none,stroke:none
```

_A table: the table, its rows and its cells are nodes of their own, and each
cell holds a sequence._

**Named slots go with the node that holds them.** A block decorator or
custom container that holds content in [named slots](/docs/concepts/named-slots)
(`$setSlot`, as a callout's body or a figure's caption) keeps each slot on
its own node, under the slot's name. The slot's node is a node of its own
too, holding its content as a sequence (a slot that holds one paragraph holds
its text), so collaborators typing in one slot merge as in any container.

```mermaid
block-beta
  columns 4
  l1["@lexical/y"] c["Callout node<br/>slot:body, slot:title"]:3
  l2[" "] b["Body node"]:2 t["Paragraph node"]
  l3[" "] a("Note") ma["¶ paragraph"] x("Title")
  style l1 fill:none,stroke:none
  style l2 fill:none,stroke:none
  style l3 fill:none,stroke:none
```

_A callout with two slots: its body holds a paragraph, its title one line._

Only a node of its own can hold slots: a slot set on a paragraph, heading or
list item (stored as a marker), a link (a format) or a list (rebuilt from its
items) cannot be stored, so the binding writes nothing of that change, warns
(`@lexical/y/unsupported-slots`) and goes read only rather than drop it. A
class that declares `slots` in `$config()` is always stored as a node of its
own.

Custom nodes follow the same rules, from the
[node structure](/docs/serialization/#node-structure) their class declares: a
block that declares `children: 'inline'` is stored like a paragraph, an
inline element that declares `inline: true` and `mergeAdjacent` like a link,
and anything else as a node of its own. Properties a class keeps outside its
`$config` schema and NodeState are not synchronized; for a class that
declares a line, a format or a group, the binding warns about such
properties on its instances and stores it as a node of its own.
`describeStorage(editor)` lists how each node type is stored. The first write
of a type records its kind, so a later client whose class declares something
else keeps the recorded kind or opens read only. A node replacement
(`{replace, with, withKlass}`) builds stored nodes as another class: where a
read builds a stored line as a class that cannot be stored as a line (a
container class, such as a quote that holds blocks, replacing a quote stored
as a line, or a replacement written the classic way, with a hand-written
`exportJSON`, which is stored as a nested node), the document opens read only (`STORAGE_MISMATCH_WARNING`, with
`replacement`), since edits to it could not be written. Migrate the stored
content before such a replacement reaches its clients: reseed it from its
JSON, which stores the replacement's own type, and bump `schemaVersion` so
older clients stop writing. The stored names are
specified in the
[package README](https://github.com/meta/lexical/tree/main/packages/lexical-y#wire-format-layout-1).

### Lists whose items hold blocks

With `ListItemBlocksExtension` (`@lexical/list`), every list item of the
editor is a `BlockListItemNode`: its text in a head paragraph, then any
blocks it holds (more paragraphs, a table, a code block, a quote),
`li > paragraph block*`. A list item without extra blocks is stored as
before, so a document needs no migration:

- The item and its first paragraph are one line, whose marker carries the
  item's fields (type, indent, checked, alignment, direction, block id).
  Each block after it is a line or node of its own, stored right after the
  item, that names the item it belongs to. `describeStorage` shows
  `listitem: line` and `list: group`, as for items without blocks.
- The first extra block written in a document records that it needs a reader
  of such blocks. An older release, or an editor without the extension, then
  opens the document read only and changes nothing. A document whose items
  hold only text stays editable in all of them. Register the extension in
  every client before any of them adds a block to an item.
- The item owns its line's fields: alignment, direction and NodeState set on
  the head move to the item, and every reader shows the head as a plain
  paragraph with the item's text format and style.
- Tab, Enter in the head, list type changes, removing the list and joining an
  item into the one before it write markers alone: what collaborators type in
  the item's blocks is kept.
- A block whose item a collaborator deleted at the same time shows as a block
  of its own. Undoing the delete puts it back in the item.
- A list in a shadow-root quote (or in another container that declares inline
  content), and a list of a class that `describeStorage` shows as `nested`, is
  stored as a node of its own. Its items hold blocks the same way, and a block
  whose item is gone shows there as a list item of its own. If someone edits
  such a paragraph or heading, or adds, removes or moves an item or a block of
  the list, before the delete is undone, it can stay an item of its own, as
  plain text.
- Do not use the extension with the nightlies from `0.54.1-nightly.20261223.0`
  until the first one that includes the fix for the lists above. In those
  lists, these builds show an item's blocks as items and lose words: an edit
  beside an item that holds blocks can delete it for everyone. They do so to
  the other clients of a room too, also where those run a later release.

## Wire format

The Yjs content under the binding's root is private to the binding: the
root, its record keys (`lexical-y:<n>`, `lexical-y-schema:<n>`,
`lexical-y-epoch`, `lexical-y-require:<feature>`, any `lexical-y-*`
attribute) and every node, marker, format and state key below it. It is
documented so servers and tools can read stored documents; writing it
directly with Yjs is unsupported. Change a document through the editor,
`editYState` (on a server) or a migration step. In development builds the
binding reports a local transaction of another origin that changes the
content under its root with `RAW_YJS_WRITE_WARNING` (once per origin;
Y.UndoManager steps and remote updates are not reported). It is a
diagnostic, not a complete detector: it judges a transaction by its origin
and locality, and only once the binding has read its document (not while
it is pending). Applying another client's update inside one of the binding's own
write transactions (from a `beforeTransaction` handler, for example) is
unsupported too: Yjs merges it into that transaction, which the binding does
not read as a remote change, and the write can delete what it inserted and
write it again as its own. Apply remote updates outside the binding's
transactions, as providers do from `'update'` handlers and network messages.
Development builds report another client's insertions inside the binding's
own write transaction, once per binding (`RAW_YJS_WRITE_WARNING`,
`'remote-in-write'`); a remote deletion there, and a remote update applied
inside an app's outer `doc.transact` that the binding's write joins, are not
detected. A transaction the binding also wrote in (an editor edit or
`binding.undo()` inside your `doc.transact`, which joins it) is never
reported, so a raw write of yours in that same transaction is not reported
either: the check may miss a raw write, never flag the binding's own.

The diagrams below use the stored names. The package README specifies them
exactly:
[layout 1](https://github.com/meta/lexical/tree/main/packages/lexical-y#wire-format-layout-1).

**Layout 1.** A container's sequence holds characters, `¶` markers and
nodes of their own. A marker holds the line's type in `t` (left out for a
paragraph), its fields as `p:<field>` and its NodeState as `s:<key>`. Text
formats are ranges over the characters: `f:<format>` for a text format, and
`w:<type>` for an inline element stored as a format, such as a link. A node
of its own is a `b:<type>` child that holds its own sequence (`c: b` when it
holds blocks), and each of its named slots as an attribute `slot:<name>`
whose value is the slot's `b:<type>` node. A root may also declare features
its content needs (`lexical-y-require:<feature>`): a reader that does not
support one opens the root read only and keeps it as it is, and the
migration runner does not migrate it (`'unsupported-feature'`). Releases
before this one ignore these attributes and would still edit such a root:
a writer that adds a requirement also raises the layout record, or relies
on its server's fence to keep those clients out. The root also
records the layout versions the document needs
(`lexical-y:1`, a record that only grows) and, per type, the storage kind its
first write chose (`k:<type>`). The root node's own NodeState is a root
attribute `s:<key>` per key (a set-valued state, `s:<key>\u001f<member>` per
member), next to these records, and its direction, alignment and indent are
`p:direction`, `p:format` and `p:indent`.

```mermaid
block-beta
  columns 9
  l0["Root"] r1["lexical-y:1: true"] r2["k:heading: line"] r3["k:paragraph: line"] r4["k:link: format|url,…"]:2 r5["k:callout: nested"]:3
  l1["Sequence"] s1("Title") m1["¶<br/>t: heading<br/>p:tag: h2"] s2("Read the ") s3("docs<br/>w:link: {url: …}") s4("now<br/>f:bold: true") m2["¶<br/>s:color: red"]
  block:cb:2
    columns 2
    n1["b:callout<br/>c: b, p:tone: info"]:2
    n2("Note") n3["¶"]
  end
  style l0 fill:none,stroke:none
  style l1 fill:none,stroke:none
```

_A heading, a paragraph with a link, a bold word and a NodeState value, and
a custom container (`callout`) that holds a paragraph, in layout 1._

**Layout 4** (what this release writes) stores format runs as pairs. A
write's run of a text format, a link, a text field, a text node's type, a
comment id or a NodeState value on text is an opener (the value, or `[]` for "no value") and an end that
names its opener by id, so a reader knows which write each end belongs to.
Concurrent formats of one key nest instead of cutting each other short:
when one collaborator's run ends, the run another collaborator opened
around it shows again. Layout 3 introduced the pairs; layout 4 stores a
NodeState value on text (`s:<key>`) the same way, so every name the
binding writes on text has one mechanism. The package README specifies it:
[layout 3](https://github.com/meta/lexical/tree/main/packages/lexical-y#wire-format-layout-3)
and
[layout 4](https://github.com/meta/lexical/tree/main/packages/lexical-y#wire-format-layout-4).

## What changes when you turn on collaboration

Because a paragraph, heading or list item is stored as text followed by a
marker, it can only hold inline content: text, line breaks, links and inline
decorators. Stock Lexical does not stop a block from ending up inside one, so
`YCollabExtension` adds
[`NodeStructureExtension`](/docs/serialization/#node-structure), which
rewrites such shapes into ones the binding can store. The client whose edit
makes such a shape rewrites it in that edit (or, for an update that ran
without transforms, right after it), and the rewrite only moves content:
nothing is deleted. In the diagrams below, a box holds the boxes under it.

**A block inside a paragraph is split around**, so the block keeps its type.
The same holds for a heading, code block, nested quote or table inside a
quote or list item.

```mermaid
block-beta
  columns 7
  b["Before"]:3 space a["After"]:3
  p["Paragraph"]:3 arr<["&nbsp;"]>(right) p1["Paragraph"] tb2["Table"] p2["Paragraph"]
  t1("'ab'") tb["Table"] t2("'cd'") space u1("'ab'") space u2("'cd'")
  style b fill:none,stroke:none
  style a fill:none,stroke:none
```

**A heading inside a link becomes a heading holding the link.**

```mermaid
block-beta
  columns 3
  b["Before"] space a["After"]
  p["Paragraph"] arr<["&nbsp;"]>(right) h2["Heading"]
  l["Link"] space l2["Link"]
  h["Heading"] space t2("'Docs'")
  t("'Docs'") space space
  style b fill:none,stroke:none
  style a fill:none,stroke:none
```

**Paragraphs inside a quote become lines of one quote**, joined by line
breaks, as HTML's `<li><p>a</p><p>b</p></li>` already imports. Paragraphs
inside a list item become lines of the item the same way.

```mermaid
block-beta
  columns 6
  b["Before"]:2 space a["After"]:3
  q["Quote"]:2 arr<["&nbsp;"]>(right) q1["Quote"]:3
  p1["Paragraph"] p2["Paragraph"] space a2("'a'") br["Line break"] b2("'b'")
  a1("'a'") b1("'b'") space space space space
  style b fill:none,stroke:none
  style a fill:none,stroke:none
```

**A block decorator inside a list item splits the list**, as inserting a
horizontal rule into a list item does. In a numbered list, the numbering
continues: the second list starts where the first one stopped (an item that
held only the rule goes, and the next item takes its number).

```mermaid
block-beta
  columns 7
  b["Before"]:3 space a["After"]:3
  l["Numbered list"]:3 arr<["&nbsp;"]>(right) la["List from 1"] hr2["Rule"] lb["List from 2"]
  i1["Item 1"] i2["Item 2"] i3["Item 3"] space j1["Item 1"] space j3["Item 2"]
  x1("'a'") hr["Rule"] x3("'b'") space y1("'a'") space y3("'b'")
  style b fill:none,stroke:none
  style a fill:none,stroke:none
```

**Adjacent equal links merge** (same URL, target, rel and title), and so do
adjacent lists of the same type. Nested lists of the same type in adjacent
list items merge too, keeping the first list's start: turning a nested bullet
list into a number list right after another item's nested number list makes
it part of that list. Inline content directly in the root or in a table cell
(text, a link, a mark) is wrapped in a paragraph.

```mermaid
block-beta
  columns 5
  b["Before"]:2 space a["After"]:2
  p["Paragraph"]:2 arr<["&nbsp;"]>(right) p2["Paragraph"]:2
  l1["Link: lexical.dev"] l2["Link: lexical.dev"] space l3["Link: lexical.dev"]:2
  x("'Lex'") y("'ical'") space z("'Lexical'"):2
  style b fill:none,stroke:none
  style a fill:none,stroke:none
```

What this means for your app:

- **Where these shapes come from:** pasted or imported HTML, documents saved
  by an editor without the extension, app code that inserts a block into a
  paragraph, and concurrent edits. The client whose edit makes such a shape
  rewrites it in that edit (or, for an update without transforms, right
  after it). Shapes left by concurrent edits are shown as stored until a
  local edit touches them (see [Limits](#limits)).
- **Only editors with the extension are affected.** Editors without
  `@lexical/y` (or `NodeStructureExtension`) keep these shapes. Shadow
  roots, `OverflowNode` and classes that declare nothing are never rewritten.
- **Some content looks different afterwards.** A quote or list item that
  held paragraphs shows them as lines of one quote or item, a heading or
  code block inside a quote is moved out of it, and a list around a
  horizontal rule becomes two lists, the second numbered on from the first.
  A line feed inside a text node (`setTextContent('a\nb')` from code), of
  any mode (token and segmented text too) or class (a code highlight), is
  stored, and shown on every client, as a line break: the author's text node
  is split into text and line break nodes in the same edit (in its
  normalization, for an update with `skipTransforms`). The parts keep the
  node's format and NodeState; the first keeps its class and mode, the others
  are plain text nodes (as Lexical's `splitText` makes them, so a segmented
  node's parts all are). Each line break keeps the NodeState its line feed
  had (a comment on just the line feed stays). An array property with an
  undefined entry (a table's `colWidths` after a column is inserted past the
  stored widths) is stored with `null` there, which every reader parses as
  the class does (`TableNode`: `0`, as its own JSON round trip gives); the
  author's normalization gives its node that value too, and writes it.
- **To keep blocks inside a container, make it hold blocks.** Declare
  `children: 'block'` on a custom container (a callout that holds
  paragraphs; stray text in it is then wrapped in a paragraph). For a quote,
  use `QuoteContainerNode` (`@lexical/rich-text`, experimental), which
  declares it and is stored as a container, as a table cell is. A
  shadow-root quote, `$createQuoteNode({shadowRoot: true})`, also holds
  paragraphs and is left alone, but its class declares inline content, so it
  is stored as one line with its paragraphs as nodes inside it.

## Edits made by code (agents, tools)

Code that edits a document on someone's behalf (an agent, an import, a
formatter) edits it through Lexical: an editor bound to the document, or
`editYState` on a server, never by writing Yjs under the binding's root
(see [Wire format](#wire-format)). Its edits merge with collaborators best
when they look like a person's:

- **Edit text in place** (insert and delete characters in a text node)
  rather than replacing blocks or whole documents. A replaced block is a
  delete and an insert: in a line such as a paragraph, what collaborators
  type into it at the same time survives, with its own formatting, at the
  start of the new text (typed at the end of the line, it can also stay at
  the end), and the formatting of the replaced characters does not carry
  over; replacing a block stored as a node of its own, such as a table,
  deletes what was typed in it (see [Limits](#limits)). Lexical records the text edits of an
  update while the binding is attached: `TextNode#spliceText`, the
  selection's `insertText` and `removeText` (and the commands built on
  them), splits and merges of text nodes, text typed into a node Lexical
  makes for it, and every node inserted into or removed from a line. The
  binding writes typed and deleted text exactly where it was typed or
  deleted, with or without a caret, and several such edits in one update
  each where it was made: an insert next to equal text (`t5z ` typed
  before `t4z `) or a delete of one of two equal runs keeps every other
  character, so a collaborator's concurrent edit of them stays where it was
  made, and a replacement is written as made. Every other change is placed
  by where it is in the line, not by the node that holds the text (in
  storage a node's type, format and link are attributes of its
  characters): wherever the line's text is unchanged, nodes removed and
  made again, replaced, split, merged, wrapped in a link or unwrapped keep
  their characters (the hashtag plugin, a keyword highlighter or another
  transform making a part of a node again, an entity grown over the word
  after it, two entities made plain text at once), also when the update
  then edits them. Where the line's text changed, the text of nodes made in
  place of removed ones keeps the start and end it shares with the line's
  text as it was, by character, whatever nodes held it (as y-prosemirror
  keeps a text run's), and between two changes every run of unchanged
  words, with the white space around it that the two texts share: a block's
  text nodes made again from its JSON with some words changed write those
  words alone, so a letter a collaborator types into another word of the
  line at the same time stays in that word, and a character a collaborator
  deletes there stays deleted (and is not shown twice when the collaborator
  undoes the delete). A replacement
  replaces whole words, as below, and so does an insertion between two
  letters or digits of a word or a deletion inside one, so that an edit
  computed before it that replaces the old word takes nothing out of the new
  one; an insertion or deletion at a word's edge or next to punctuation
  keeps the old characters, as typed text does, and a concurrent
  replacement of that word takes them out of the new one. A separator alone
  between the changed words and the kept text is written with them, unless
  it was a node of its own (a tab, a line break, a node of spaces). A word
  joined to a changed word through an inline node, with no space between, is
  written again with it, and an inline node made between two changes is new
  where it is put. The words kept are the longest run of words the two
  texts share in the same order, wherever that takes at most 2,048 word
  edits among the words both texts have (words only added, or only
  removed, between a start and an end those words share take none), so
  that the comparison stays linear in the line's length. Where a word
  repeats next to a change, which of its occurrences is kept can differ
  from what the update meant: `aa bb` made again as `aa aa bb` keeps the
  first `aa`, so a collaborator's concurrent edit of the old `aa` lands on
  the first of the two. Beyond 2,048 edits (a line made again with most of
  its words moved), only its common start and end are kept. A word that is
  not kept is written again: one the update moved past kept words, and
  beyond 2,048 edits, every word between the first and the last change.
  Prefer
  these to `setTextContent`, which sets a node's text whole: such a change
  (and a change the browser makes to the DOM text, as an IME composition
  does) keeps the start and end its text shares with the node's old text,
  anchored at the caret, which cannot tell where an edit next to equal text
  was made without one, and between two changes the words the two texts
  share, as text made again keeps them (a word a collaborator deletes there
  at the same time stays deleted; not in an IME composition, and not where
  the editor does not record text edits and the same update also changes
  the node's format or style, which writes the node again:
  [#9666](https://github.com/meta/lexical/issues/9666)). Without a caret that places it (none, or one at
  the end of the node, past the edit or in a later node), an insertion or
  a deletion found that way stays where the diff puts it if both its ends
  are at word edges;
  where that is inside a word, it goes to the first place where both are,
  so it changes no word it does not add or remove (`t1z t2z t3z` set to
  `t1z t3z` deletes ` t2z`, not `2z t`, and a collaborator's concurrent
  delete of `t2z` leaves `t1z t3z`). Text a collaborator types right
  against a word deleted that way at the same time, on the side of the
  separator deleted with it (a space, a tab, a comma, an emoji), ends up
  glued to the word beyond, as it does without this placement on the other
  side (`q9z` typed before `t2z` shows as `t1zq9z`; on a line's first
  word, which has no separator before it, text typed after it). A
  replacement found that way replaces whole words
  (what a collaborator types inside the replaced words at the same time
  lands in one piece at the start of the new text, and the letters the new
  text shares are written again, so a collaborator's formatting of them at
  the same time is not kept), except in an IME composition, a replacement
  that adds or removes an inline node, and text in scripts written without
  spaces (Chinese, Japanese, Thai). The rest of the line is written
  exactly. Text moved into a node stored on its own (an autolink, see
  [Limits](#limits)) is written there anew. No write splits a surrogate
  pair: an edit next to one half of an emoji writes the whole pair again.
  Two inserts at one position at once (an agent inserting at the start of
  a line while a person types there) each stay whole, in the order Yjs
  gives them (by client id), the same on every client.
- **Skip remote changes in listeners that edit.** An app listener that
  changes the document after every update (a character limit that wraps
  the overflow, an auto-formatter) should skip updates tagged
  `COLLABORATION_TAG`: otherwise every client that reads a change makes the
  edit again, and each client's copy of it is kept. The binding tags every
  update it makes itself with `COLLABORATION_TAG`: its reads of remote
  changes, the reads that put back what a follow-up may not write, and its
  refresh of derived list fields (numbering), also on open. So the tag
  tells apart users' own edits, which a listener may act on, from
  everything else. (Lexical's update that runs a newly registered transform
  over the document keeps Lexical's tags; it writes nothing.) An edit an
  app's code makes in the update of a remote change's read, after the read
  (a `TextNode#selectionTransform`, an update queued behind the read), is
  written as that client's change, out of the undo history, once per client
  that reads the change; it runs under `COLLABORATION_TAG` too, so code can
  skip it. It is written as made: the read's update runs no node transforms
  (code appended to a code block there is not highlighted). A
  `SELECTION_CHANGE_COMMAND` a read causes arrives after the read
  has committed, in an untagged update of its own, whose edits are the
  user's.
- **Check what an edit names, then apply it to the current state.** An
  edit planned from an older read (a model's answer arrives seconds later)
  can be wrong once the document has changed, and merging it from that read
  (editing a copy of the read and merging the copy's update into the
  document) converges to text nobody meant: where a collaborator changed
  the same words, both changes end up glued together (`slowswift`); two
  agents making the same edit write it twice (`4.2.2%`); the new text of a
  block a collaborator moved lands where the block was, while the moved
  block keeps its old text; deleting a block a collaborator is typing in
  glues their sentence to the next line. So before you apply an edit, check
  what it names, on the current state:
  - a replacement of words checks only those words, in the block where the
    edit read them (found by its id on the current state): they are still
    there, exactly once;
  - a rewrite or a delete of a block checks the whole block: it still
    exists where it was, unchanged since the read in everything it holds
    (its type, text, formats, style, NodeState and children; compare the
    two blocks serialized whole, not their text). That covers what the
    checking code's schema declares: check with a schema that still
    declares every field stored versions may hold, or a change to a field
    it dropped goes unnoticed;
  - a format or a comment the edit applies to words it names checks those
    words like a replacement, and is applied to them as found on the
    current state, never by offsets from the read;
  - an insert checks that the block it is anchored to still exists.

  Check every edit of a batch before applying any. When every check passes,
  apply the edits to the current state in order, finding each block there by
  id, not in the read, and checking each edit again on the state the ones
  before it leave: when an earlier edit changes a later one's target (its
  words changed or now appear twice, its block deleted or rewritten, a block
  named twice), refuse the whole batch, a conservative rule (an agent sends
  dependent changes as one edit). When one fails, apply none of them, and
  return to the agent every failure: which edit, the reason (the words
  changed or appear more than once, the block changed, the block is gone,
  each also after an earlier edit of the batch), the block's content in the
  current state (not in the discarded edit), and a new read to plan from,
  so that it plans again. Store the
  result only if nothing was stored since the state you checked (a
  compare-and-set); when something was, drop the state and the update
  computed on the older state and run the whole check and edit again on the
  newer one (a few times at most, then refuse back to the agent with a read
  of the state that won): never store or send an update computed on a state
  whose check no longer holds. A check covers only
  what the edit names: a count or a reference elsewhere that a collaborator
  changed meanwhile (a list item deleted while the agent changes "3 open" to
  "4 open") is the agent's to catch, from what changed since its read.
- **Merge from the read only where there is nothing to check.** An append
  (to the end of a document, or a new document), a suggestion a person
  accepts, and an edit addressed by position that cannot be found again on
  the current state (not a format or comment on named words: those are
  checked) can be made on the read and merged: load that read's
  update into a document (`createYDoc(readState)`), bind a headless editor
  to it with `YBinding`, apply the edit there, and apply the update it
  produced (`Y.encodeStateAsUpdate(copy, readStateVector)`) to the live
  document: Yjs merges it with what changed since.

On a server, `readYState` and `editYState` from `@lexical/y/headless` do
both: check the edit with `readYState` on the latest stored state, then run
`editYState` on that same state with the agent's writer, store the state it
returns with a compare-and-set (starting over on a lost race), and send the
`update`; for an edit merged from its read, run `editYState` on the read and
merge its `update` into the latest state (see
[Edits by agents and tools](./y-server.md#edits-by-agents-and-tools)).

## Servers

A Yjs 14 (`@y/y`) server or relay can host the documents when it meets
the requirements below (format cleanup off, updates delivered in causal
order, and for yrs, its version and client ids). Clients of
`@lexical/yjs` write to other roots (`root`, `root-v2`), never to
`DEFAULT_ROOT_NAME` (`'lexical-y'`), so they cannot change a `@lexical/y`
document's content and the server needs no check to keep them out.
To seed, edit or read documents on the server, see
[Server-side editing](./y-server.md).

A server or relay that holds a document in a Yjs `Doc` (to apply clients'
updates to it, store, compact or merge it) creates it with `createYDoc` from
`@lexical/y/server`: Yjs's format cleanup turned off, the stored state
applied, and nothing the binding adds to a client's document (it imports no
Lexical). The package has no relay of its own; that `createYDoc` is what a
relay needs from it:

```ts
import {createYDoc} from '@lexical/y/server';

const doc = createYDoc(stored);
```

A relay that cannot import it turns the cleanup off on a new document
itself (`doc.cleanupFormatting = false`) before it applies anything.

Otherwise, when Yjs applies an update there it deletes format items that
it finds redundant but the clients keep, and the state the server stores
reads differently from what the clients show. The cleanup also costs time
with paired runs: loading a stored document (one `Y.applyUpdate` of its
state into a new `Doc`) takes about 150 ms for 20,000 words with the cleanup
on, against about 19 ms with it off, and about 60 ms against 8 ms for 5,000
words. With the cleanup off, a document loads about as fast as a layout-1
one.

**A relay for `@y/websocket` clients.** The published
`@y/websocket-server` does not fit: its latest version, 0.1.5, depends on
the `yjs@14.0.0-*` prereleases, not `@y/y`, and keeps each room in a plain
`Doc`, with the format cleanup on. The Lexical playground's development
relay,
[`collab-y-server.mjs`](https://github.com/meta/lexical/blob/main/packages/lexical-playground/scripts/collab-y-server.mjs),
is a complete in-memory example (no persistence, authentication or room
eviction) that `@y/websocket` clients connect to at `ws://host:port/<room>`;
drop its test-only `/health` and `/delay` endpoints before you build a relay
on it. It keeps one
document per room, applies what each connection sends to it, and sends the
updates the document emits to the room's connections, in the order it
applied them. It uses `@y/y`, `@y/protocols` (the sync and awareness
messages), `lib0` (their encoding) and `ws`; create each room's document
with `createYDoc()` from `@lexical/y/server` (or set
`doc.cleanupFormatting = false`, as that script does):

```bash
npm i --save-exact @lexical/y @y/protocols@1.0.6-rc.1 lib0@1.0.0-rc.37 ws \
  @y/y@$(npm view @lexical/y peerDependencies.@y/y)
```

To persist a room, load its stored state with `createYDoc(stored)` before
the first connection syncs, and store `encodeStateAsUpdate(doc)` (from
`@y/y`) after the updates it applies, one write at a time per room, so that
an older snapshot never replaces a newer one.

Servers built on **yrs** (y-crdt) need **yrs 0.28 or later**. Earlier
versions read client ids as 32-bit numbers, while Yjs 14 draws 53-bit ones:
an author can receive its own content back as another client's on reconnect
(duplicating it), or lose offline edits.

Deliver updates in causal order: each update after every update it depends
on, from any client. A single relay that every
client sends to and receives from, and that forwards every update to each
client in the one order it received them, whichever client sent it, does
this. A mesh (such as y-webrtc), or
several relays that forward updates on their own, needs causal buffering:
hold an update until every update it depends on has been applied, deletions
included (a state vector alone cannot tell: an update that only deletes
leaves it unchanged). Out of causal order, a
client can see a collaborator's format run on to the end of a line until the
missing update arrives, and an edit it makes in that moment makes the
spread permanent, on every client
([#9645](https://github.com/meta/lexical/issues/9645)).

Causal order includes each client's own order. With Yjs 14.0.0-rc.29 through
rc.31, a client
that receives an update past a gap in another client's clocks (a relay that
reorders and batches updates) can show a character, and anything typed after
it, that a plain `Y.applyUpdate` of that client's own `encodeStateAsUpdate`
keeps pending until the missing updates arrive. `@lexical/y`'s loaders
(`createYDoc(stored)`, the `@lexical/y/headless` helpers, `migrateYState`,
`prepareYRoom`, `sourceView` and `createYQuarantineRecord`) integrate every
struct whose dependencies are present, as the client did, so load stored
states through them rather than with `Y.applyUpdate`. A loaded document can
then also show a struct the encoding client still held pending, when the
bytes cannot tell the two apart; once the missing updates arrive, it ends
byte-identical to a plain load. The repair is checked against the raw Yjs
view, not the editor: the units of every list (characters, embeds, nodes)
with the format attributes in effect, and the map entries (node attributes,
NodeState). A repaired load shows every unit a plain load shows, only units
a plain load or the repair without its rules shows, each with the format
attributes one of them gives it, and each map entry as one of them has it.
When nothing is held back and no entry the document shows is overwritten
(the direct path), that holds as the repair applies, at the same cost as
without the check; otherwise the load is checked on a copy of the document
first, which costs about one more repair and a copy (on long dependency
chains at the apply budget, 1.6 to 2 times the repair), and a candidate that
passes is applied, down to the plain load itself. A run of format items alone is held back while a format item
with the same key stays pending (a format's other end), unless content needs
it, so a format is not opened or closed on its own over text the encoding
client showed otherwise. A format of text the repair integrates can still be
unpaired, and that text's neighbors then show the format running on until
the gap heals, as on any peer that received it alone. The repair is bounded: it makes at most 1,024 suffix applies in one
load (one can integrate many structs, so only pathological input reaches
it), and past that budget the rest stays pending, never lost, and
integrates when its missing updates arrive. The loaders repair stored bytes, not the
live sync path: sync step 2 is the same batched
`encodeStateAsUpdate(doc, stateVector)`, which a provider applies with
`Y.applyUpdate`, so a peer syncing live from such a client still holds that
text pending until the missing updates arrive.

Use **yrs 0.28 or later** (for the 53-bit client ids above). Earlier, yrs
0.23.4 through 0.25.0 can also drop part of a
reconnecting client's delete set when a deleted range starts on a block the
server has already garbage collected: the server keeps content that client
deleted while its changes did not reach the server (offline, a dropped
connection, a reload from local storage), and that client then differs from
everyone else for good, with no warning (fixed in yrs 0.26.0).

## Offline: local persistence and edits that did not sync

`@lexical/y/offline` (experimental) keeps a document on the device and
looks after the edits a server never took. It has two layers, and an app can
use the first alone:

- a **local store** for Yjs 14 documents on IndexedDB, keyed by a document
  key your app chooses and the **epoch** (generation) the document was made
  against. No IndexedDB provider exists for Yjs 14 (`y-indexeddb` imports
  Yjs 13), and none keys by epoch or reports quota and corruption, so the
  store is part of this package. It adds no dependency;
- an **offline session** attached to a binding: it stores edits as they are
  made, lets them sync on a reconnect at the same epoch, and on a moved epoch
  freezes the document (`binding.freeze()`), stores it with its base, and
  reports what changed block by block (`describeUnsyncedEdits`). A replay
  puts the blocks nobody else touched back, and writes every other block
  into the document next to the one it conflicts with (or hands it to your
  handler): [`leftovers`](#blocks-that-cannot-be-replayed-leftovers) is a
  required option, so no edit is left only in a panel an app can forget,
  and so is [`autoReplay`](#which-blocks-are-replayed-autoreplay), so an
  app chooses whether an old copy is merged by itself.

One path serves every way a client comes back. A **reconnect** at the same
epoch syncs the stored document. A room that was **replaced** (reloaded,
restored) or **upgraded** (migrated to a newer layout by its server) has a
new epoch, so the client's copy is frozen, captured into the same store, and
described against the new room; the same happens to a copy a closed tab
left behind. Nothing stored at another epoch is ever merged.

An epoch is whatever your server names a document's incarnation with: a
generation from `@lexical/y/server` (`getYGeneration`), or a relay's counter
that it bumps when it reloads or upgrades a document. It is an opaque string
here (`String(epoch)` for a number); two are compared, never parsed.

### Start here

1. `const opened = await openYOfflineStore({idb: {indexedDB, IDBKeyRange}})`:
   once per page. A browser without IndexedDB returns `'unavailable'`.
2. `const loaded = await loadYOffline({store, key})`, and create the
   document from `loaded.state` when there is one.
3. `const session = attachYOfflineSession({binding, key, epoch:
   loaded.epoch, loaded, offline: {stage, store, persist: 'document'},
   onError, stopSync})`. `loaded` is required (null for a document not
   created from a load), and so is `stopSync`, which disconnects the
   document's provider for good. At `'persist'` and `'replay'` every edit is
   stored as it is made.
4. `const verdict = await session.serverEpoch(epoch)` whenever the server
   names its epoch: before the provider syncs, on every connect and
   reconnect, and when the server says the room was replaced or upgraded.
   `'same'`: sync. `'moved'`: the document is frozen and captured (or
   `verdict.capture` is `null` when it held nothing the server lacked or a
   sibling tab already captured the same restored rows), and `stopSync` was
   called.
5. `verdict.markSynced()` (a `'same'` verdict's) when the server holds
   everything the document holds. Only a confirmed epoch carries it: on a
   document of a replaced room it would make the unsynced edits the base,
   and the capture would hold none of them.
6. On the document the page syncs (a fresh one after a `'moved'`):
   `await recoverYOfflineEdits({..., autoReplay, leftovers})`. At
   `'replay'` it puts back what did not sync: with `autoReplay:
   'replayable'` the blocks nobody changed since are reapplied, and with
   `leftovers: {wrap: wrapLeftoversAsQuote('…')}` every other block is
   written into the document. Its result is what an Offline edits panel
   shows: what was reapplied, and where the rest was inserted.

That order binds, then syncs: the page starts from the store and learns the
epoch from the server afterwards. An app that syncs, then binds (it has the
server's document and epoch before the editor exists) asks for the slot at
that epoch instead, and never meets a moved epoch at attach. It still
confirms the epoch once, for the verdict's `markSynced()`:

```ts
const loaded = await loadYOffline({epoch: serverEpoch, key, store});
const doc = createYDoc(serverState);
if (loaded.ok && loaded.value.state !== null) {
  // The same epoch: the edits this device stored merge into the room.
  applyUpdate(doc, loaded.value.state);
}
const binding = createYBinding(editor, {doc, synced: true /* ... */});
const session = attachYOfflineSession({
  binding,
  epoch: serverEpoch,
  key,
  loaded: loaded.ok ? loaded.value : null,
  offline: {persist: 'document', stage, store},
  onError,
  stopSync: () => provider.destroy(),
});
// 'same' at once: its markSynced() is the one to call on every save.
const verdict = await session.serverEpoch(serverEpoch);
if (verdict.kind === 'same') {
  provider.on('saved', verdict.markSynced);
}
// A slot at an older epoch was not loaded: it becomes a capture here.
const recovered = await recoverYOfflineEdits({
  /* ... */
  autoReplay: {maxBaseAge: 3 * 24 * 3600 * 1000},
  epoch: serverEpoch,
  leftovers: {wrap: wrapLeftoversAsQuote('Offline edits that did not merge')},
  session,
});
```

`serverEpoch` is then for the room being replaced while the page is open.
When the server says the room was replaced without naming the new epoch,
call `session.freeze()` on the live session instead: it freezes the
binding and captures what it holds into the store, as a moved epoch does,
for `recoverYOfflineEdits` on the new document.
Never call it with the epoch of a document the page has not bound: a
different epoch freezes the binding it is given.

Whether the editor is editable before the server answers (offline editing)
is your app's choice, made when it binds: `synced: true` on a stored
document makes it editable at once; `synced: false` waits for the
provider's sync, and the store still keeps what is typed after it.

```ts
import {createYBinding, createYDoc} from '@lexical/y';
import {
  attachYOfflineSession,
  loadYOffline,
  openYOfflineStore,
  recoverYOfflineEdits,
  wrapLeftoversAsQuote,
  type YOfflineStage,
} from '@lexical/y/offline';

// The rollout stage, from your feature flag: 'off', 'persist' or 'replay'.
const stage: YOfflineStage = getOfflineStage();
const key = documentId;

const opened = await openYOfflineStore({
  idb: {indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange},
});
if (!opened.ok) {
  tellOfflineIsUnavailable();
}
// At 'off', load nothing either: the session does not check its epoch then.
const store = opened.ok && stage !== 'off' ? opened.value : null;
const loaded = store === null ? null : await loadYOffline({key, store});
const stored = loaded !== null && loaded.ok ? loaded.value : null;

// Start from the stored document; editable at once here (your choice).
const doc = createYDoc(stored?.state);
const binding = createYBinding(editor, {
  doc,
  onStatus: showStatus,
  schemaVersion: SCHEMA_VERSION,
  synced: stored != null && stored.state !== null,
});
const session = attachYOfflineSession({
  binding,
  epoch: stored?.epoch ?? null,
  key,
  loaded: stored,
  // One value: a store exactly where the stage uses one.
  offline:
    store === null || stage === 'off'
      ? {stage: 'off'}
      : {persist: 'document', stage, store},
  onError: error => showNotSavedOnThisDevice(error.message),
  // Called by the session when the epoch moved: the frozen document never
  // syncs again, whatever the app does with the verdict.
  stopSync: () => provider.destroy(),
});

// When the server holds everything (an acknowledgement of every update),
// the base advances: only a 'same' verdict can say so, so keep its
// markSynced (the latest one) for the provider's acknowledgements.
let markSynced: (() => void) | null = null;
provider.on('saved', () => markSynced?.());

// The server names its epoch (in your handshake, before any sync message,
// and again in a "replaced" event):
async function onServerEpoch(epoch: string) {
  const verdict = await session.serverEpoch(epoch);
  if (verdict.kind === 'moved') {
    // This document is frozen and stored as a capture, and its provider
    // stopped: open a fresh document at `epoch`, and recover there.
    openFreshDocument(epoch);
    return;
  }
  if (verdict.kind === 'same') {
    markSynced = verdict.markSynced;
  }
  provider.connect(); // 'same' (or 'off': do what the app did before)
}
provider.on('sync', () => binding.markSynced());

// On the fresh document, after its first sync:
const recovered = await recoverYOfflineEdits({
  binding: freshBinding,
  config: headlessConfig, // your nodes and schemaVersion, as for editYState
  epoch,
  key,
  // Required: which blocks are written over the document by themselves.
  // Here, those only the user changed, for a copy at most three days old.
  autoReplay: {maxBaseAge: 3 * 24 * 3600 * 1000},
  // Required: where the other blocks go. Here, into the document, after
  // the block each conflicts with, under this label.
  leftovers: {wrap: wrapLeftoversAsQuote('Offline edits that did not merge')},
  session: freshSession, // lets it delete what the server already holds
  stage,
  store,
});
// What was reapplied and inserted (recovered.value[i].replay), to tell the
// user; nothing is left only here.
if (recovered.ok) showOfflineEditsPanel(recovered.value);
```

### Stages

Every call that acts takes the stage, so one flag rolls the feature out:

| Stage       | The session                                                                                  | `recoverYOfflineEdits`                                                              |
| ----------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `'off'`     | Adds no listener, stores nothing; `serverEpoch` answers `{kind: 'off'}`                      | Returns an empty list and touches nothing                                           |
| `'persist'` | Stores every edit as it is made, and freezes and stores a capture when the epoch moved       | Lists each capture with its report, and writes nothing: the captures stay stored (a handler is called with their blocks) |
| `'replay'`  | The same                                                                                     | Also writes each capture into the document, once across tabs, as one undo step: its replayable blocks are applied, and every other block goes to `leftovers` |

`offline` is the stage and the store it uses, one value: `{stage: 'off'}`,
or `{stage: 'persist' | 'replay', store, persist}`, where the required
`persist` says what is stored:

- `'document'`: the whole document always, so the page can open it with no
  connection;
- `'unsynced'`: only while the document holds edits the server lacks:
  nothing while synced, the base and what came since from the first local
  edit, deleted by the verdict's `markSynced()`;
- `'captures-only'`: no edit as it is made (no `update` listener), only a
  capture when the epoch moves while the tab is open. Unsynced edits live in
  the tab alone: a reload, a crash or a closed tab with no connection loses
  them.

`writeDelay` (default `0`): milliseconds to wait for updates to pause before
storing them (at least every ten delays while they do not). `flush()` stores
at once; call it on `pagehide`: what a delay holds back is lost with a
closed tab.

An app that builds its own `YBinding` (not `createYBinding` or
`YCollabExtension`) passes `{binding, status, freeze}` as the binding
(`YOfflineBinding`): its `freeze()` stops the binding and returns its local
edits (`binding.quiesce()` has them), and `status` reads `{kind: 'active'}`
while the room is editable.

### What is stored

A slot per `(key, epoch)` holds a **base** (the state the server is known to
hold, written by the verdict's `markSynced()`) and the updates **since**. The document is
their merge; `hasUnsyncedEdits` is true while anything is stored since the
base. Rows are written one per update (updates that arrive while a write is
in flight go in one row), compacted into one after
`Y_OFFLINE_DEFAULTS.compactAfter` (64), and replaced by a new base at each
`markSynced()`. A document that never synced is stored under a null epoch and
moves to the first epoch the server names.

A key is any non-empty string your app chooses; put what separates
documents in it (`viewer|document|space`). `store.keys()` lists every key
stored, so an app clears another viewer's documents at sign-in with
`store.clear(key, {slots: 'all', captures: 'all'})` for each key that is
not theirs.
`openYOfflineStore`'s `limits` cap the store by refusing writes, never by
evicting: `keys` per group (`group: key => key.split('|')[0]` counts per
viewer) and `bytesPerKey` (rows and captures). A write past one answers
`'limit'`, with `error.limit` naming which.

A load reads a tab's rows while that tab is still open too, so a page shows
what another tab of the document holds. Where those are the only unsynced
edits loaded (`loaded.unsyncedInLiveTabs`), they stay that tab's: it syncs
them, or captures them when it learns its epoch moved, and this page's
session captures nothing of them on a moved epoch unless it edits too. So
a tab left open offline at an earlier epoch is captured once, by itself,
not again by every page that opens the document meanwhile. After a
`'moved'`, load the fresh document with the new epoch
(`loadYOffline({epoch, key, store})`): without it the newest slot is still
the old epoch's, and the page would bind to it again. Each connection counts a key's
bytes from its last read of the key plus what it wrote since, so tabs
writing at once can pass `bytesPerKey` by what the others wrote since.

Two tabs on one key write side by side. Each writing handle holds a Web
Lock (`openYOfflineStore`'s `locks`, `navigator.locks` by default) and
writes rows under its own id, the first of them the whole document, so its
later rows build only on rows it wrote. A handle replaces or removes the
rows it wrote and the rows it loaded whose writer is gone (a closed tab, an
earlier page load), never a live tab's. The tabs do not exchange edits
through the store; a later load holds both. Without Web Locks (`locks:
null`) every other handle counts as live, so earlier page loads' rows stay
until the app clears them.

Nothing here throws for a storage failure. Every call returns
`{ok: true, value}` or `{ok: false, error}`, and `error.code` says what
happened. The error is a union by `code` (and `where`, for `'corrupt'`):
narrow on it to reach the fields that code carries.

| Code            | When                                                              | What to do                                                                                             |
| --------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `'unavailable'` | No IndexedDB (a private window, Node without a fake), or the open did not answer within `openTimeout` (10 s) | Run at stage `'off'` and tell the user edits live in this tab only                                     |
| `'blocked'`     | Another tab holds an older version of the database                | Ask the user to close the other tabs, then open the store again                                        |
| `'quota'`       | The origin's storage is full                                      | Tell the user edits are not saved on this device; editing goes on and the next write stores everything |
| `'corrupt'`     | `where: 'slot'`: a stored row is not what the store wrote, or does not decode; `where: 'captures'`: stored captures are not readable (`error.unreadable` of them) | A slot: offer `error.salvage.state` (the readable rows), then `store.clear(key, {slots: {epoch: error.epoch}, captures: 'none'})`. Captures: `store.clear(key, {slots: 'none', captures: 'unreadable'})` |
| `'closed'`      | `store.close()` ran, or another tab deleted the database          | Open a new store                                                                                       |
| `'limit'`       | The write would pass one of the store's `limits` (`error.limit`)  | Tell the user edits are not saved on this device, or clear documents no longer needed                  |
| `'newer'`       | A stored row was written by a newer release (`error.epoch` names its slot) | Keep it: this tab runs an older release; reload to update it                                           |
| `'failed'`      | Any other IndexedDB failure (`error.cause`)                       | Retry, or tell the user                                                                                |

The session passes each failure to `onError` and keeps what it could not
write queued, so nothing typed is dropped from the page.
`store.clear(key, {slots, captures})` deletes what it names, both choices
required: `slots` is `{epoch}` (one slot, `null` naming the never-synced
one), `'all'` (every slot of the key, other epochs' and other tabs'
unsynced edits included) or `'none'`; `captures` is `'all'`,
`'unreadable'` or `'none'`.

### The base, and what counts as unsynced

A capture's report compares three documents: the user's, the **base** their
edits were made against, and the current one. The session's base is the
document at the last `markSynced()` of a `'same'` verdict: call it whenever the server is known to
hold everything the document holds: persisted by the copy a reload or
replace of the room is seeded from (for a relay in front of a product's
store, the product's save, not the relay's acknowledgement), with nothing
newer in the document since. The document at the call becomes the base, so
an edit made after what was persisted would fold into it, and a later
capture would not list it. Where your provider reports what is persisted,
call it when nothing is left above that; with a relay that acknowledges
nothing, call it on the provider's sync on connect, which leaves a window
(an edit sent in that sync that never arrived is in the base). A base that is older than it could be costs nothing but precision: an edit that did reach the server is in
the current document as the user had it, and such blocks are left out of the
report; a block someone else changed since is not replayable either way.
Without any `markSynced()` the base is unknown, the report judges against the
current document, and nothing is replayable.

### The report and the replay

`recoverYOfflineEdits` first turns every slot left at another epoch (a tab
that closed before it could freeze), or never synced (its base is unknown,
so none of its blocks is replayable), into a capture, then describes each
capture (`describeYOfflineCapture`, which is `describeUnsyncedEdits` without
the blocks the document already holds as the user had them). With
`BlockIdExtension` blocks are matched by id; without it they are matched by
position and nothing is replayable; a block the current document holds
as the user had it is then found by content (as many copies as the user
had, their unchanged blocks first: the report's `shifted`), so one block
added or removed offline does not make every later block a change to
write, and an added copy of a block that is there once is still written.

`replayUnsyncedEdits({binding, report, autoReplay, leftovers, only})` writes a report
into the bound editor in one editor update, which the binding writes as one
undo step. Call it outside an editor update. Nothing of the report is
dropped:

- a **replayable** block (the document still holds it as in the base) is
  applied, when `autoReplay` allows (below): a changed block replaces the current one, an added block goes
  after the nearest block before it that the document holds (before the
  nearest after it when none is left), a deleted block is removed. Each
  block is checked again against the editor as it is at that moment, so a
  block someone changed after the report was made is not overwritten;
- **every other block** the user added or changed goes where `leftovers`
  says (next section): a block both sides changed, one the user changed that
  was deleted since, every block of a report without a base or without block
  ids, a block that changed since the report was made, and a replayable
  block `autoReplay` did not replay.

`only` limits it to the ids given (a panel's button for one block). The
result lists what was `applied`, what was not with why (`notApplied`), the
new ids of the blocks written for the rest (`inserted`, and per place in
`leftovers`), and the ids given to a handler (`handled`).

With `wrap`, call it once per report: a second call, or a panel's Reapply
of a block it already wrote, writes the leftovers again (nothing tells the
copies written from the user's own blocks). `recoverYOfflineEdits` keeps
that record for you (`capture.resolved`). It throws, with nothing written,
when the editor update fails or the binding does not store the update (it
turns read only, as for a wrapper's output the document cannot store, such
as a slot on a paragraph): a result is never the only place of a block.

### Which blocks are replayed: `autoReplay`

A replayable block is one only the user changed, so writing it over the
document loses nothing anyone else typed. But the longer a copy was apart
from the document, the more such a write can undo what happened since
around it, with nothing to show for it: a block someone restructured around,
a section that moved on. So `replayUnsyncedEdits` and
`recoverYOfflineEdits` also take a **required** `autoReplay` (the compiler
names `YAutoReplayRequiredPassReplayableNoneOrMaxBaseAge`; from JavaScript
a call without it throws, with the choices in the message):

- `'replayable'`: every replayable block is written by itself.
- `'none'`: nothing is written over the document; every block the user added
  or changed goes to `leftovers`, so the user sees all of it (with `wrap`,
  inserted next to the current block). A block the user deleted stays, and
  `notApplied` lists it (`'not-auto-replayed'`).
- `{maxBaseAge}`: `'replayable'` for a copy at most `maxBaseAge`
  milliseconds old, else `'none'`. The age is that of the copy the edits
  were made on: `capture.baseAt`, when its base was last known to be on the
  server (the session's `markSynced()`, stored with the base, so a copy
  stored again later, or captured from storage, keeps its age). A capture that has no `baseAt` (one of an earlier
  release, a store of your own) counts as older, and so does a report
  built by `describeUnsyncedEdits`.

```ts
autoReplay: {maxBaseAge: 3 * 24 * 3600 * 1000}, // merge copies up to 3 days old
```

A panel's button for one block passes `autoReplay: 'replayable'`: the user
asked for that block.

### Blocks that cannot be replayed: `leftovers`

`replayUnsyncedEdits` and `recoverYOfflineEdits` take a **required**
`leftovers`, in TypeScript and in Flow. It has no default and no "report
only" value: a call without it does not compile (the compiler names the
type `YLeftoversRequiredPassWrapOrHandle`), and from JavaScript it throws
before anything is read or written, with the fix in the message. An edit
that could not be replayed used to exist only in the result of the call, for
a panel the app had to build; an app that forgot the panel lost it. Now
every such block goes to one of two places:

```ts
import {wrapLeftoversAsQuote} from '@lexical/y/offline';

// 1. Into the document, in the update that replays the rest (one undo step).
leftovers: {wrap: wrapLeftoversAsQuote('Offline edits that did not merge')}
// 2. To your code. Nothing is written: you show them, and you delete the capture.
leftovers: {handle: (blocks, {captureId}) => showInOfflineEditsPanel(captureId, blocks)}
```

**`{wrap, placement?}`** writes them into the document. `wrap(blocks,
context)` returns the top-level blocks to write, as serialized nodes, so an
app can put them in a node of its own (a collapsible "Offline edits that
did not merge · name · time"):

```ts
leftovers: {
  placement: 'after-block', // the default; or 'top'
  wrap: (blocks, {capturedAt}) => [
    {
      type: 'my-collapsible',
      version: 1,
      title: `Offline edits that did not merge · ${userName} · ${new Date(capturedAt).toLocaleString()}`,
      children: blocks.map(block => block.yours),
    },
  ],
}
```

- **Where.** `'after-block'` (the default) writes each block after the block
  of the same id, the one it conflicts with. When that block is gone, it
  goes after the nearest block before it in the user's document that is
  still there, and at the top when none is. Without `BlockIdExtension`
  there is no block of the same id: every block goes at the top. A block that is nested now (a
  list item, a paragraph in a table cell) counts as the top-level block it
  is in. Blocks that go after the same block are given to one call of
  `wrap`. `'top'` writes all of them at the top of the document, in one
  call.
- **New ids.** Every block written gets a new block id, made with the
  editor's `generateId`: nothing written has an id of the document or of
  the capture, so it never collides with the collaborator's block of the
  same id. Ids in `wrap`'s output are ignored.
- **Checked.** `wrap`'s output is checked before it is written: every node
  type must be one the editor has, its JSON must parse, each top-level node
  must be a block, and it must hold every block it was given, in the order
  given, each as a node of its own that holds exactly what the block holds
  (its text and formats, its inline nodes such as a line break, an equation
  or a mention, its slots): its `yours`, or a node of yours around its
  children (a paragraph may become a quote, as `wrapLeftoversAsQuote` does;
  a block rebuilt from its text, or whose text is found only inside a label
  or split across nodes, does not count); a block without text as it is.
  Named slots count as children: a decorator whose slot holds the
  blocks (a collapsible whose body is a slot) holds them. Output that fails is not written, and neither is nothing: the
  blocks are written as the user had them instead (a block of a node type
  the editor lacks, as a paragraph of its text), and the result's
  `leftovers[i].fallback` says why, with the fix.
- **`wrapLeftoversAsQuote(label)`** is a ready `wrap`: a paragraph with the
  label in bold, then each block, a paragraph as a quote where the editor
  has quotes. It uses only the paragraph and text nodes every editor has.
  `label` may be a function of the context (`capturedAt`, `reason`,
  `after`).
- **Resolved.** In `recoverYOfflineEdits`, a capture whose blocks were
  written is marked (`capture.resolved`, with the ids inserted): nothing of
  it is left to show, a later call writes nothing again, and it is deleted
  once the server holds the document.

A block the user **deleted** that someone changed since has nothing to
write: the current block stays, and `notApplied` lists it. A handler
receives it too.

**`{handle}`** is for an app that resolves these blocks itself. Nothing of
them is written. The handler is called with every block the replay did not
apply (in `recoverYOfflineEdits`, once per capture on every call, with the
blocks the capture has left; at `'persist'` that is all of them), and the
capture stays stored until your app deletes it (`store.deleteCapture(key,
captureId)`). The handler is then the only place these edits go: show them.

A capture with nothing left to show is deleted once the server holds the
document: pass `session` (the fresh document's offline session), and a later
call deletes it when that session reports no unsynced edits (after its
`markSynced()`). Until then, or without `session`, it comes back with no
blocks: what was written exists only in this page until it syncs, and the
capture may be its only stored copy. A block the user only moved is in no
entry, and a move is not replayed; the report's `orderDiffers` says so.
With `{handle}` such a capture is kept until your app deletes it. With
`{wrap}` there is no panel to dismiss it from, and a capture kept for ever
counts against the store's `limits` (which refuse later writes), so it is
marked resolved: the call that does so still returns it with
`orderDiffers`, and it is deleted once the server holds the document.

At stage `'persist'` nothing is written into the document, whatever
`leftovers` is: the captures stay stored, and raising the stage to
`'replay'` writes them.

The Offline edits panel is now where an app tells the user what happened
("3 blocks reapplied, 1 inserted under *Offline edits that did not merge*",
from each entry's `replay`), or, with `{handle}`, its own list.

### Layouts

The store keeps bytes, so it holds a document of any layout. A report reads
its states with this release, which refuses one below `MIN_LAYOUT`: pass
`migrate` (`state => migrateYState(state, steps, {pending: 'discard'}).state` with your steps from
`@lexical/y/migrate`) to `describeYOfflineCapture` or `recoverYOfflineEdits`
and such a base or capture is read after migrating. Without it, a base below
the floor is reported as gone (`baseAvailable: false`, nothing replayable)
and a capture that has no editor JSON returns an error that names `migrate`.

### Limits of the offline layer

- **A replayed block replaces the current one.** Formatting, comments and
  nested content come from the user's copy of the block; an edit a
  collaborator makes to that block in the instant between the check and the
  write is not merged into it (the check runs in the same task as the write,
  so this needs their update to arrive inside the editor update).
- **A node that serializes differently in a live editor than in a headless
  read** (a decorator whose nested editor fills in an empty paragraph
  locally) is never replayed: the check against the base fails
  (`'changed-since'`): it goes to `leftovers`, as the user had it.
- **A tab left open at an earlier epoch while another tab recovers** keeps
  its stored rows (recovery captures only rows whose tab is gone), and
  captures what it holds when it learns the epoch moved. Without Web Locks
  nothing tells a live tab, so recovery captures every row it finds (it
  removes none of another tab's), and each call captures them again; the
  repeats show nothing once their blocks are in the document.
- **A capture a tab claimed and never finished** (the tab closed in the
  instant between claiming a capture and marking it resolved, or its blocks
  went to a handler before the app moved to `wrap`), and **one resolved by a
  write that never reached the server** (the tab that wrote it closed before
  it synced), is taken again by a call with `wrap` a minute on: a resolved
  capture is deleted only from a document that holds the write that
  resolved it, and shows nothing for a minute while that write may still be
  on its way. The retake is one store transaction (`claimCapture`'s
  `retake`), so of two tabs one writes it. A claim records where its write
  will be (`claimedWrite`: the ids its first leftover blocks get) before
  making it, so a retake on a document that holds any of those blocks
  resolves the capture instead of writing it again, and one that holds none
  (the write failed) writes it. Without block ids nothing is recorded, and a
  retake writes again. What the first claim wrote, if it
  reaches the document only after a retake wrote it, is then in it twice:
  seen twice rather than never. A store of your own whose `claimCapture` does not set `claimedAt`
  has every unresolved claim count as old; one that ignores `retake` never
  takes a claim again.
- **Root NodeState and the root's fields are not in the report or the replay.**
  `describeUnsyncedEdits` and the replay compare top-level blocks, so a
  change of NodeState on the root (`$setState($getRoot(), …)`), or of its
  direction, alignment or indent, in edits
  that did not sync is neither reported nor replayed. An app that needs to
  recover such a value keeps it itself.
- **The offline entry imports `@lexical/y/headless`**, so a page that uses
  the session ships the headless editor too. A bundler drops it from a page
  that imports the store alone.

## Limits

Every client converges to the same document, but some concurrent edits do
not merge as a user might expect:

- **What the document does not store.** An empty text node Lexical keeps
  (a token, segmented, unmergeable or code highlight node, a `TextNode`
  subclass: Lexical removes only empty mergeable simple text) is not stored: once a
  local update is written, the editor reads its container back (removing
  the node) and reports `UNSUPPORTED_EDIT_WARNING` (`'unstorable'`); while
  the caret or a composition is in it, as during native input, it waits for
  a later update. A slot set while the binding is read only, on a node that
  cannot hold stored slots, is not written, and the re-read of what that
  update changed removes it.
- **Text inserted inside a marked range.** A NodeState value on text (a
  comment id, a suggestion id) is a pair around its characters, so text a
  collaborator inserts inside the range at the same time shows the value
  too. That is what a comment wants. For a pending deletion of
  [Suggesting mode](./suggestions.md#limits) it means that text typed
  concurrently inside the range is under the deletion: `@lexical/mark` keeps
  such text when it is itself a pending insertion, and ordinary text typed
  in Editing mode is deleted when the deletion is accepted. There is no way
  yet to declare a key that does not extend over concurrent insertions.
- **Concurrent edits of list items that hold blocks.** A paragraph added to an
  item that a collaborator deletes at the same time shows outside the list
  until the delete is undone. In a list stored as a node of its own (one in a
  shadow-root quote, for example) it shows as an item of its own, and it can
  stay one for good if someone edits it, or adds, removes or moves an item or a
  block of the list, before the delete is undone. Merging two items into one
  line while a collaborator adds a paragraph to the second can join their text
  outside the list. A block moved to an earlier place is written again there:
  what a collaborator types in it at the same time stays as a paragraph of its
  own, and what they type in a table, or a quote that holds blocks, while it is
  moved in either direction is lost. Two collaborators who move one item at
  once leave two copies of it: when one copy is moved again, a block of the
  other can go to it, for everyone alike. A list item cannot start with a table
  or a heading: it gets an empty first paragraph.
- **A shadow-root quote's paragraphs.** `$createQuoteNode({shadowRoot:
  true})` declares inline content, so it is stored as one line, its
  paragraphs as nodes inside that line. Enter in one of them writes the
  paragraph's tail to a new node, and Backspace at the start of one moves its
  text into the paragraph before: a collaborator's concurrent typing in the
  text moved lands in the paragraph before the caret (Enter) or is lost
  (Backspace), and an edit addressed by block id across a concurrent Enter
  keeps the old word beside the new one. In the root, a table cell or a
  `QuoteContainerNode` the same edits insert or delete one marker, and
  nothing is lost: use `QuoteContainerNode` for a quote that holds blocks.
- **An emptied `QuoteContainerNode`.** Its transform gives an empty
  container a paragraph, on local edits only: two collaborators who each
  remove a different one of its last blocks at once leave it empty (a read
  of a collaborator's change runs no transforms). It stays editable: a caret
  placed in it and typing make the paragraph.
- **Moves.** Moving a block is a delete and a re-insert, so text a
  collaborator types into the moved block at the same time is lost or lands
  at its old position, a collaborator's caret in it stays at that position,
  and two collaborators moving the same block at once can duplicate it.
  Undoing the move restores the block as it was before the move: what
  collaborators typed in it since is lost or, in a moved line, stays where
  the moved copy was. A block moved into a container the move made (wrapping
  it in a box) stays there whole once a collaborator typed in it, next to
  the restored block, so its text shows twice (see Undo). The moved block is the node Lexical recorded as moved:
  an existing node passed to `insertBefore`, `insertAfter`, `append` or
  `splice` in the update (as a block drag does), even one put back where it
  was. The blocks it passes that Lexical did not record keep what
  collaborators type in them. Between recorded blocks, and in a reorder that
  Lexical did not record (an editor state set whole), the binding rewrites
  as few blocks as it can, the smaller ones on a tie.
  Lexical operations that move content behave the same way: turning a
  paragraph that holds text into a list inside a container that is neither
  a shadow root nor declared `children: 'block'` (Lexical replaces the
  whole container with the list, so its content moves into the list; if the
  container also holds a block a list item cannot hold, such as a quote,
  the block holding the selected text becomes a list in place, inside the
  container, instead), indenting list items that hold blocks, merging table
  cells (the content of the cells merged away moves into the first one), and
  the first edit that restructures a list stored in an older shape (a nested
  list kept as a node inside an item's line): its items move into the list's
  own sequence. In a table cell or another shadow root, or a container
  declared `children: 'block'`, the paragraph becomes a list item in place
  and keeps what collaborators type in it (see
  [block containers](../serialization/serialization.md#node-structure)). A
  Backspace that outdents an item of a list stored in that older shape is a
  delete in the nested list's container and an insert in the list's: text a
  collaborator types in those items at the same time is lost.
- **Text nodes made again with other text.** Where an update replaces a
  line's text nodes with new ones and the line's text changed (an AI rewrite
  that makes a block's text nodes again from their JSON with some words
  changed, or removes a block's children and appends one new text node), the
  unchanged text keeps its characters (see
  [Edits made by code](#edits-made-by-code-agents-tools)), and each changed
  word is written again whole: its characters are deleted, and the new word
  is inserted. A word counts as changed when any character of it changed,
  punctuation joined to it included (`t5z,` made again as `t5z`), and so
  does a word joined to a changed word through an inline node. What a
  collaborator types into a changed word at the same time, which the
  update's author has not seen, stays where it was, so it lands next to the
  new word, not in it (a letter typed at the end of the word ends up in
  front of the new word), and the collaborator's formatting of the changed
  word at the same time is not kept. So is a word the update moved past
  the words it kept, and, where the words both texts have need more than
  2,048 edits, everything between the first and the last change. A changed
  word is written again even where only part of it changed: an insertion
  between two letters of a word (`bbcc` made again as `bb xxcc`) writes
  `bb` again, so a collaborator who deletes the old `bb` at the same time
  and undoes the delete brings it back next to the new one, and `bb` shows
  twice ([#9635](https://github.com/meta/lexical/issues/9635)), as when two
  clients remove the same text and both undo (see Undo below).
  The concurrent typed text is kept, and every client shows the same
  result. Edit the changed words in place instead
  (`TextNode#spliceText`, the selection's `insertText`): only the changed
  characters are written.
- **Delete wins.** Text typed into a container that a collaborator deletes at
  the same time is deleted with it, and so is a block moved into it.
- **Last writer wins** for the fields of one link (URL and target change
  together) and for a field of one paragraph or list item.
- **Inline elements with their own content.** `MarkNode`, and a link class
  stored as a node of its own (`AutoLinkNode`, whose adjacent links never
  merge, see [Warnings](#warnings)), are elements with their own content, so
  wrapping a range (an autolink made as its last character is typed) moves
  the text into it, written there anew: concurrent typing in that range
  stays outside, and a collaborator's concurrent delete of a character there
  does not apply to the moved text. Store comments as NodeState instead,
  with [`MarkStateExtension`](./comments.md).
  A `MarkNode` whose text has not arrived yet (or that collaborators emptied)
  shows nothing; deleting the character right after it deletes the element
  too, so its text, once it arrives, does not show (DECISIONS.md D117).
- **Input method composition.** While the editor composes with an input
  method (IME) in a line, what collaborators add to that line (text,
  formats and comments, a split, pasted lines, a change of its type) waits
  until the composition ends, and the line keeps its nodes, so the browser's
  composition is not disturbed. Then all of it shows where it is, also after
  Enter or a paste made while composing. What removes something from the
  line (a deletion, a join, a `MarkNode` comment, which moves the text into
  it) shows at once. On a collaborator's update that deletes shown content
  while the composition is in a text node, the deletion and replacement text
  apply in place while in-line text formats, re-tokenization, wrappers stored
  as formats, node state, and block-type/marker attribute changes wait until
  the composition ends (DECISIONS.md D139), so the composing text node keeps
  its key, class, and live DOM text node until commit or cancel. A collaborator who replaces the
  line with a new block (holding the same text, or its own nodes with their
  text changed) and adds another block after it in one update gives
  the new block a new line marker (DECISIONS.md D118): the node being composed
  is no longer in the document, and the composition ends without it.
  While a composition is held and a collaborator has changed the type of the
  block it's in, the highlighter's re-tokenization of that line isn't written.
  A NodeState value set in the update that ends the composition is written when
  the tokenizer carries it onto the new tokens; clearing a value or a format on
  those tokens isn't written in that update. A style set on those tokens in
  that update isn't written either; a code highlighter colors its tokens
  through style in the same update, so the two can't be told apart. A
  set-valued or object NodeState change on those tokens isn't written in that
  update either, and the stored value stays. So does a value whose name the
  stored class reads as a set-valued state or one of its members. Where a code
  highlighter other than @lexical/code-prism's and @lexical/code-shiki's merges
  characters of several nodes into one token, extending a value within that
  token, onto characters next to others of it that had the value already, isn't
  written in that update either. When a held composition
  ends, the line is read as stored and its transforms run again on it as the
  composer's own edit; what they change in that line, in place, is saved: a
  hashtag made again in a line a collaborator made a heading, a block a
  collaborator made a code block tokenized by the composing editor's
  highlighter (formats follow the highlighter, NodeState stays), an app
  transform that bolds text in a heading. This joins the undo
  step of the composer's update, whatever `captureTimeout` is, unless an edit
  of the composer's own came in between. Where they would restructure the
  document (an app transform that converts, splits or moves the line), change
  or move the line's text (an app transform that upper-cases it, which a
  collaborator's concurrent edit of those characters would not survive),
  change another block, remove a decorator or a link, or leave a text format
  no reader shows, nothing is saved and what is stored stays (a move of a
  word made as a copy before the original is removed is saved, and a
  collaborator's concurrent edit of that word stays where the word was). An entity the composing
  editor had in its held view of a line a collaborator turned into a code
  block (a hashtag) does not stay; the formats and NodeState set in that
  update stay on plain text and follow the highlighter on its tokens. When the
  update that ends the
  composition also changes the line's text (as Firefox's input and WebKit's
  `insertFromComposition` do, inserting the composed text in it), the
  re-tokenization is written, as on `main`. The binding reports the skip with
  `UNSUPPORTED_EDIT_WARNING` (`reason: 'other'`, `detailCode:
  'held-line-retokenize'`), once per composition.
- **A line replaced next to a new line.** A line a collaborator replaces with
  a new block (holding the same text, or its own nodes with its text changed),
  or splits by setting its text and adding the rest as a new line, while adding
  another line after it in the same update, gets a new line marker
  (DECISIONS.md D118): a concurrent change of that line's alignment or block
  type by another collaborator, or a Delete at its end (a join with the next
  line), is dropped (before, it was applied to the added line). No text is
  lost.
- **Set-valued NodeState** (`arraySetValue`, which `MarkStateExtension` uses)
  merges per member on text, line breaks and nodes stored as their own Yjs
  node (such as decorators), so two collaborators commenting on the same
  words both keep their comment. On a line such as a paragraph or heading, a
  list item, a list or a link the set is one value, and concurrent changes
  to it keep one writer's set. The state needs no registration: a client
  that has not used it yet holds the members as one unknown value, which
  its first `$getState` reads, and writes them back one per member. Do not
  name another state with a set's key followed by U+001F (`'tags\u001fx'`
  next to a set `'tags'`): that is the name the binding stores the set's
  member `x` under, so it refuses such a state, even one without a value,
  whenever it writes it or the set. Storing members this way is layout 2:
  the first member a client stores in a room records it, and from then on
  clients of an earlier `@lexical/y` (layout 1 only) open that room read
  only (see [Changing the layout](#changing-the-layout-and-migrating)).
- **Removed set members.** Removing a member from text that stores its set
  per member (resolving a comment with `$removeMarkID`) leaves one small
  live format item after that text (about 30 bytes with a short comment id),
  which the binding cannot safely clean up: a collaborator writing inside
  that text at the same time may still rely on it. So the document grows
  with every member removed, not only with its content. Removing the same
  member again at the same place adds nothing, and adding a member and
  undoing it leaves nothing. For comments, keep resolved ids in the text and
  mark the threads resolved in your own store instead (see
  [Resolving comments](./comments.md#resolving-comments)).
- **Deleted formatted text.** A delete keeps every format item it leaves,
  as a collaborator's concurrent edit there and an undo of the delete rely
  on them: each formatted run (a format, a comment, a NodeState value)
  whose text is deleted leaves its two items (its opener and its closer).
  Plain typing and deleting add none, and neither does typing
  inside a formatted run. So a document grows with the formatted text
  deleted from it, not only with its content: most in a place where
  formatted text is typed and deleted over and over, where edits also get
  slower (a comment added and its word deleted 3,000 times at one place:
  41 ms per edit, against 27 ms when a delete still removed those items).
  No client removes those items, at the delete or later: it cannot know
  that no collaborator still relies on them. The server that stores the
  document can remove the eligible ones, either while the room is closed
  and reopened under a new incarnation or behind a barrier that stops every
  write to it and leaves no unsent offline copy (see
  [Compacting empty format runs](./y-server.md#compacting-empty-format-runs)).
- **Deleted format items a client can undo.** While a client can undo a
  format change, it keeps that change's format items, even after a
  collaborator deletes them, so its undo still reads them; it lets them go
  when its undo history is cleared or the binding stops. Until the
  document reloads, that client's document, and any state it encodes,
  holds those deleted items: about 25 bytes each (100 rounds of one client
  bolding a word and another clearing it: 2,603 bytes for the first
  client's state against 229 for the second). A server or relay that loads
  such a state with garbage collection on drops them. The containers of
  such items (a table cell, its row and table) that the client still needs
  after its undo history is cleared stay kept until the binding stops: a
  table a collaborator deletes meanwhile stays in that client's state until
  it reloads (about 100 to 180 bytes for a small table); one deleted after
  the binding stops is collected, when the undo history was cleared before
  it stopped (see the next item), unless an undo or redo restored content
  in it and that kept it (see the item after). A history detached with
  `binding.detachUndo()` keeps them until a binding adopts it and stops, or
  the handle is disposed. When the binding stops it lets them go,
  also where another undo manager on the document still relies on them,
  which then finds them unkept, as after a clear of a Yjs `UndoManager`.
- **An undo manager destroyed without a clear.** When the binding stops
  (`binding.dispose()`, or the cleanup its start returns: an editor
  unmounted or mounted again), it destroys its Yjs `UndoManager` without
  clearing it, as Yjs does when a document is destroyed, and Yjs keeps what
  that manager's steps protected: a character deleted in a table cell can
  keep the cell, its row and its table (it does when nothing kept the cell
  before the delete; a cell the binding already kept for a format of its
  own is let go when it stops). A table a collaborator deletes afterwards
  then stays in that client's document, and in any state it encodes, until
  it reloads: 108 to 175 bytes per table, measured with one character
  deleted and one word bolded in one cell of a 1x1 to a 4x4 table, and more
  where more was deleted or more cells were edited. Binding the same
  document again does not free it. Call `binding.undoManager?.clear()`
  while the binding is started, before stopping, to prevent it where no
  other undo manager on the document still needs what it kept (a clear
  releases that too), except where an undo or redo restored content in the
  cell and that kept it (see the next item); a table already deleted while the history held such
  a step stays after the clear too; a reload, or a server or relay that
  loads the state with garbage collection on, compacts it. Any editor that
  destroys a Yjs `UndoManager` without clearing it first behaves the same;
  the binding does not clear at stop because a clear also releases what
  another undo manager on the document still keeps for its own undo.
- **An undo or redo inside a container.** An undo or redo that restores
  content in a table cell can keep the cell, its row and its table after its
  undo history is cleared and the binding stops: Yjs keeps what an undo step
  deleted, parents included, and a clear releases only the steps still on
  the stacks, not the one the undo or redo took off them. It does unless
  something releases the table afterwards: a clear releases every step
  still on a stack that deleted in the table, before or after the undo, row
  and table included, and the binding lets go a cell it kept for a format of
  its own before that step. A table
  a collaborator deletes afterwards then stays in that client's document,
  and in any state it encodes, until it reloads: 139 to 151 bytes for a
  one-cell table with nine characters, more with more content. A reload,
  or a server or relay that loads the state with garbage collection on,
  compacts it. Any editor that uses a Yjs `UndoManager` behaves the same
  ([#9721](https://github.com/meta/lexical/issues/9721); reported to Yjs as
  [yjs/yjs#833](https://github.com/yjs/yjs/issues/833), fix proposed in
  [yjs/yjs#834](https://github.com/yjs/yjs/pull/834)).
- **Named slots.** A slot holds one node: two collaborators setting the same
  slot at once keep one writer's node, and text typed in a slot that a
  collaborator replaces or removes at the same time is lost (as with delete
  wins). Moving a block rewrites its slots with it (see Moves). Slots on a
  node stored as a line, a format or a group, or on the root, are not stored
  (see [Warnings](#warnings)).
- **Not synchronized:** nested editor instances (their JSON snapshots are),
  and properties outside a class's `$config` schema and NodeState.
- **Shapes concurrent edits leave are shown as stored.** No client repairs
  them; the next local edit that touches one changes it, as that client's
  own edit.
  - A table whose rows end up with different lengths (a row insert ‖ a
    column insert: the new row lacks the new column) stays so until the next
    table command, which pads it. Two clients running a table command on it
    at once both pad it, and the table gets an extra empty column. A table
    plugin that mounts (or mounts again) once the document is open pads
    nothing and recomputes no column widths: the update in which Lexical
    runs a newly registered transform over the document writes nothing, and
    the editor reads what it changed again.
  - Code stored without highlighting (written by a headless seed or
    `editYState` whose extensions lack `CodePrismExtension` or
    `CodeShikiExtension`) shows unhighlighted on every client until a local
    edit in that code block, which highlights the whole block and writes it.
    The highlighter's pass over the document when it registers writes
    nothing, like the table plugin's above, and the binding reads content
    without running transforms: a transform never rewrites what a client
    read. Seed and edit documents with the same extensions as the clients.
  - A list item that holds its nested list next to other content (text, a
    second list), or in one of its paragraphs, stays so until a local edit
    changes that item (its children, or the item itself; typing in its text
    does only where the list is in a paragraph). Lexical's commands, its
    paste and `NodeStructureExtension`, which every `@lexical/y` editor runs,
    give a nested list an item of its own (the item it is taken out of can
    stay behind empty). Writers without that normalization store this shape,
    and so do concurrent edits in a list stored as a node of its own (one
    person nests an item while another types in it or deletes it).
  - A remote change read while the editor's DOM holds a text edit in one of
    its text nodes (a spellcheck or autocorrect replacement, an input
    method), made in the same task, is transformed in that editor: Lexical
    applies that DOM edit as the read commits, and runs node transforms over
    what the read changed too. A table a collaborator left ragged is then
    padded in that editor only, and words typed into the padding cells reach
    no one. Text Firefox pasted natively as new nodes in that task is applied
    without node transforms (no hashtag or autolink for it), and nothing
    transforms it later; a paste that also edits an existing text node's text
    is transformed, with the read, as above. Without such an edit, the read's
    commit runs no transforms.
- **Content written without Lexical's normalization** (an update with
  `skipTransforms`, or `setEditorState` with a state the editor did not
  build) is normalized by its author right after, as part of the same edit
  (the same undo step, as the undo manager groups transactions made within
  `captureTimeout`: with `captureTimeout: 0` the normalization is an undo
  step of its own, and one undo leaves the content as written);
  other clients show it as written until that arrives, and an author that
  goes offline in between leaves it so until someone edits there. Writes
  with `skipTransforms` bypass the normalization when they are written, so
  they can store shapes the binding handles less well; prefer updates that
  run transforms. A Lexical
  command used on such a shape before the normalization arrives can fail
  (Shift+Enter in a list item that holds only a block decorator throws). An edit an app's code makes in the update of a remote change's read
  (see Skip remote changes in listeners that edit) is written as made, and
  not normalized after: the read's update runs no node transforms.
- **A line without a marker.** Text typed into the last block of a
  container while a collaborator removes that block is kept, as a line
  without its marker (shown as a paragraph). Other edits in that container
  leave it so; two clients that type into it at once each give it a marker,
  which splits it in two (one part can be empty).
- **List type change ‖ new item.** Changing a list's type while a
  collaborator adds an item to it (Enter in the list) splits the list: the
  new item keeps the old type, in a list of its own between the two halves.
- **List numbering after refused follow-ups.** After four follow-ups in a
  row that the binding does not write and reads again (such as
  `BlockIdExtension`'s naming updates), the author's editor can show a list
  number from before them (1 where its document reads 2) until that list
  is refreshed: adding an item to it does, an edit elsewhere or retyping an
  item's text does not. The binding stops
  refreshing derived numbers on the fourth such re-read in a row, so that an
  app listener that answers every refresh cannot loop forever. Other
  clients, the stored document and a reload show the right number.
- **Blocks that arrive without an id.** With `BlockIdExtension`, a block
  stored without an id (written by a client without the extension), or with
  an id an earlier block also stores or shows (a copy of the JSON of a block
  as a reader showed it, whatever id it showed), shows an id derived from
  its Yjs identity until a local edit of it stores that id (see
  [Block IDs](/docs/collaboration/block-ids)). Such an id changes when the
  block's identity does: a list's derived id comes from its first item, so
  an item added before it gives the list another id (a list stored as a
  node, inside a line, derives its own from its node). Blocks inside named
  slots that repeat an id are renamed by `BlockIdExtension` instead, and
  every client writes those names; in rare histories a fresh reader then
  shows another id for a slot's root block than the clients do.
- **Mixed block id configurations.** Clients that write with and without
  `BlockIdExtension` (or with another `$isIdentifiedBlock`) are supported
  but discouraged: each shows what a client of its own configuration that
  opens the document shows, but the ids differ between configurations (no
  id or a repeated stored id where clients with the extension show a
  derived one; a list that is not an identified block shows its stored id
  only without the extension, while other blocks there keep it everywhere;
  see [Block IDs](/docs/collaboration/block-ids)).
- **Lone surrogates.** Text holding a lone surrogate (malformed UTF-16,
  which code can produce by splitting a surrogate pair, or by setting a
  selection that starts or ends between the two halves of one) is stored
  with U+FFFD in place of each half that has no pair in its text node, as
  Yjs encodes text as UTF-8. The author's editor reads the line again after
  such a write, so it shows U+FFFD there too, like every other client, and
  undoing the write brings the character back. Yjs 13 (`@lexical/yjs`) also
  delivers U+FFFD to other clients, but there the author keeps the lone half
  until it reloads.
- **Initial content with random values.** Clients that initialize a new
  document at once write it once only when their content is identical. An
  extension that gives new blocks random ids makes it differ, so the content
  shows twice; so do different block id configurations (with and without
  `BlockIdExtension`, or another `$isIdentifiedBlock`), and initializing a
  root that held content before, or a root inside another shared type, after
  the clients loaded different states of the document. Seed new documents in one place (on the server with `seedYState`, for
  example), or give the initial blocks fixed ids.
- **A partial update at initialization.** `initialize()` on a root that is
  empty but not pristine (one inside another shared type, or one that held
  content) derives its content's client id from the document it writes on:
  its state vector, its deletes and its pending updates (an update whose
  dependencies have not arrived). Two clients that initialize the same
  content there write it twice when one of them holds a partial view of
  the other's changes: a pending update, or an update that lacks an earlier
  delete (the update event of one change, without the deletes that came
  before it). That already happens for any deleted item; root NodeState
  adds its own cases: a change of root NodeState whose earlier value has
  not arrived (a client's later update delivered before its seed, or a
  relay that splits updates by client), or a later change delivered without
  the delete of an earlier root NodeState value. The second client then
  also writes its own initial root NodeState, which can win over the first
  client's later change (the title the first client set after initializing
  is lost). Root NodeState that arrives whole, or only as values set for
  the first time, does not change the id. The root's direction, alignment
  and indent behave as root NodeState here. For nested or reused rooms on a
  transport that can deliver updates before the provider's sync completes,
  initialize after that sync completes, or have one client initialize.
- **The root's direction, alignment and indent.** Two limits
  ([more](#the-roots-direction-alignment-and-indent)). A client of a release
  that does not store them (0.54.0, and the nightlies up to
  `0.54.1-nightly.20261228.0`) that gets a new document's before its content,
  from a relay that splits updates by client, and then initializes, writes its
  own initial content too, and the content shows twice: initialize after the
  provider's sync, or on one client. And two open clients whose update
  listeners each force another value overwrite each other without end.
- **Client ids add up.** A document keeps every client id that ever wrote
  to it, in its state vector (which every sync sends) and in the
  bookkeeping Yjs does each time it loads the document. A browser tab writes
  under one while it is open; an editor bound to a new `Y.Doc` for each task
  (an agent's copy, a script) adds one each time. On a server, give
  `editYState` a writer from `createYWriter`, which keeps one client id per
  document; with `writer: null`, each edit adds one (see
  [Writers](./y-server.md#writers)).
- **Undo** keeps a container whole once another client has put content in
  it. Undoing a removal restores the text as new content: a block a
  collaborator moved out of the removed range at the same time shows twice
  (the original next to the moved copy), and when two
  collaborators remove the same text and both undo, it shows twice.
  Undoing the replacement of a block with a new one (`replace` without
  `includeChildren`, written as a removal and a new block) after a
  collaborator edited the new block brings the old block's text back and
  keeps their edit next to it: text they typed there, or the text of a
  block they put in its place, shows after the old text (twice, where they
  put the same text back). `replace(node, true)`, which `$setBlocksType`
  uses, keeps the block's children, and undoing it keeps their text once.
  Undoing a format change removes exactly its own run. It does not undo a
  collaborator's later change of part of its range: color `abc`, let a
  collaborator recolor `b`, then undo the color, and `b` stays blue while
  `a` and `c` lose the color. Text a collaborator types or pastes inside
  the range without that format stays without it, whether you saw it
  before you undo or it arrives as you undo: bold `one two`, let a
  collaborator type plain ` mid` after `one`, then undo the bold, and
  nothing stays bold. Text a collaborator typed inside the run with its
  format loses the format with your undo. Undoing a link
  while a collaborator formats text inside it removes the link on every
  client: a format writes no link while the link holds text. A link with no
  text (only an inline decorator or a line break) still stores its text
  format, and stays on its content:
  [#9627](https://github.com/meta/lexical/issues/9627). Where a collaborator overwrote a step of yours
  entirely, the undo manager skips that step as changing nothing, and the
  same undo also reverts your step before it. An undo press can show
  nothing: when its step only restores or removes format items no reader
  shows (a format on text a collaborator then deleted), the press takes that
  step alone, and several such steps in a row take several presses before
  one shows a change, as with Yjs's `UndoManager` in any editor that uses it
  as it is. When you undo a format change
  while a collaborator removes that format and undoes the removal, the text
  keeps the format: the collaborator's undo brings it back. A local change the binding
  could not write and recovered from (reported as
  `@lexical/y/recovered-write`) can land as two undo steps: what the failed
  write stored, and its rewrite, when the rewrite takes longer than the
  undo manager's `captureTimeout` (a very long line).
- **Large lists.** A structural edit in a list costs time proportional to
  the list on every client. Outside a list, an Enter, a join or a paste
  writes only the blocks around it, but the first such edit in a container
  after the document is loaded, after a collaborator's change reaches most
  of it, after an update tagged `SKIP_COLLAB_TAG` changes it, or after
  `BlockIdExtension` is turned on or off costs time proportional to the
  container.
- **Older app versions.** Clients of different `schemaVersion`s do not
  edit a document together: the older one is read only (see
  [Versioning your schema](#versioning-your-schema)) from the moment it
  learns of the newer version. What it wrote before that still reaches the
  document: edits kept on the device or made offline and, with
  `synced: true`, what is typed until the first sync. Newer clients read text
  as usual. But if a late write holds a node type the newer app no longer
  registers, or a value one of its classes throws on, the document turns read
  only for every newer client, and `readYState` and `editYState` refuse it,
  until the app reads that type or value again (a tab that is open then has to
  reload). What follows applies
  between clients of the same version whose classes differ (an app that did
  not bump its version), and to a newer client editing fields an older
  version wrote, such as one it removed. A client keeps the fields, text
  formats and NodeState it does not know when it edits a node (see
  [Changing your own node types](#changing-the-layout-and-migrating)), and
  in a block it moves, which is written anew (see Moves): the new copy takes
  what the block stored, and an item that joins another group takes that
  group's fields. A line it splits keeps a field it does not know on both
  lines (the empty line Enter makes at the end of a line excepted): it
  cannot tell whether the newer class copies the field to the new line, and
  keeping it on both loses nothing. The text of a moved block is written
  anew from what the client shows, so it loses the text formats it does not
  know, and the fields of a text class or a link that the client's classes
  do not declare.
  A nested list whose item it moves into another list does not take the
  fields of that list it does not know, so where that item becomes the
  list's first, every client reads the list without them.
  A link it replaces with another link of the same type over
  the same text keeps the ones of the link it replaced: it cannot tell the
  new link from the old one edited. A class that writes its own `exportJSON`
  owns every field of its type, since which ones it writes cannot be known:
  an older version of it deletes the fields a newer one added. Declare fields
  in `$config` to keep them.
- **The caret when a collaborator rewrites its line.** A caret stays after
  the text it was after; a caret in an empty line stays at that line's
  start when a collaborator types there (and so does the end of a range
  that ends there; a range that starts there does not take in what they
  type). When a collaborator replaces the line holding it,
  deleting all the line showed and putting new content at its place in one
  change (an agent's block-level write, a paste over the line), the caret
  keeps its offset in the new line, clamped to its end (in the first line,
  where several take its place); where any character of the line is kept,
  it stays after the same text. A line removed with no line put at its
  place (or replaced by a block node) sends it to the start of the line
  after, or to the end of the line before where a block node follows,
  never onto the block node.
- **Yjs versions the run-time check cannot tell apart.** `@y/y` exposes no
  version at run time, so `@lexical/y` refuses a `@y/y` that lacks an
  export, member or event it uses (see [Install](#install)), but one with
  the same ones passes (`14.0.0-rc.25` to `rc.29` do), even if its
  functions behave differently, and so does a provider that bundles its own
  copy of Yjs and applies updates to your document after the binding
  started. The exact version is the peer dependency's to enforce: install
  the `@y/y` version `@lexical/y` names, once (`npm ls @y/y`).
- **Text classes whose formats depend on their text.** A reader shows
  adjacent text that differs only in format bits the node ignores (a bit
  stored over part of a code highlight) as one node, assuming a text node's
  shown format and exported fields depend only on its class, fields and
  NodeState, as `TextNode.splitText` does. A class that keeps a format only
  for some text (its length or content), only while attached, or only once
  its editor is editable can then show that format over the whole node, or
  read differently after its author types into it. No class in Lexical or
  its playground does.
- **NodeState key order.** Other clients (and any later reader) get a node's
  NodeState with its keys in sorted order, which every client builds the
  same way, not in the order the author's editor exported them (a Yjs map
  does not keep one). Compare node JSON without relying on key order.
- **Replaying offline edits.** `@lexical/y/offline` replays a block whole,
  only where the document still equals the block's base, and never merges
  inside a block (D126): see
  [Limits of the offline layer](#limits-of-the-offline-layer).
- **Migrating a live room in place.** A format or NodeState change that a
  tab of an older build made before a tab's migration reached it can lose
  to the value the migration restated there (D123): see
  [Migrating a live room in place](#migrating-a-live-room-in-place).
- **Migrating a nested root.** The migration runner migrates top-level
  roots only: a root inside another shared type stays read only below
  `MIN_LAYOUT`. Export its content and reseed it into a top-level root with
  a release that reads its layout, or keep a release that reads the stored
  layout.
- **Format runs.** Each change only formats what it covers, and concurrent
  formats of one key nest; from layout 4 on, so do NodeState values on
  text (two collaborators' overlapping values of one state: on the overlap
  the run opened later in the text shows, and nothing spreads past either
  range). A few outcomes are accepted:
  - Text a collaborator types inside a range that another writer formats
    at the same time takes the new format, as in Peritext and Automerge;
    text typed exactly where a run starts or ends is ordered by client id,
    as at a range's edge before layout 3.
  - An edit that sets a value another author already set (a link over an
    equal link) writes nothing of its own, so it follows that author's undo.
  - Raw Yjs writes under the root are unsupported (see
    [Wire format](#wire-format) and `RAW_YJS_WRITE_WARNING`): write through
    an editor or `editYState`. Code that writes formats straight into Yjs
    anyway writes plain items, not paired runs, and among paired runs they
    can change the formatting of other text (about 3.0% of randomized
    sessions with one such writer); text is never affected. Stored format
    names starting with U+0002 are not read, and an array such code stores
    as a format's value, other than layout 3's own `[]`, `[d]` and
    `[client, clock]`, is never shown as a value: those shapes are reserved
    for ends a later layout may add. In a layout 1 or 2 room, such an array
    can show as a cleared format while the room is below the floor (read
    only); the migration stores it as a value, and it reads as one after.
  - An object such code stores as a format's value reads as that value, as
    before layout 3, also one keyed by array indices or a typed array (a
    binary update keeps a typed array's bytes, not its other properties).
  - Text typed at the very end of a code highlight token while another
    client re-segments the token can read, in one client id order, as two
    highlight tokens of the same type on every peer. It renders the same;
    code that inspects the document sees two nodes, and an installed code
    highlighter merges them on its next pass.
  - Text typed right next to a format that an undo removed, when a redo (or
    the undo of that removal) brings the format back, takes the reverse of
    the edge most editors give: typed right after the format, it stays
    outside; typed right before, it joins the format. No text is lost and
    every peer agrees.
- **Other races.** A split racing a change of the line's type gives the
  first half the splitter's type. A join (Backspace at the start of a line,
  or undoing a split) while a collaborator inserts or moves a block to the
  place of the join joins the line before to that block instead: its text
  becomes part of the block, which keeps its own type (a paragraph joined
  into a code block that way becomes code), and the line after stays apart:
  after a Backspace it takes the type of the line before (a paragraph after
  a heading becomes a heading), after undoing a split it keeps its own.
  Two collaborators applying the same format (bold, the same comment id, a
  link) to adjacent or overlapping ranges at once both keep it: each run
  ends at its own end, so the runs nest, also across a link's edge. A
  format removed from a range while a collaborator types inside it without
  that format (unbolding a word as they type into it, resolving a comment
  as they paste into it) stays removed. Text typed inside or at the edge of text a
  collaborator deletes at the same time keeps the formats it was typed
  with. Text typed inside a range a collaborator formats at the same time
  takes that format (also when the range comes from an older read, as an
  agent's does), and text typed at the start or the end of the range can
  take it, by the order Yjs gives the two inserts (at the start the same on
  Yjs 13, and it keeps the format when that range is then deleted). In the
  same way, a comment on a word a collaborator rewrites at the same moment
  can land on the new word: with `setTextContent` for one client id order,
  and with a rewrite of the whole line (its text nodes replaced by a new
  one, as an agent writes it) for one order when the comment ends at that
  word and for both when it continues past it; the words of the range the
  rewrite kept keep the comment
  ([#9610](https://github.com/meta/lexical/issues/9610)). A
  node whose `isInline()` changes is written again in its new form, so
  text typed inside it at the same time lands next to it, in an inline
  element of its old form. Where text was deleted, the format items it
  leaves are kept, so that a collaborator's concurrent edit inside or at
  the deleted text keeps its formats, and an undo of the delete brings the
  text back with them (see Deleted formatted text in [Limits](#limits)).
  Two joins at once into the same line both
  write its type, and Yjs keeps one of them by client id: a heading joined
  across a quote to the paragraph after it, while a collaborator joins that
  paragraph into the quote, can become a quote.

### Open issues

These are bugs, not intended behavior; each issue has a test that
reproduces it:

- Two joins at once into a code block or heading can change its block type
  (see Other races above):
  [#9511](https://github.com/meta/lexical/issues/9511).
- Two versions of an app that store a node type differently, and insert
  its first node at the same time, turn one of the two nodes into a
  paragraph and leave the room read only:
  [#9512](https://github.com/meta/lexical/issues/9512).
- An update listener that throws stops the listeners registered after it,
  so when it was registered before the binding, that commit is never
  written: [#9514](https://github.com/meta/lexical/issues/9514).
- A line without a marker joins the start of a paragraph a collaborator
  appends at the same time:
  [#9524](https://github.com/meta/lexical/issues/9524).
- Undoing a format while a collaborator moves a word into its range can
  leave the format on text typed next to the range (see Undo above):
  [#9560](https://github.com/meta/lexical/issues/9560).
- A comment can spread onto later words when a client types uncommented
  text inside it offline while a collaborator's write removes the item that
  ended it (a delete no longer does: it keeps every format item it leaves):
  [#9564](https://github.com/meta/lexical/issues/9564).
- Turning a paragraph inside a container that is itself inside a
  container (both not shadow roots) into a list removes the outer
  container and makes no list, in every `@lexical/y` editor (it runs
  `NodeStructureExtension`):
  [#9570](https://github.com/meta/lexical/issues/9570).
- Undoing plain text typed into a format run gives the run's format (or
  comment, or style) to plain text a collaborator typed right next to it:
  [#9681](https://github.com/meta/lexical/issues/9681).
- An app's mutation listener that edits the document with its own
  `{discrete: true}` update, in an editor with a DOM root, has that edit
  stored over by the commit that triggered the listener (the editor and the
  document then differ); without `discrete` it is stored:
  [#9799](https://github.com/meta/lexical/issues/9799).

For `MarkStateExtension` comments, see the
[comments limitations](./comments.md#limitations).

## Changing the layout and migrating

The [wire format](https://github.com/meta/lexical/tree/main/packages/lexical-y#wire-format-layout-1)
in the package README is the contract for what a room stores: the markers,
attributes and records, and their names. Every room records the layout
versions it needs (`lexical-y:<n>: true`, a record that only grows), and a
client reads the highest. A client reads and writes the layouts from
`MIN_LAYOUT` to `LAYOUT_VERSION` (currently 4 to 4: paired runs for every
name the binding writes on text). A new room records `SEED_LAYOUT`
(currently 4) and no older layout. A room that records only an
older layout opens read only (`'older'`) until it is migrated (see
[Migrating stored documents](#migrating-stored-documents)).

**Moving to layout 4.** This release reads and writes layout 4 only. A room
stored at layout 1, 2 or 3 opens read only in it, showing its content, until
it is migrated with `@lexical/y/migrate/3to4` (after
`@lexical/y/migrate/2to3` for layout 2, and `@lexical/y/migrate/1to2`
before that for layout 1): the server that stores a room migrates it on load (see the
[server guide](./y-server.md#migrating-stored-documents)). The step keeps every character, node and line marker with its Yjs
id, and the document reads the same before and after. The default step
lists include it; a server that passes its own list to `migrateYState` or
`prepareYRoom` adds `@lexical/y/migrate/3to4` after
`@lexical/y/migrate/2to3`, or the run refuses (no chain of steps to layout
4). What clients see:

- **Older clients** (`@lexical/y` releases before layout 4) open a layout 4
  room read only (`UNSUPPORTED_LAYOUT_WARNING`, reason `'newer'`). A
  server with the generation fence (see the server guide) never serves them
  the migrated room; a relay without it can, and they then show it read
  only, possibly with wrong formatting, text intact.
- **Undo across the migration.** The binding clears its undo history at the
  migration. Clear an app `UndoManager` there too, with
  `onYMigrationEpoch(doc, fn, root?)`: one that is not cleared can restore
  formatting the migration replaced.
- **Rooms written by code.** Raw Yjs writes under the root are unsupported
  (development builds report them with `RAW_YJS_WRITE_WARNING`): code that
  writes formats straight into Yjs (`Y.Node#format`) writes plain items,
  which a room reads beside its paired runs. Write through an
  editor or `editYState` instead (see "Format runs" in the limits).

- **Changes that keep the layout:** additions older clients can ignore, such
  as a new optional attribute. Rooms keep working in old and new clients.
- **Changes that bump `LAYOUT_VERSION`:** anything older clients would
  misread. A newer `@lexical/y` reads every layout from `MIN_LAYOUT` up.
  Layout 2 came in lazily (the historical 1 → 2 rule): a client adds it to
  a room's record only when it first writes something that needs it, in
  the same transaction, and older clients then open that room read only.
  Layouts from 3 on are not stamped that way: a room moves to one above
  `MIN_LAYOUT` only through an explicitly selected target, and the default
  seed and target do not move to it (see [Layout upgrades](#layout-upgrades)).
- **Changes that raise `MIN_LAYOUT`:** a release that stops reading older
  layouts, as layout 3's and layout 4's did (their rooms are migrated,
  below). While
  `@lexical/y` is experimental, a later release may do it again: see
  [Layout upgrades](#layout-upgrades).
- **Changing your own node types:** bump `schemaVersion` (see
  [Versioning your schema](#versioning-your-schema)), so that clients still
  on the older version open the rooms a newer one edited read only instead
  of editing them. Fields are stored by name, so adding a
  field with a default, or dropping one, works as in
  [Lexical JSON](/docs/serialization/#versioning--breaking-changes): a field
  a room does not have reads as its default, and one your class no longer has
  is ignored. Where the versions are equal (an app that did not bump
  `schemaVersion`, or a newer client editing what an older one wrote),
  clients whose classes differ can edit a room at once: a client writes
  only the fields its classes declare in `$config`, so its edit of a node
  keeps the fields the other version declares, and a field a client knows
  and clears is deleted (see
  "Older app versions" in the limits). A value an older class throws on (an
  `updateFromJSON` that rejects a value the newer version writes) opens the
  room read only for that client, as a type it does not register does. A
  change to a class's declared node structure does not apply to rooms that
  already hold that type (they keep the recorded kind); reseed them to adopt
  it.

### Layout upgrades

A document below `MIN_LAYOUT` (stored by an older release) opens read only
until it is migrated. Every app declares what happens to such documents
with the required `layoutUpgrade` option of `createYCollabConfig`:

- `createYServerLayoutUpgrade()`: the document's server migrates it on load
  ([Migrating stored documents](./y-server.md#migrating-stored-documents)).
  The handle's `handshake({generation, material})` returns the complete
  handshake the client sends before syncing (`checkYSession`), so the app
  never builds it by hand.
- `null`: such documents stay read only (an app without a migrating
  server).

The editor behaves the same either way: a document below the floor is read
only, and `UNSUPPORTED_LAYOUT_WARNING` `'older'` says which was declared
(`upgrade: 'server'`, so the server should have migrated it, or
`'read-only'`). A config written without the option (plain JavaScript, or
`configExtension(YCollabExtension, ...)` directly) falls back to read only
below the floor and also reports `UNSUPPORTED_CONFIG_WARNING`
`'missing-layout-upgrade'`.

**Old layouts while `@lexical/y` is experimental.** A new layout is a new
`LAYOUT_VERSION`, and releases usually keep reading the older ones. While
the package is experimental, though, a release may stop reading an older
layout (it raises `MIN_LAYOUT`), as layout 3's release did for layouts 1
and 2 and layout 4's did for layout 3. Rooms stored in that layout then open read only until their server
migrates them with the published steps (`@lexical/y/migrate`, see
[Migrating stored documents](#migrating-stored-documents)). Such a release
raises `SEED_LAYOUT` with it, so servers also issue new incarnations for
rooms never seeded (the seed contract, see the
[server guide](./y-server.md#generations-and-the-handshake)). If your app
stores rooms, plan for a server-side migration when you take such an
upgrade; its release notes and changelog say when one is needed. An app
with `layoutUpgrade: null` keeps such rooms read only unless it migrates
them itself (see "Who migrates" below).

What does not change:

- A layout above `MIN_LAYOUT` is reached only through an explicitly
  selected target (`to`): adding a layout moves no room, and neither the
  default seed (`SEED_LAYOUT`) nor the runner's default target
  (`MIN_LAYOUT`) moves to it.
- An app may raise its own floor. Its server migrates its rooms to layout
  N + 1 and stops admitting clients that cannot read N + 1 (the handshake's
  `layouts` says what a client reads).
- Every published step and revision stays available, `1to2`, `2to3` and
  `3to4` included (`@lexical/y/migrate/<n>to<n+1>`).
- A step's default revision never changes what it writes (see Migration
  identity below).

### Migrating stored documents

These APIs are EXPERIMENTAL. A room whose layout is below `MIN_LAYOUT`
binds read only: the editor shows it and nothing is written until it is
migrated. The binding reports it once per such read-only period with
`UNSUPPORTED_LAYOUT_WARNING` and `{reason: 'older', found, min, supported, upgrade}`
to the editor's `onWarn`, as it reports the other read-only causes (a
newer, malformed or removed layout record). An app whose server migrates
documents handles that reason in `onWarn` (ask the server to migrate, or
show a banner): the editor's default `onWarn` throws in development. `readYState` and `editYState` refuse
such a state (`'read-only'`): a server migrates a scratch copy first, then
reads it.

A migration moves a room from one layout to the next in place: text, nodes
and line markers keep their Yjs ids, so cursors, relative positions and
derived block ids survive. Each step is its own frozen module that the core
never imports, `@lexical/y/migrate/<n>to<n+1>` (a default export), and the
runner is `@lexical/y/migrate`:

- `migrateYDoc(doc, steps, options)`: migrates a live document in place
  (an editor tab's own room, see
  [Migrating a live room in place](#migrating-a-live-room-in-place)) and
  returns its receipt. The update is applied with `MIGRATION_ORIGIN`.
- `migrateYState(state, steps, options)`: migrates a stored state (for a
  server). Pending updates and skipped ranges are never in the migrated
  state, so `options.pending` is required: `'return'` (to store them) or
  `'discard'` (a copy nothing stores; the receipt's `pendingBytes` says how
  much was dropped). The result is a union on `split`: unsplit,
  `{state, update, receipt}`, the input bytes with `update: null` when no
  root is below the target (`to`, default `MIN_LAYOUT`); split (only with
  `'return'`), `{integrated, pending, update, receipt}`, so the migrated
  bytes are reached only after narrowing, beside the material to store
  (a `pending` quarantine record).
- `loadYMigrationSteps(from, to = MIN_LAYOUT, {loaders?})`: loads only the
  steps a document needs, by default the published ones (each its own
  chunk), or from your own `loaders` (one `() => import(...)` per layout).
- `getYLayoutInfo(doc, root?)`: what a root records, as a status:
  `'ready'` (`layout`, `epoch`), `'missing'` (no record; `empty`),
  `'invalid'` (a malformed record, epoch or requirement: `key`, `found`) or
  `'unsupported'` (`'older'`, `'newer'` or `'requires'`, with `layout`,
  `min`, `supported`, `features`).

A step names the execution contract it is written against (`v: 1`); a
runner refuses a step of a contract it does not run before calling any of
it (`'invalid-steps'`).

**Migration identity.** A step's `(id, revision, v)` names fixed output
bytes for fixed input bytes: two servers, or two releases, that migrate the
same stored state with it write the same update. The default export of each
step stays revision 1 forever. A correction that would change what a step
writes ships as a new, separately named revision, which an app selects
explicitly; documents already migrated are never revised. Each revision's
golden fixtures are pinned to it. The runner's default target (`to`) is
`MIN_LAYOUT`, so it moves only when a release raises the floor (see
[Layout upgrades](#layout-upgrades)).

Each step runs on a copy of the document, in one transaction under a client
id hashed from its inputs (two servers that migrate the same bytes write the
same update), and the runner checks the result before it returns or applies
anything: every character, node and line marker kept, every attribute and
untouched format kept, the document reading the same before and after, and
the encoded result read again. A failed check throws a `YMigrationError`
(`code: 'post-condition'`) and nothing is returned; when a step threw (in its
read, check or write), the error's `cause` is the error it threw. The
transaction records the new layout and an epoch (`lexical-y-epoch`, see the
wire format).

**Who migrates.** Either the server that stores a room, when it loads it,
with every session out (see
[Migrating stored documents](./y-server.md#migrating-stored-documents) in
the server guide, `@lexical/y/server`, which also covers clients that held
edits from before the migration), or an editor tab of the room itself,
live (see [Migrating a live room in place](#migrating-a-live-room-in-place)).
An app whose documents only one client writes (local storage, no server)
migrates their stored bytes with `migrateYState` before it loads and binds
them.

**Undo, and what a client of a migrated room does.** With a server
migration, a fenced client (its generation is not the room's) hands off its
material (see `binding.quiesce()` below) and bootstraps a new document from
the server; see the server guide. Whenever the epoch of a bound document
changes (a tab's own migration, one that reached it from a peer, or a single
writer that migrated its own state and loaded it again), the binding clears
its undo history once that transaction has been captured, and an app
`UndoManager` must be cleared at the same point with
`onYMigrationEpoch(doc, fn, root?)`: its stack names items the migration
replaced. Leave `MIGRATION_ORIGIN` out of its tracked origins.

### Migrating a live room in place

An editor tab can migrate the room it has open: when its binding reports
`UNSUPPORTED_LAYOUT_WARNING` with `reason: 'older'`, it loads the steps and
runs `migrateYDoc` on the bound document between transactions (not inside
an editor update):

```ts
import {
  loadYMigrationSteps,
  migrateYDoc,
  YMigrationError,
} from '@lexical/y/migrate';

async function migrateInPlace(doc: YDoc, found: number) {
  const steps = await loadYMigrationSteps(found); // `data.found` of the warning
  const attempt = () => {
    try {
      migrateYDoc(doc, steps);
    } catch (error) {
      if (error instanceof YMigrationError && error.code === 'pending') {
        // Updates it depends on have not arrived: try again after the next.
        doc.once('update', () => setTimeout(attempt, 0));
        return;
      }
      reportError(error); // your own reporting
    }
  };
  attempt();
}
```

The binding reports `'older'` once per read-only period, so the retry is
the app's: a live document can hold pending structs or skipped ranges for a
while (`'pending'`), until the updates they depend on arrive.

The migration's update only adds items and deletes old format items (every
character, node and line marker keeps its Yjs id), and the runner checks
that it brings the document it read to the migrated one. It syncs through
the app's providers like any update:

- The migrating tab, and every tab of the same build bound below the floor,
  read the room again and become editable when the update reaches them, with
  no rebind. Their undo histories are cleared (see above).
- A tab of an older build reads a newer layout (`UNSUPPORTED_LAYOUT_WARNING`,
  `'newer'`) and turns read only, with its text intact. It reads the room
  again with its own reader, so its formatting can show wrongly (a layout
  3 build shows a NodeState run's end as a value), as for the older clients
  of a server migration (see
  [Changing the layout and migrating](#changing-the-layout-and-migrating)).
- Two tabs that migrate the same state write the same update (the client id
  is hashed from the input), so the second is a no-op.
- A layout 1 or 2 room reaches the floor the same way, through every step in
  one call (`loadYMigrationSteps(found)` loads them).

**What it does not keep.** Text, nodes and edits made after a tab sees the
migration are kept. A format or NodeState change that a tab of an older
build made before the update reached it (while offline, or in flight) to a
container the migration rewrote can lose to the value the migration
restated there, or reach text next to it: the migration writes the old
values again as paired runs, and the older tab's change meets them as a
concurrent write of the same key. The same holds when two tabs migrate
different states (one had received such a change, the other had not). `3to4`
rewrites only containers that hold NodeState values on text; `2to3` rewrites
every container's format runs. To narrow the window, migrate from one tab
only once every connected peer runs a build that reads the target layout
(publish the build's `LAYOUT_VERSION` in awareness, and treat a peer that
publishes none as older). A room whose older tabs may hold such changes
offline is migrated more safely by its server, behind the generation fence.

**Handing a replica off.** `binding.quiesce()` ends a composition, commits
what the editor holds into the document, and turns the binding read only
for good (programmatic edits included); it returns a `YQuiescedState`: the
document's state and a draft (the editor's state as JSON, with `differs`
when it shows what the document does not hold). A client whose server
migrated the room uploads that material before it replaces its document
(see the server guide).

- Stop the app's providers and persistence first: what they deliver after
  the handoff is not in the returned state.
- Call it outside an editor update; inside one it throws and changes
  nothing.
- On a binding that is already read only it writes nothing: what the
  editor held uncommitted is the draft, with `differs`.
- Calling it again, before or after `dispose()`, writes nothing and returns
  a copy of the first call's result: the same state and the same draft,
  `differs` included, so a retried handoff keeps text the first call could
  not write. Called first after `dispose()`, it writes nothing and returns
  the document's state and the editor's state as the draft.
- The draft is the editor state's JSON, what a quarantine record stores: it
  is parsed from `JSON.stringify`'s text, so every result holds only plain
  JSON values. A `Date` NodeState value is its ISO string, a number JSON
  cannot hold (`NaN`, `Infinity`) is `null`, a `Map` or `Set` is `{}`, and
  an `undefined` array entry is `null`. Before draining, `quiesce()` checks
  that the state that will become the draft serializes as JSON (the pending
  update's, or, with none pending, the shown one); a failure at that
  preflight (a `BigInt` NodeState value, a cycle) throws a `TypeError`
  without draining or quiescing. If app code produces a non-serializable
  state during the drain (an update listener's own update), the final
  serialization may throw after local work has been written and the
  composition has ended, with nothing cached: fix the state and call
  `quiesce()` again, and don't assume earlier edit callbacks didn't run.
- Every result, the first included, is its own copy, and a warning handler
  that calls `quiesce()` during the first call gets that call's result.

### Reseeding a room

To move a stored room to a newer layout, migrate it in place with the
published steps (see
[The migration moment](./y-server.md#the-migration-moment)): the room keeps
its name, and clients holding its material go through the generation
handshake. To move content out of `@lexical/yjs`, or into a new room for
another reason, write it into a new room with `seedYState`:

```mermaid
flowchart LR
  accTitle: Reseeding a room
  accDescr: An @lexical/y room is read into Lexical JSON with readYState. A @lexical/yjs room is read into Lexical JSON with an editor that uses @lexical/yjs. Lexical JSON, read from a room or taken from your database, is written into a new @lexical/y room with seedYState.
  y["@lexical/y room"] -->|"readYState"| json
  v["@lexical/yjs room"] -->|"editor with @lexical/yjs"| json
  db[("Your database")] --> json
  json["Lexical JSON"] -->|"seedYState"| room["New @lexical/y room"]
```

1. **Seal the old room, then get its content as Lexical JSON.** First stop
   the old room from admitting writes and apply what it already received
   (the barrier in
   [The migration moment](./y-server.md#the-migration-moment)), and persist
   that: a write synced to the old room after you read it would otherwise
   be lost. Then read the sealed state with the binding that wrote it:
   `readYState` for an `@lexical/y` room, or an editor with `@lexical/yjs`
   for a `@lexical/yjs` room, then
   `editor.read('latest', () => editor.getEditorState().toJSON())`. Use
   Lexical JSON from your database only if it holds everything the sealed
   room holds.
2. **Seed the new room** with the same extensions as the clients:

   ```ts
   import {readYState, seedYState} from '@lexical/y/headless';
   import {
     $getEditor,
     $getRoot,
     $parseSerializedNode,
     type LexicalWarning,
   } from 'lexical';

   const config = {
     extensions: [AppNodesExtension],
     // Required, or null: both calls return their warnings nowhere else.
     onWarn: (warning: LexicalWarning) => log.warn(warning),
     schemaVersion: 1,
   };

   // 1. The content as Lexical JSON (here read from an @lexical/y room).
   const json = readYState(oldState, config, () =>
     $getEditor().getEditorState().toJSON(),
   );

   // 2. A new room holding it.
   const seed = seedYState(config, () => {
     // The root has values of its own, such as its direction and NodeState.
     $getRoot().updateFromJSON(json.root);
     for (const child of json.root.children) {
       $getRoot().append($parseSerializedNode(child));
     }
   });
   ```

3. **Switch clients to the new room.** Store `seed` under a new room name
   with a new incarnation, point upgraded clients at it, and keep the old
   room's final state. Never merge the old room into the new one: that
   would mix the two. A client that still holds the old room (an open tab,
   an offline cache) can hold edits the old room never received, so don't
   tell it to drop its copy: keep serving the old room's name with a
   replaced incarnation, so that a session there holding material gets the
   `stale` verdict and hands its material off to that room's quarantine
   instead of syncing; a client without the handshake (a `@lexical/yjs`
   one) is captured there instead (see
   [Quarantine, capture and the handoff](./y-server.md#quarantine-capture-and-the-handoff)).
   Keep those records listable for the quarantine window. Only a client
   with nothing unsent may drop its old copy.

### Moving from `@lexical/yjs`

`@lexical/y` writes a different root, and `initialize()` refuses a document
whose `@lexical/yjs` roots hold content, so an old document is never shown
as empty or overwritten. Keep existing documents on `@lexical/yjs` and start
new ones on `@lexical/y`, or reseed them as above. Because the seed holds
only the `@lexical/y` root, a `@lexical/yjs` document can also keep its name:
merge the seed into the stored document next to the old roots (see
[Converting a `@lexical/yjs` document](./y-server.md#converting-a-lexicalyjs-document)).
Either way, upgrade every client of the document at once: edits old clients
make stay in the old root.

## API reference

[`@lexical/y`](/docs/api/modules/lexical_y) ·
[`@lexical/y/headless`](/docs/api/modules/lexical_y/headless) ·
[`@lexical/y/migrate`](/docs/api/modules/lexical_y/migrate) ·
[`@lexical/y/offline`](/docs/api/modules/lexical_y/offline) ·
[`@lexical/y/server`](/docs/api/modules/lexical_y/server)
