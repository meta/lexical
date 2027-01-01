---
'@lexical/history': patch
---

[fix] Undoing Enter, Backspace or another change to a link, comment or other element next to unchanged text no longer also takes back the edit before it

Verify: put the caret right before a link, type a word, wait a second, press Enter and undo; the paragraphs are joined again and the word is still there. Then type another word, undo it, press Enter and redo; nothing changes.
