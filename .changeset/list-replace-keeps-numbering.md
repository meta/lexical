---
'@lexical/list': patch
---

[fix] Continue a numbered list's numbering after a middle item is converted to another block type, instead of restarting the split-off list at 1

Verify: in a numbered list, convert a middle item to a paragraph, heading or code block and check that the items after it keep their numbers.
