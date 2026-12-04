---
'@lexical/y': patch
---

[perf] Skip redundant block-id settlement and derived-id synthesis on reads of stored documents

When reading stored documents into `@lexical/y` with `BlockIdExtension` enabled, skips settlement for stored `s:blockId` values that are already unique, valid, non-derived, not held by another live block, and present on the read node; skips unaffected dirty nodes in `$touchChanged` when no ID is repeated; and avoids synthesizing `derivedLineId()` when a block already stores `s:blockId`. Block IDs, read-only placeholder and fallback IDs, document order, and fresh-read state remain unchanged.
