---
'lexical': patch
---

[fix] Keep collaborator cursors visible inside editable slots and custom editable regions.

Verify: Register `FOCUS_COMMAND` and `BLUR_COMMAND` handlers in an editor with a named slot inside a decorator or another region marked with `$markSlotEditable`. The handlers receive the region as the event target when focus enters or leaves the editor through it. Moving focus between the region and the editor root keeps the editor focused.
