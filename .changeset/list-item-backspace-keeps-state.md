---
'@lexical/list': patch
---

[fix] Backspace at the start of a list item keeps the item's alignment, direction and style on the paragraph it becomes

This covers list items that hold their text and, with `ListItemBlocksExtension`, items that hold blocks. When an item with more blocks loses only its first paragraph, that paragraph gets the item's state and the item keeps it too. A style set on that first paragraph itself is kept, now also by `$removeList`, which replaced it with the item's.

Verify: center a top-level list item, put the caret at its start and press Backspace. The paragraph is still centered; before, it lost the alignment.
