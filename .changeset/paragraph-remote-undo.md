---
'@lexical/yjs': patch
---

[fix] Preserve another collaborator's text when undoing the first insertion into a paragraph

Keep the retained paragraph's creation-time properties and NodeState, and the first V1 text node's creation-time properties, consistent across live and reloaded clients. This includes properties restored by undoing a later change before undoing paragraph creation. Preservation is limited to the paragraph type and its first text node; other block types are outside this fix. V1 can also retain peer-formatted portions of the first text node; V2 inline splits retain their existing undo behavior and are not generally preserved. V2 text formatting continues to follow its text-delta undo semantics.

Verify: type into an empty paragraph, append text from another client, then undo the first insertion. The remote text, paragraph properties, NodeState and V1 text properties should survive, including when the same undo step created the paragraph. Redo, reload and subsequent edits should remain synchronized.

Yjs skips undo entries that make no change. If an entry only created a paragraph now retained for remote text, the same Undo press can also undo the preceding local entry.
