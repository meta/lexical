---
'lexical': patch
'@lexical/y': patch
---

[fix] Preserve a block's textFormat and textStyle on remote edits, undo and redo

During updates tagged `COLLABORATION_TAG` or `HISTORIC_TAG`, blocks keep the values supplied by the update. Copying them from the first text node could leave collaborators with different values from a fresh load. Inline elements such as links still take their format and style from their text.

Verify: After a remote edit, compare `getTextFormat()` and `getTextStyle()` with a fresh load, including on list items. Even without collaboration, `@lexical/history` undo and redo restore the saved block values, which can differ from the first text node's formatting. If your app tags its own edits with `HISTORIC_TAG`, the reconciler resumes copying on the next edit to that block that carries neither tag and leaves a text node in it. Emptying the block leaves nothing to copy.
