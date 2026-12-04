---
'@lexical/list': patch
---

[fix] `DELETE_CHARACTER_COMMAND` backward at the start of a list item does what Backspace does: the item becomes a paragraph, or is outdented when nested

Verify: delete backward at the start of a list item without the Backspace key, for example with Ctrl+H on macOS or by dispatching `DELETE_CHARACTER_COMMAND` with `true`; the result matches Backspace. Before, the command merged the item into the previous item or block, removed an empty item, and deleted a block decorator right before the list. A `DELETE_CHARACTER_COMMAND` handler registered at `COMMAND_PRIORITY_LOW` or below no longer receives a deletion that the list handles this way, as it already did not for the Backspace key. An item that only holds a nested list is still left to the other handlers. Deleting forward, deleting a selection that is not collapsed, and deleting backward elsewhere in a list are unchanged.
