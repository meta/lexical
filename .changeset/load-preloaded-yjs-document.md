---
'@lexical/react': patch
---

[fix] Show content already loaded into a Yjs document when a collaborative editor mounts

Verify: Mount `CollaborationPlugin` with a provider whose Yjs document already contains editor content. The content should appear without waiting for another Yjs update.
