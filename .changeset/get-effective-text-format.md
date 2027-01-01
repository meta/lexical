---
'lexical': patch
---

[feature] Add `$getEffectiveTextFormat(selection)`: the selection's format including a text format change requested while the browser composes, which is applied to the caret when the composition ends

Read it with the editor active (`editor.read()`, or `editorState.read(fn, {editor})`); without one it returns `selection.format`.
