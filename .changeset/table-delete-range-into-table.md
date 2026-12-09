---
'@lexical/table': patch
---

[fix] Deleting a range that runs from outside a table into it by character or by word (`DELETE_CHARACTER_COMMAND`, `DELETE_WORD_COMMAND`) removes the whole table, as Backspace and Delete already did, instead of leaving an emptied part of it

Verify: put the caret in the paragraph below a table and press Shift+ArrowUp until the selection reaches into the table, then delete by word (Option+Backspace on macOS, Ctrl+Backspace elsewhere) or press Ctrl+H on macOS; the table is removed, as with Backspace. With two tables next to each other, or a table followed by an element that cannot be empty and starts with a table, Backspace or Delete on a range from the paragraph above into the first table removes only that table; before, it removed the other table too. A range reaching into a table that is the first or last child of a table cell removes that whole inner table instead of emptying part of it, and one reaching from outside another element that cannot be empty into a table at its start or end removes that element with the table when the range leaves nothing else in it, instead of leaving part of the table. A shadow root that holds both ends of the range, like the playground's page content, stays even when the range empties it, as it does when the range holds no table. Line deletion (`DELETE_LINE_COMMAND`) is unchanged.
