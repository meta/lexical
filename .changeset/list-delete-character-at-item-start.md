---
'@lexical/list': minor
---

[breaking] `DELETE_CHARACTER_COMMAND` backward at the start of a list item does what Backspace does: the item becomes a paragraph, or is outdented when nested

Migration: to merge a list item into the previous item or block as before, call `deleteCharacter(true)` on the `RangeSelection` instead of dispatching `DELETE_CHARACTER_COMMAND` with `true`; this also skips the other `DELETE_CHARACTER_COMMAND` handlers, such as the empty-overflow cleanup in `useCharacterLimit` or an app's own guard. A `DELETE_CHARACTER_COMMAND` handler that has to see this deletion registers at `COMMAND_PRIORITY_NORMAL` or higher.

Detect: code that dispatches `DELETE_CHARACTER_COMMAND` with `true` to join a list item to the line above, and `DELETE_CHARACTER_COMMAND` handlers at `COMMAND_PRIORITY_LOW` or below that expect that deletion at the start of a list item.

Verify: delete backward at the start of a list item without the Backspace key, for example with Ctrl+H on macOS or by dispatching `DELETE_CHARACTER_COMMAND` with `true`; the result matches Backspace. Before, the command merged the item into the previous item or block, removed an empty item, and deleted a block decorator right before the list. A `DELETE_CHARACTER_COMMAND` handler registered at `COMMAND_PRIORITY_LOW` or below no longer receives a deletion that the list handles this way, as it already did not for the Backspace key. Backspace on Android Chrome is unchanged: the Samsung Keyboard sends a Backspace key event, which the list already handled, and with a keyboard that sends `beforeinput` instead (checked with HeliBoard), Chrome selects the range back to the end of the previous item before the command runs, so the command sees that range and merges the item as before. An item that only holds a nested list is still left to the other handlers. Deleting forward, deleting a selection that is not collapsed, and deleting backward elsewhere in a list are unchanged.
