---
'lexical': patch
'@lexical/y': patch
'@lexical/yjs': patch
---

[fix] Preserve a block's textFormat and textStyle on remote edits and collaborative undo/redo

When applying a remote edit or replaying collaborative history, blocks keep the values supplied by the shared document. Copying them from the first text node could leave collaborators with different values from a fresh load. Inline elements such as links still take their format and style from their text.

Verify: After a remote edit or collaborative undo/redo, compare `getTextFormat()` and `getTextStyle()` with a fresh load, including on list items. Copying resumes on the next local edit that leaves text in the block. Emptying it leaves nothing to copy. Plain `@lexical/history` undo/redo and edits tagged only `HISTORIC_TAG` keep their previous behavior.
