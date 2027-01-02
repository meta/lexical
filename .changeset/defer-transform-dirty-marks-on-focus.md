---
'lexical': patch
---

[fix] Defer `registerNodeTransform` dirty marks when a selection-only update (such as `editor.focus()`) is pending so `OnChangePlugin` does not fire a spurious `onChange` on initial load
