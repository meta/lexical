---
'@lexical/y': patch
---

[feature] Collaborate on list items that hold blocks (`ListItemBlocksExtension`'s `BlockListItemNode`), with no migration

A list item and its first paragraph are stored as one line, as any list item is today, and each block after it is stored right after that line and names the item it belongs to. Tab, Enter in the item's text, list type changes, removing the list and joining items keep what collaborators type in the blocks at the same time.

Items without extra blocks store the same bytes as before, and opening an existing document writes nothing. The first extra block written in a document records that the document needs it: older releases, and editors without the extension, then open that document read only. Register the extension in every client before any of them adds a block to a list item.

`describeYRoom` takes `requires`: the features the content of a never-seeded room needs, so that a client that would seed that content another way is refused.

Verify: in a room shared by an editor with `ListItemBlocksExtension` and one without, list items without blocks read and write as before. After a second paragraph is added to an item, the editor without the extension is read only and shows nothing lost after a reload with it.
