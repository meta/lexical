---
'@lexical/yjs': patch
---

[fix] Keep collaborative editors from inserting an empty paragraph when the document root contains only named slots

Verify: With two editors connected, remove the last regular paragraph while keeping a named slot on the root. Neither editor should add a paragraph until the last slot is removed.
