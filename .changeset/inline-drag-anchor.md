---
'lexical': patch
---

[fix] Keep the selection inside a link when dragging from its start

Verify: place a link immediately after plain text. Drag from the left edge of the link to its middle. The selection should start at the first character of the link, and the toolbar should recognize the link without another click.
