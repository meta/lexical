---
'@lexical/y': patch
'@lexical/table': patch
---

[fix] Restore selected decorators and table cells when undoing a collaborative edit

Verify: Select an image or a block of table cells, type over the selection, then undo and redo. Undo should select the restored content. Redo should put the caret after the replacement text.
