---
'lexical': patch
---

[fix] Revealing the caret no longer scrolls toward an element that renders no box

Verify: hide the line break after a block-level decorator with `display: none`, scroll the editor's container so the editor's top is above the window, and click right after the decorator. The page does not move.
