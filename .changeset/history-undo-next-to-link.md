---
'@lexical/history': patch
---

[fix] Enter, Backspace or Delete next to a link or mark, and an element inserted right after text, get their own undo step instead of merging into the edit before them

Verify: put the caret right before a link, type a word, wait a second, press Enter and undo; the paragraphs are joined again and the word is still there. Then type another word, undo it, press Enter and redo; nothing changes.
