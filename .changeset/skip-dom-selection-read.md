---
'lexical': patch
---

[perf] Allow non-interactive initialization updates to skip native selection reads

Pass `skipDOMSelectionRead: true` to `editor.update()` to start with a clone of the current model selection instead of reading the browser selection. This avoids forcing style and layout when registering transforms after mounting a large document with no selection. Existing callers are unchanged. Combine with `SKIP_DOM_SELECTION_TAG` to skip writing the DOM selection too; do not use for user input or when importing a native selection is required.

Verify: initialize an unfocused editor with no selection, then focus it, select text, and edit normally. Later updates without the option must still import the native selection.
