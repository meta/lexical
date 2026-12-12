---
'@lexical/yjs': patch
---

[fix] Preserve another collaborator's text when undoing the first insertion into a paragraph

Keep the retained paragraph's creation-time properties and NodeState consistent across live and reloaded clients. This includes properties restored by undoing a later change before undoing paragraph creation. Preservation is limited to the paragraph type and its first text node; inline splits and other block types retain their existing undo behavior.

Verify: type into an empty paragraph, append text from another client, then undo the first insertion. The remote text, paragraph properties and NodeState should survive, including when the same undo step created the paragraph. Redo, reload and subsequent edits should remain synchronized.

Yjs skips undo entries that make no change. If an entry only created a paragraph now retained for remote text, the same Undo press can also undo the preceding local entry.
