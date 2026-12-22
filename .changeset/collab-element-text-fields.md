---
'lexical': patch
---

[fix] Keep a block's textFormat and textStyle the same on every collaborator after a remote change or an undo

The reconciler no longer copies a block's first text's format and style onto the block (`setTextFormat` / `setTextStyle`) in an update tagged `COLLABORATION_TAG` or `HISTORIC_TAG`. Collaboration bindings do not write changes made in those updates to the shared document, so the copy left each editor with a value that the other editors and a fresh load did not have. The block now keeps the value that the update gave it, and the next update without those tags that changes the block copies it again. Inline elements, such as links, still copy in every update.

Verify: a block's `getTextFormat()` / `getTextStyle()` (what text typed into an empty block gets, and a list item's `__textStyle`) after a collaborator's change or an undo/redo: they match the shared document rather than the block's first text until the block is edited locally. Also check updates your app tags `HISTORIC_TAG` itself to keep them out of the undo history: they no longer update these fields either, until the next untagged update of the block.
