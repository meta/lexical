---
'@lexical/y': minor
---

[breaking] Store the root's direction, alignment and indent, so every collaborator, a reload and a headless read on a server get them

`setDirection`, `setFormat` and `setIndent` on `$getRoot()`, and the same
fields in imported JSON, used to stay on the editor that set them, without a
warning. They are now stored in the document, one root attribute per field
(`p:direction`, `p:format`, `p:indent`), as `@lexical/yjs` syncs them, and read
as a collaborator's change: writes of different fields merge, and two writes of
one field keep one value on every client. The root's `textFormat`, `textStyle`
and `style` are still not stored: Lexical shows nothing for them there. Releases
before this one ignore and keep the attributes, so documents need no migration.
One exception, as for root NodeState: a client of an older release that gets a
new document's direction, alignment or indent before its content (from a relay
that splits updates by client) and then initializes writes its initial content
again, so the content shows twice.

Detect: code that calls `setDirection`, `setFormat` or `setIndent` on the root
node, or loads JSON whose `root` has a `direction`, `format` or `indent`, in an
app whose editor is bound with `@lexical/y`. Look first for a direction set
from each person's own language.

Migration: a value meant for the document needs no change, and any channel of
your own that mirrored it can go. A value meant for one person must not be set
on the root any more: it reaches everyone, and one set before the content
arrives is replaced by what the document holds (in a new document it becomes
part of the initial content). Leave the root's direction unset, so that each
block takes its own from its text, or lay the blocks out for that person with
CSS on an element around the editor: `.my-rtl [dir="auto"] { direction: rtl }`.
Never force it from an update listener: two open clients that each force a
different value overwrite each other without end, one update per network trip,
and the document grows for as long as both are open. In a RootNode transform it
does not run on its own, but the value changes back and forth as people type. A
document stored before this release has none of these values: set them once
where you want them.

Verify: a direction or an alignment set on the root shows on a second client
and after a reload, undo removes it on both, and opening a document on two
clients with different languages sends no update.
