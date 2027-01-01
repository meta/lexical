---
'@lexical/link': patch
---

[fix] A link around a block that holds blocks (a list item of `ListItemBlocksExtension`) stays on the block's text when the block is lifted out of it, rather than taking the text out of the block

Verify: in editors without `NodeStructureExtension`, a shadow root block lifted out of a link (a list item of `ListItemBlocksExtension`, a `QuoteContainerNode`, a table cell, from a pasted `<a>` around it) now has the link on the text of each block inside it, where the link used to wrap the shadow root's blocks themselves. So does a block that holds blocks without being a shadow root, such as a list.
