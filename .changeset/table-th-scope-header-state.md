---
'@lexical/table': patch
---

[fix] Imported `<th scope>` cells keep the header row or column they belong to

`<th scope="col">` now imports as `TableCellHeaderStates.ROW` (a cell in a header row) and `<th scope="row">` as `TableCellHeaderStates.COLUMN` (a cell in a header column). They were swapped, so a column inserted between two `scope="col"` headers got a `<td>` in the header row, and a row inserted below them got `<th>` cells.

Only new imports change. Cells in documents that were already saved keep the header state they were imported with.

Verify: import a table whose first row is `<th scope="col">` cells and insert a column; the new cell in the first row is a `<th>`.
