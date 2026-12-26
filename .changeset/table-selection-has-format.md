---
'@lexical/table': patch
---

[fix] `TableSelection.hasFormat` reports the formats of the text inside every selected cell, and text formats on a cell selection toggle from that answer

Verify: select several table cells whose text is bold, including cells that start with a heading or a list. The toolbar shows Bold as active, one press removes bold from every selected cell, and a second press bolds them all.
