---
'@lexical/list': patch
---

[fix] Renumber the items after a list item that stops or starts wrapping a nested list, such as when the only item of a nested list is removed

Verify: in a numbered list, indent the first item, then remove it (for example with `ListItemNode.remove()`) so its wrapper item is left empty. The empty item counts as 1 and the next item now reads 2 instead of 1, and splitting the list at the empty item starts the following list at 2.
