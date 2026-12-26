---
'@lexical/react': patch
---

[fix] Prevent duplicate text when collaborators type past the character limit

`CharacterLimitPlugin` now sends the text and its overflow marking in the same edit.
In a shared document, run the plugin on every editor that writes text so peers receive the marking with the edit.
Even in a single editor, `OnChangePlugin` now sees the `OverflowNode` in the edit that crosses the limit.

Verify: With a five-character limit in both editors, type `Hello!` in one.
Both editors should show `Hello!` with just the exclamation mark highlighted and a count of `-1`.
