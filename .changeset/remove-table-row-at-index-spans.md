---
'@lexical/table': patch
---

[fix] `$removeTableRowAtIndex` keeps row spans valid, as `$deleteTableRowAtSelection` does

Verify: tables with merged cells where you call `$removeTableRowAtIndex`: a span through the removed row is one row shorter, a cell that starts in it and spans further moves to the next row, and a ragged table is first padded to its widest row, as `$deleteTableRowAtSelection` does. `$deleteTableRowAtSelection` with the caret in another cell of a table's last row, while a cell of that row spans past the table, now removes the row and moves the caret to the row above instead of throwing `Expected a TableRowNode`.
