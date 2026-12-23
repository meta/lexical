---
'@lexical/react': patch
---

[fix] Prevent duplicate text when collaborators type past the character limit

`CharacterLimitPlugin` now sends the text and its overflow marking in the same edit.
This keeps two editors from marking the same characters twice.

Verify: With a five-character limit in both editors, type `Hello!` in one.
Both editors should show `Hello!` with just the exclamation mark highlighted and a count of `-1`.
