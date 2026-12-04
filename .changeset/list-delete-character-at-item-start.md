---
'@lexical/list': patch
---

[fix] `DELETE_CHARACTER_COMMAND` backward at the start of a list item does what Backspace does: the item becomes a paragraph, or is outdented when nested

Verify: delete backward at the start of a list item without the Backspace key, for example with Ctrl+H on macOS or by dispatching `DELETE_CHARACTER_COMMAND` with `true`; the result matches Backspace. Before, the command merged the item into the previous item or block, removed an empty item, and deleted a block decorator right before the list. A `DELETE_CHARACTER_COMMAND` handler registered at `COMMAND_PRIORITY_LOW` or below no longer receives a deletion that the list handles this way, as it already did not for the Backspace key. Code that dispatched the command to merge an item into the previous one can call `deleteCharacter(true)` on the `RangeSelection` instead, which still merges it. On Android Chrome, Backspace in an empty list item dispatches this command, so the item now becomes a paragraph instead of being removed, as on desktop; Backspace at the start of an item with text is still left to the browser. An item that only holds a nested list is still left to the other handlers. Deleting forward, deleting a selection that is not collapsed, and deleting backward elsewhere in a list are unchanged.
