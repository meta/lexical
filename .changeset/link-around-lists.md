---
'@lexical/link': patch
---

[fix] Keep a paste that wraps a link around a list, or around a table with a list in a cell

A link holds only inline content, so the text of a block inside a pasted `<a>` gets the link. For a list, the link was put around its items instead. Without `ListItemBlocksExtension` that threw (`Expected node … to have a parent`, or `insertAfter: list node is not parent of list item node`) and dropped the whole paste. It now goes to the text of each item, at any depth, in a table cell or a quote too. A link already in the wrapped content stays as it is, where a table cell with a link of its own got a link inside a link.

Verify: in an editor with `LinkExtension`, pasting `<a href="https://example.com"><table><tr><td><ul><li>one</li></ul></td></tr></table></a>` or `<a href="https://example.com"><ul><li>one</li></ul></a>` inserts the content with `one` linked; before, nothing was inserted.
