---
'@lexical/y': patch
---

[perf] Reduce block ID work when opening stored documents

Opening a stored document with `BlockIdExtension` performs less block ID work while preserving block IDs, their order, and the document contents, including read-only placeholder and fallback IDs.
