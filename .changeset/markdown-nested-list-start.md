---
'@lexical/markdown': patch
---

[fix] Keep the start number of a nested ordered list in Markdown import and shortcuts

Verify: a numbered list nested in another numbered list now starts at the number written in the Markdown, instead of the start number of the outer list. The same applies to an indented numbered item typed with the Markdown shortcut.
