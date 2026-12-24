---
'@lexical/table': patch
---

[fix] Clamp a table cell's serialized `colSpan` to 1000 and `rowSpan` to 65534, the limits browsers apply

`TableCellNode.importJSON`, which `parseEditorState` and pasting Lexical's own clipboard format go through, accepted a span of any size. Every grid column a cell spans is an entry in the table map, so one cell with a `colSpan` of 1,000,000 made the table transform pad each other row with a million cells, and a `colSpan` of 1e9 made loading the table, or exporting it with `$generateHtmlFromNodes`, throw `RangeError: Invalid array length`. A span past the limit now reads as the limit, which is also how a browser renders it. The HTML import applies the same limits, which browsers already did when reading `colSpan` and `rowSpan` but happy-dom (used by `@lexical/headless/dom`) did not.

Verify: stored or pasted tables with a `colSpan` over 1000 or a `rowSpan` over 65534. They now load with 1000 and 65534, and `exportJSON` writes the clamped values.
