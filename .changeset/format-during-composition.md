---
'lexical': patch
---

[fix] A text format command sent while the browser composes text with an input method (IME) no longer cuts the composition: the composed word is kept as typed and the format applies to the text typed after it

`$formatText` and `$setTextFormat` on the caret during a composition record the change and apply it to the caret when the composition ends. Before, they changed the caret's format and released the editor's composition early, after which the browser's commit could duplicate, lose or format the composed word depending on the browser (iOS lost or duplicated it). The new `$getEffectiveTextFormat(selection)` returns the selection's format including such a pending change, so a toolbar can show it at once.

Verify: press Bold (or dispatch `FORMAT_TEXT_COMMAND`) while an IME composes a word, then end the composition and type. The composed word should stay unformatted and the text typed after it should be bold. A toolbar that reads `selection.format` or `selection.hasFormat()` sees the change only after the composition ends; read `$getEffectiveTextFormat(selection)` with the editor active (`editor.read()`, or `editorState.read(fn, {editor})`) to show it at once, and to compute the value passed to `SET_TEXT_FORMAT_COMMAND` or `$setTextFormat`.
