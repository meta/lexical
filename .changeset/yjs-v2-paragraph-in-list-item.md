---
'@lexical/yjs': patch
---

[fix] Collab v2: show a paragraph in a list item as it is stored

Backspace at the start of a code block or quote in a list item, turning such a block or a heading into a paragraph, and Enter after a quote or heading in one leave a paragraph in the item (without `ListItemBlocksExtension`). In collab v2 (`syncLexicalUpdateToYjsV2__EXPERIMENTAL`), another editor that got the paragraph after the item's text joined the two and wrote that back, and one that got an empty paragraph there left it out. An editor that opened the document later did the same. They now show the paragraph, as it is stored. V1 always did.

Verify: in two v2 editors with `ListExtension`, an item that holds `a` and then a code block `b`: Backspace at the start of `b` in one gives a paragraph `b` in both; before, both showed `ab` on one line.
