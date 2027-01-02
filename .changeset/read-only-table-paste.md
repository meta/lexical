---
'@lexical/table': patch
---

[fix] Prevent pasting into selected table cells in a read-only editor

Verify: select multiple table cells, make the editor read-only, and paste. The cell contents must stay unchanged. Enable editing again and confirm that pasting into the selected cells still works.
