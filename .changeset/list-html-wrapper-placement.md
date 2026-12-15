---
'@lexical/list': patch
---

[fix] Keep an empty list item, and the numbers after it, when a nested list that follows it is exported to HTML and imported back

Verify: HTML export snapshots of lists with nested lists. A nested list after an empty item is now a `<li style="list-style-type: none;">` of its own; before, it went into the empty item's `<li>`, so the import lost the empty item and renumbered the items after it. A nested list that directly follows an item whose `<li>` draws something before it (text, a line break, an image) still goes into that item's `<li>`. Every `<li>` that holds only a nested list and is exported on its own (for example at the start of a list) now has `style="list-style-type: none;"`. An export override of a nested-list item has to keep the `after` from `$next()` for its nested list to go into the item before it.
