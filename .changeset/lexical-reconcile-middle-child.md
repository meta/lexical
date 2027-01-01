---
'lexical': patch
---

[perf] The reconciler no longer rereads every top-level block when blocks change in place, as when a character is typed: only the changed blocks are reconciled, when they are next to each other. The first such change after a block is added or removed still rereads them once, as before.
