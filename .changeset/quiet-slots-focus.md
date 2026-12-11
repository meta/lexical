---
'lexical': patch
---

[fix] Keep collaborator cursors visible inside editable slots and custom editable regions.

Verify: Move a caret from regular text into a PullQuote or Review field in a collaborative editor, then focus a control outside the editor. The peer sees the caret inside the field and sees it disappear when focus leaves.
