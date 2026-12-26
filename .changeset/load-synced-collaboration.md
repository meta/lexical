---
'@lexical/react': patch
'@lexical/yjs': patch
---

[fix] Show existing document content when a collaboration plugin mounts after its provider has synced

Verify: Connect the provider to a non-empty document before mounting either collaboration plugin. Check that the text appears immediately, edits sync both ways, and reopening the document shows the latest content once.
