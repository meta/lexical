---
'@lexical/y': patch
---

[feature] Add `compactYEmptyRuns` to `@lexical/y/server`: remove the format items a comment, suggestion, NodeState value or text format leaves behind once all of its text is deleted

A delete keeps the two format items of each run it empties, and clients never remove them, because text a collaborator types into the run, or an undo of the delete, takes its value from them. `compactYEmptyRuns(state, {settled})` is for the server that stores the document. `settled` is required and names the guarantee the server gives: `'incarnation-rotated'` (every client disconnected, and the room stored under a new incarnation with `inherited: false`) or `'edits-quiesced'` (every write path stopped, every earlier update integrated, and every copy of the document among the acknowledged clients, until each client has applied the returned update and cleared its undo and redo history). It returns the compacted state, a deletions-only update for the second regime, the number of runs removed, `refused: 'incomplete'` for a state with pending material, and the roots it skipped. It keeps every id, changes nothing Lexical reads, and by default garbage collects only the items it deletes. See "Compacting empty format runs" in the server guide.
