---
'@lexical/yjs': patch
'@lexical/react': patch
---

[feature] Collab v1 and v2 store list items that hold blocks (`ListItemBlocksExtension`) as they store items without blocks, and store an item's blocks only in a document marked with `allowListItemBlocks__EXPERIMENTAL`

A node class that declares a `head` has its head stored as its own inline content, which is how a `ListItemNode` stores its text, so clients with and without `ListItemBlocksExtension` store plain items alike: opening an existing document writes nothing, and concurrent typing in items is kept. Blocks after an item's head are stored only in a document marked with `allowListItemBlocks__EXPERIMENTAL(root)` (new, experimental, with `areListItemBlocksAllowed__EXPERIMENTAL`), which an app sets once every client that opens the document registers the extension; until then a block added to an item is handled as an item without blocks handles it. In collab v2, a client of an earlier version removes the mark on its next edit, so set it only once no such client can open the document. Editors without the extension are unchanged.

`destroyBinding__EXPERIMENTAL(binding)` (new, experimental) stops a binding's handling of list items that hold blocks once it no longer syncs, and `registerBinding__EXPERIMENTAL(binding)` (new, experimental) restores it for a binding used again, such as after a remount; a v1 binding's `root.destroy` calls the first, and both collaboration plugins now call the second when they mount (`CollaborationPluginV2` also calls the first when it unmounts).

Verify: an editor with `ListItemBlocksExtension` that stops collaborating (its collaboration plugin unmounted) keeps blocks in list items afterwards.
