---
sidebar_position: 4
---

import Diagram from '@site/src/components/Diagram';

# Storing rooms with `@lexical/y`

:::warning Experimental

`@lexical/y` is experimental. Its document layout and these APIs may change
without a migration.

:::

A `@lexical/y` room lives in a few places at once: each client's Yjs
document, the relay's live document, and a durable store that keeps the
room's Yjs state. A JSON snapshot of the content can serve readers that are
not editors, but it is never a copy of the room. This page is the pattern
for any server; [jot](https://jot.rovira.sh/docs/relay) shows it in a real
app, with a Cloudflare Durable Object per note.

<Diagram name="y-room-storage" alt="Editors, each with Lexical, @lexical/y and its own Y.Doc, and server edits made with editYState, exchange Yjs updates with the relay. The relay holds the room's live Y.Doc, made with createYDoc(stored), with Yjs's format cleanup off. It stores the room's Yjs state in a durable store, the source of truth, with the room's incarnation and generation, and loads it from there when the room opens. Now and then it reads a JSON snapshot of the content with readYState, for readers such as search, previews and exports. The snapshot never goes back into the room." />

## The live room

- **One document per open room**, made with `createYDoc(stored)` from
  `@lexical/y/server`. It turns Yjs's format cleanup off before anything is
  applied, and loads stored bytes whole, as the client that wrote them
  showed them. A plain `new Y.Doc()` with `Y.applyUpdate` does neither (see
  [Servers](./y.md#servers)).
- **The relay applies each update and forwards it** to the room's other
  connections, in the order it applied them, which keeps updates in causal
  order.
- **Server edits are updates like a client's.** `editYState` returns the
  update it wrote, which the relay applies and sends (see
  [Server-side editing](./y-server.md)).

## The durable store holds Yjs state

Store `Y.encodeStateAsUpdate(doc)` after the updates the room applies, and
load it with `createYDoc(stored)` when the room opens again. A state loaded
that way holds the same items, with the same ids, as the one that was
stored, so every copy a client still holds (an open tab, an offline cache)
merges into it: each side sends only what the other lacks.

```ts
import {createYDoc} from '@lexical/y/server';
import * as Y from '@y/y';

// Opening the room: the stored state, as it was written.
const doc = createYDoc(await store.load(roomId));

// After the updates the room applies: one write at a time per room.
await store.save(roomId, Y.encodeStateAsUpdate(doc));
```

- **One write at a time per room.** A write computed from an older read
  replaces what was stored in between. Write each room from one process, or
  store with a compare-and-set and merge on a lost race (see
  [One edit at a time per document](./y-server.md#one-edit-at-a-time-per-document)).
- **Compaction comes with the encoding.** A document with garbage collection
  on (Yjs's default) drops deleted content when it encodes its state, so
  each save is also a compaction. The format items a delete leaves are
  kept; only the server that stores the room may remove the empty ones, with
  `compactYEmptyRuns` (see
  [Compacting empty format runs](./y-server.md#compacting-empty-format-runs)).
- **Store the room's incarnation, generation and seed contract with it.**
  The incarnation is a token you create with the room and replace whenever
  the room is recreated, restored or rebuilt; the generation
  (`getYGeneration`) adds the epochs of its migrations; the seed contract is
  the `SEED_LAYOUT` the incarnation was issued under, which `describeYRoom`
  takes. Clients present the generation their copy
  was made against, and the server's answer to that handshake is what keeps
  a stale copy out (see
  [Generations and the handshake](./y-server.md#generations-and-the-handshake)).

## JSON is for readers

Search, link previews, exports and an agent's read want Lexical JSON, not a
Yjs state. Read it from the room's state with `readYState`, as often as the
readers need it:

```ts
import {readYState} from '@lexical/y/headless';
import * as Y from '@y/y';
import {$getEditor} from 'lexical';

const json = readYState(Y.encodeStateAsUpdate(doc), config, () =>
  $getEditor().getEditorState().toJSON(),
);
```

- **It is derived.** Rebuild it from the Yjs state whenever you want; it can
  lag the room without harm.
- **It holds the document's metadata.** NodeState on the root (a title, say)
  is in the root's JSON (see
  [Document metadata on the root](./y.md#document-metadata-on-the-root)).
- **Give readers the accepted view** when the room may hold pending
  suggestions, or they read both texts at once ("Q3Q4"):
  `getAcceptedJSON(json)` from `@lexical/mark`, a pure function of the
  JSON, leaves pending insertions out and keeps pending deletions as text
  (see
  [Readers that cannot show suggestions](./suggestions.md#readers-that-cannot-show-suggestions)).
- **It never goes back into the room.**

## Why JSON is not a backup

Every character, line marker and node in a Yjs document is an item with an
id, the client that wrote it and that client's clock. Lexical JSON keeps the
content and drops the ids. Seeding a room from it (`seedYState`) writes the
content anew, under the seed's own client id, derived from the content: the
same JSON seeds the same bytes on any server, but once anyone has edited the
room since its own seed, none of the content's items are the ones the room
holds. (Root NodeState is the exception: equal values seed the same items.)

<Diagram name="y-rebuild-from-json" alt="An offline tab holds a copy of a room and an edit the room never received. If the room is loaded from its stored Yjs state, it holds the same items with the same ids, and when the tab syncs it sends only what the room lacks: its own edit, which merges. If the room is rebuilt from a JSON snapshot instead, seedYState writes the same text as new items, under the seed's own client id. The tab's copy then holds items the room lacks, every one of them: with no fence, its sync sends them all, and the content shows twice. With a new incarnation, the server's handshake answers the tab as stale; it hands its edits off instead of syncing, and the offline layer replays them by block id." />

So a room rebuilt from JSON is a new document:

- **Copies of the old room do not merge into it.** A client that still holds
  the old room has items the new one lacks, all of them, so its sync would
  send its whole copy, and the content would show twice. Only a fence keeps
  it out.
- **Nothing keyed by item ids carries over:** collaborators' cursors and
  saved relative positions, undo history, and attribution (who wrote which
  characters).
- **Edits made offline against the old room are not lost, if the client can
  keep them.** With [`@lexical/y/offline`](./y.md#offline-local-persistence-and-edits-that-did-not-sync),
  a client that meets a new generation freezes its copy and stores it as a
  capture, and `recoverYOfflineEdits` writes its blocks into the new room.
  Block ids are NodeState, so they survive the JSON: with
  [`BlockIdExtension`](/docs/collaboration/block-ids), the blocks only the
  user changed can be replayed in place (`autoReplay`), and every other
  block goes into the document beside the one it conflicts with
  (`leftovers`). Without block ids, every block the user added or changed
  goes in as a leftover.

The test `StoragePage.test.ts` in `@lexical/y` pins the merge from a stored
state, the second copy of the content after a rebuild, the root NodeState a
rebuild keeps, and the stale verdict for a new incarnation.

## When a room must be rebuilt

Moving to a newer layout is not a rebuild: migrate the room in place, which
keeps every id (see
[Migrating stored documents](./y.md#migrating-stored-documents)). A rebuild
is for content that has no usable Yjs state: a `@lexical/yjs` room, a
document imported from elsewhere, or a state that cannot be loaded. Then:

1. **Seal the old room.** Stop admitting writes, apply what it already
   received, and persist that (see
   [The migration moment](./y-server.md#the-migration-moment)).
2. **Keep its final Yjs state** as the old incarnation's immutable base:
   edits that reached the room but were never stored elsewhere live only
   there.
3. **Seed the new room** from the JSON with the same extensions as the
   clients, the root's own JSON included (its NodeState), as
   [Reseeding a room](./y.md#reseeding-a-room) does. Store it under a new
   room name, with a new incarnation, and point upgraded clients at it.
4. **Fence the old copies.** Keep serving the old name under a replaced
   incarnation. A client that still holds the old room sends its handshake
   before it syncs, gets `stale` and hands its material off to the old
   name's quarantine (with the offline layer, it captures it and replays it
   into the new room); a client of a release before the fence, or of
   `@lexical/yjs`, sends no handshake and is captured there instead (see
   [Quarantine, capture and the handoff](./y-server.md#quarantine-capture-and-the-handoff)).
   Only a client with nothing unsent may drop its old copy.

## In a real app

jot keeps each note in one Durable Object: the live `Y.Doc` from
`createYDoc`, the Yjs state saved as one SQLite row two seconds after the
first unsaved change, an incarnation replaced when an expired note is
created again, and the last state of each earlier generation kept beside
the note. Its pages keep unsent edits on the device, and when the note has
moved on they write those edits into it, under a heading of their own. See [The relay on Cloudflare](https://jot.rovira.sh/docs/relay)
and [Offline and merging](https://jot.rovira.sh/docs/offline).
