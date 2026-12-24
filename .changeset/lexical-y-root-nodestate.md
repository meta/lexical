---
'@lexical/y': minor
---

[breaking] Store NodeState on the root, so every collaborator, a reload and a headless read on a server get it

NodeState set on the root (`$setState($getRoot(), …)`) used to stay on the
editor that set it. It is now stored in the document, one root attribute
`s:<key>` per key (a set-valued state, one entry per member), and read as a
collaborator's change: writes of different keys merge, and two writes of one
key keep one value on every client. `seedYState`, `readYState`, `editYState`
and the migration and server entries carry it. Releases before this one
ignore and keep these attributes, so documents need no migration. One
exception: a client of an older release that gets a seed's root NodeState
before the seed itself (from a relay that splits updates by client) and then
initializes writes its initial content again, so the content shows twice.

Detect: NodeState on the root node in an app whose editor is bound with
`@lexical/y` (`YCollabExtension` or `YBinding`): `$setState` on `$getRoot()`,
`updateFromJSON` on the root, or a serialized editor state whose `root` has
`$` (`setEditorState`, or the initial content a seed writes).

Migration: root NodeState now syncs through the document. Remove any
channel of your own that mirrors it to other clients rather than keeping it
alongside: a value it applies in an update tagged `COLLABORATION_TAG` is
never written to the document, and one it applies otherwise is written once
more by every client. While clients of an older release are still open,
they write only your channel, and a channel left running next to this
release has the values it applied replaced by the stored ones as soon as a
collaborator changes any root key or this client reads the root again (its
first read of a document that syncs after the editor is bound, a re-read):
raise your `schemaVersion` with the release that drops the channel, so older
builds open read only. Upgrade every client before you rely on root
NodeState, or have your provider deliver each update whole and in order: an
older client that gets a seed's root NodeState without the seed, and then
initializes, writes its initial content again, and any client that gets a
later change of root NodeState before the seed of a room that is empty but
not pristine (inside another shared type, or one that held content) writes
it again too, with its own initial root NodeState, which can win over that
change. Values your channel already stored are not in the
document yet: copy them into the root once, for example with an
`editYState` that sets them on each stored room. Move values that belong to
one client only (view settings, a local draft flag) out of root NodeState,
for example into the provider's awareness state or your own storage. A key
holding one object or one JSON string (a map of options, say) is one value:
two collaborators who change different entries of it at once keep one of
the two objects, so where entries are edited independently, use a
set-valued state (`arraySetValue`) or one key per entry.

Verify: a document title or other metadata you keep in root NodeState shows
on a second client and after a reload, and undo of the change that set it
removes it on every client.
