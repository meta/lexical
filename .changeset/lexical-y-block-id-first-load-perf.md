---
'@lexical/y': patch
---

[perf] Skip redundant block-id settlement and derived-id synthesis on first load of stored documents

Block IDs loaded into `@lexical/y`, their order, and fresh-read state are unchanged: only IDs that are duplicated, malformed, derived, previously stored, or held by another live block are settled on initial load.
