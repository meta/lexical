---
'@lexical/link': patch
---

[fix] Keep a paste that wraps a link around a list, or around a table with a list in a cell

A link holds only inline content, so the text of a block inside a pasted `<a>` gets the link. In v0.54.0, a pasted link around a list threw (`Expected node … to have a parent`) and inserted nothing, and a pasted link around a table inserted the table without the link. The link now goes to the text of each list item and cell, at any depth, and a quote with a list, a heading or paragraphs in it stays a quote. A link already in the wrapped content stays as it is. A horizontal rule in a list item or cell is not linked; one right in the link, or in a paragraph or quote in it, still is.

Verify: in an editor with `LinkExtension`, pasting `<a href="https://example.com"><ul><li>one</li></ul></a>` inserts the list with `one` linked; before, nothing was inserted. Pasting `<a href="https://example.com"><table><tr><td>one</td></tr></table></a>` inserts the table with `one` linked; before, it had no link.
