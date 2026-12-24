---
'@lexical/yjs': patch
---

[fix] Keep the caret inside a paragraph when a peer removes its children

Verify: With two collaborating editors, select the end of a paragraph containing two line breaks. Clear the first editor's local awareness, then remove both line breaks from the other editor. The first editor's caret stays in the now-empty paragraph.
