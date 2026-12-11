---
'lexical': patch
---

[fix] Drop `onUpdate` and `$onUpdate` callbacks when their update is discarded

Verify: Register a completion callback in an update that throws, then commit another edit. Only the successful edit's callback should run.
