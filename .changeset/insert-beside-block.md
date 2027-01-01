---
'lexical': patch
---

[fix] Insert inline content at the caret in a block whose first child is a block

In a list item or paragraph that holds a block first (a code block, heading, quote, table or list) and then text, `RangeSelection.insertNodes` found no text block for a caret in that text and threw `Expected node … to have a block ElementNode ancestor`: Shift+Enter and inserting a link did nothing, and a paste lost its formatting, or, with no plain text to fall back to, only deleted the selected text. The nodes are now inserted at the caret. Where the item was nested in an item with text of its own, the insert split it into three items instead; it now stays one.

Verify: in an editor holding `<ul><li><h1>title</h1>text</li></ul>`, Shift+Enter in `text` adds a line break there; before, it did nothing.
