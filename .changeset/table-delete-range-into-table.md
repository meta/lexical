---
'@lexical/table': patch
---

[fix] Deleting a range that runs from outside a table into it by character or by word (`DELETE_CHARACTER_COMMAND`, `DELETE_WORD_COMMAND`) removes the whole table, as Backspace and Delete already did, instead of leaving an emptied part of it

Verify: put the caret in the paragraph below a table and press Shift+ArrowUp until the selection reaches into the table, then delete by word (Option+Backspace on macOS, Ctrl+Backspace elsewhere) or press Ctrl+H on macOS; the table is removed, as with Backspace. With two tables next to each other, Backspace or Delete on a range from the paragraph above into the first table removes only that table; before, it removed the second table too. A range reaching into a table that is the first or last child of a table cell removes that whole inner table instead of emptying part of it. Line deletion (`DELETE_LINE_COMMAND`) is unchanged.
