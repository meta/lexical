---
'@lexical/table': patch
---

[fix] Copy both tables in full when a selection starts in one table and ends in another

Verify: Shift-click from the middle of one table into the middle of another in both directions. Copy and paste as plain text and HTML. Both tables and the content between them should be complete. Also Shift-click from a paragraph into a merged cell that spans the last two rows in the rightmost column. Check that every cell in the last row is copied.
