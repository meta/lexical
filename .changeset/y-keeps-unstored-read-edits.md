---
'@lexical/y': patch
---

[fix] Keep an unstorable slot and read-time edit when a read-only binding keeps unstored state and app code edits its line in a remote read's update

Verify: set a named slot on a paragraph (making the binding read only with `UNSUPPORTED_SLOTS_WARNING`), then edit that paragraph from a `selectionTransform` or queued update during a remote read on another line: the slot and the app's edit remain on the editor.
