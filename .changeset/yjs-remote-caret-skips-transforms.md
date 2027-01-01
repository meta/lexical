---
'@lexical/yjs': patch
---

[fix] Run no transform over a collaborator's change that moves the caret

A collaborator's change is applied without node transforms, but if it moved the local selection, Lexical dispatched `SELECTION_CHANGE_COMMAND` in an update of its own, which ran every transform over what they had changed. A transform could then change what they wrote in this editor only, and what was typed there next could be lost (collab v1) or stored twice (v2). That update now skips transforms too.

Verify: with a caret after some text and a `TextNode` transform that changes text holding `|`, the transform no longer runs when a collaborator types `|` before the caret. A `SELECTION_CHANGE_COMMAND` listener that edits content while a collaborator's change is applied no longer gets transforms on its edits, which were never sent to the others: make them in `$onUpdate(() => editor.update(...))`, as the docs say.
