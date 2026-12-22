---
'@lexical/yjs': patch
---

[fix] Keep the surrounding text's format when collaborators delete a formatted word in the v1 binding

Upgrade all v1 collaborators that can open the document. Older bindings can still clean up the preserved marker, change formatting, and misplace or lose later edits.

Verify: Have two editors delete opposite halves of a bold word, then reload the document. The text that followed the word keeps its original formatting. Type in that text and check that the edit reaches the other editor. Undo and redo one editor's deletion. Its half of the word should come back bold on both editors and disappear again.
