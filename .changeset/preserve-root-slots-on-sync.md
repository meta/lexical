---
'@lexical/yjs': patch
---

[fix] Avoid writing a paragraph back to Yjs when receiving only named root slots

Verify: Run `pnpm run test-unit RootSlotSync.test.ts` in the Lexical repository. Receiving a slot on a root without a body should not add a paragraph. If local or concurrent deletions remove the last body paragraph, both editors should still have an editable body and keep the slot.
