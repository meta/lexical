---
'@lexical/y': patch
---

[fix] Show every collaborator the same list items, and lose none, when a list that holds blocks is in a shadow-root quote

With `ListItemBlocksExtension`, an item of such a list that held more than one block showed as one item to its author and as one item per paragraph or heading to everyone else, and to the author after a reload or a collaborator's edit. The next edits of the list could then delete text for good: with one item that held a paragraph and a table, two people who each added an item after it, one after the other, deleted the item's text and the table. The same happened in other containers that declare inline content, and in lists of a class stored as a node of its own (one that writes its own JSON, for example). An item there that only nests a list showed with an extra empty paragraph, also in documents written without the extension, and what someone typed in the nested list could be lost when someone else typed in another item.

Documents that still hold their text show correctly: what is stored for items with blocks does not change. An item that only nests a list is now stored as it is without the extension; one stored with an empty line before keeps showing it. In all lists stored this way, with or without the extension, a collaborator deleting the item between two nested lists no longer shows the second list's items twice.

The nightlies from `0.54.1-nightly.20261223.0` until the first one that includes this fix have the extension without it. Do not use the extension with them: a client on one of them can lose the words of others in the same room, also of clients that have the fix.

Verify: with `ListItemBlocksExtension`, put a list in a quote made with `$createQuoteNode({shadowRoot: true})`, add a second paragraph to an item, and open the document in another tab: both show one item with two paragraphs.
