---
lexical: patch
---

[fix] Prevent default in `$shouldPreventDefaultAndInsertText` when the anchor `TextNode` has no backing DOM element yet so rapid single-character insertions in the same task are not dropped before reconciliation
