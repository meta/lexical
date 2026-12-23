---
'@lexical/list': patch
---

[feature] Add `INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND` to insert an empty paragraph in the same list item with `ListItemBlocksExtension`

Verify: Dispatch the command with the caret in the middle of a list item's head or a later paragraph. The whole paragraph stays intact and the caret moves to a new paragraph immediately after it. Enter and Shift+Enter are unchanged.
