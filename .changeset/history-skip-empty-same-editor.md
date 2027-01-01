---
'@lexical/history': patch
---

[fix] Undo and redo no longer throw "setEditorState: the editor state is empty" when the history recorded an empty `EditorState` for the same editor

An update tagged `HISTORY_MERGE_TAG` that leaves only the root and a null selection (for example `$getRoot().clear()`, or an editor initialized without content) became `current`, and the next update or undo pushed it onto the undo or redo stack. Restoring it threw Lexical error #38. The same-editor branches now skip empty states, as the shared-history branches already did.
