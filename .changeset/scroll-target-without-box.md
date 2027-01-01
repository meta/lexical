---
'lexical': patch
---

[fix] Revealing the caret no longer scrolls toward an element that renders no box

Verify: end a paragraph with an inline decorator, hide the line break Lexical adds right after it (the `br[data-lexical-managed-linebreak]` that follows the decorator) with `display: none`, scroll the editor's container so the editor's top is above the window, and click right after the decorator. The page does not move.
