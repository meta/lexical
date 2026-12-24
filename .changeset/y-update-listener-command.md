---
'@lexical/y': patch
---

[fix] Save edits made by commands dispatched from update listeners while a remote change is waiting to be read

Verify: Apply a remote change during a local edit and dispatch an editing
command from the update listener. The command's edit should appear once on
other clients and after reloading the shared document, with both clients'
changes preserved.
