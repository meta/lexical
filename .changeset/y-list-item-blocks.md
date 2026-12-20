---
'@lexical/y': patch
---

[feature] Collaborate on list items that hold blocks (`ListItemBlocksExtension`'s `BlockListItemNode`) with no migration: they store the same bytes as list items do today

A `BlockListItemNode` is stored as one line, as any list item: its head paragraph's text, then its blocks in a body stored inside the line (`i:listitem-body`), then its marker, which carries the item's fields. `describeStorage` still shows `listitem: line` and `list: group`, no new kind is recorded, and a room written by editors without the extension opens with no write. Tab, Enter in the head and list type changes keep what collaborators type in the item's blocks. Text a race leaves after an item's blocks shows as a paragraph of its own, edited in place, and an item that two collaborators each gave its first block keeps both bodies.

Verify: in a room shared by an editor with `ListItemBlocksExtension` and one without, list items without blocks read and write as before, and an item with blocks opens read only in the editor without it, as any node type it does not register.
