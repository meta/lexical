---
'@lexical/list': patch
---

[fix] Keep the check of a list item that is stored with a nested list first (`ListItemBlocksExtension`)

A checked item (of a check list, or a task item of another list) can hold a nested list first and then text, in a document stored that way. When it loads, the list and the text go in items of their own, and the text was unchecked. It now stays checked.

Verify: with `ListItemBlocksExtension` and `CheckListExtension`, load a check list with a checked item that holds a nested list and then a paragraph: the item of the paragraph is checked.
