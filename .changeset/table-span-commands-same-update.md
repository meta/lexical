---
'@lexical/table': patch
---

[fix] Inserting rows or columns, or deleting columns, no longer over-grows or over-trims a merged cell that was changed earlier in the same update

`$insertTableRowAtNode`, `$insertTableColumnAtNode` and `$deleteTableColumnAtSelection` grow or trim a merged cell that the inserted or deleted rows or columns pass through. Such a cell is visited once per row or column it covers, and each visit read its span again. When the cell was already writable in the update, each visit changed the span again: inserting two rows in one update (as the playground's table menu does for a two-row selection) next to a cell merged across three columns grew that cell by 4 rows instead of 2, and deleting a column under a cell merged in the same update could remove the cell. Each cell is now changed once, from the span it had before the command, as `$deleteTableRowAtSelection` already does. A single insert or delete in its own update already worked and is unchanged.

Verify: in a 3x4 table, merge A1:C2, then in one `editor.update` call `$insertTableRowAtNode` twice on D1; the merged cell has `rowSpan` 4 and every row has four columns.
