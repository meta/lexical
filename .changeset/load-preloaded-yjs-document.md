---
'@lexical/react': patch
'@lexical/yjs': patch
---

[fix] Show content already loaded into a Yjs document when CollaborationPlugin mounts

Verify: Mount `CollaborationPlugin` with a provider whose Yjs document already contains editor content. The content should appear without waiting for another Yjs update. Remount with the same document and verify that the content appears once and that another peer receives the first edit.
