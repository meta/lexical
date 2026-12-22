---
'lexical': patch
'@lexical/list': patch
---

[fix] Preserve formatting, list kind and check state when editing single-line items with `ListItemBlocksExtension`

Verify: Format a range across two items, press Enter then Delete between checked items, and paste a list into an empty bullet. Copying all the text of one checked item should keep the check, while copying a fragment should paste only the selected text.
