---
'@lexical/list': patch
---

[fix] Keep what a list item holds after its nested list when lists are turned off, joined, removed or indented

A list item can hold something after its nested list: `<li><ul>…</ul><ol>…</ol></li>`, as pasting a bulleted and then a numbered list into a nested item leaves it, or a document stored that way. Turning the list off, joining two lists (also while such a document loads), removing the item between two such items or indenting the item before one deleted what followed the nested list, or moved it. It is now kept in place: two such items that meet stay two items. An item that only holds a nested list behaves as before.

Verify: in a nested bullet, paste a bulleted list and then a numbered one, select the list and turn it off: the numbered items become paragraphs too; before, they were deleted.
