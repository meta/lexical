---
'@lexical/y': patch
'@lexical/table': patch
---

[fix] Restore selected decorators and table cells when undoing a collaborative edit

Verify: Replace a selected citation chip with text, or paste text into selected table cells. Undo should reselect the chip or the original cells. Redo should restore the edit and the caret position from before undo.
