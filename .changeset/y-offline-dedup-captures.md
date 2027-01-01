---
'@lexical/y': patch
---

[fix] Deduplicate offline captures when multiple tabs restore the same closed writer's slot and learn the server epoch moved

Verify: Open two tabs restoring the same closed offline writer's unsynced slot, advance the server epoch, and run `recoverYOfflineEdits` on the new epoch; confirm only one capture is stored and each offline edit is recovered once, while distinct offline writers, peer updates received after restore, abandoned-claim retakes, storage limits, and `store.clear` continue to behave as before.
