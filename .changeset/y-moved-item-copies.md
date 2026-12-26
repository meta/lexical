---
'@lexical/y': patch
---

[fix] Show a paragraph in the same copy of a list item to everyone when two people moved the item at once (`ListItemBlocksExtension`)

Two people who move one list item at the same time leave two copies of it. Where someone had also added a paragraph to the item while another person added an item after it, and one of the two then moved a copy past the other, that person saw the paragraph in one copy and everyone else in the other, until a reload. The person who moves the copy now sees what everyone else sees, right after the move. Nothing else is stored than before.

Verify: in two editors with `ListItemBlocksExtension`, take both offline and add a paragraph to the last bullet in one and a bullet after it in the other. Go online, then offline again, and move the item with the paragraph to the top in both (`firstItem.insertBefore(item)`; the playground's drag handle moves whole lists). Go online and move the first copy below the second: both editors show the paragraph in the same copy. (Before, they differed in about half of the tries, depending on the ids of the two editors.)
