---
'@lexical/list': patch
'@lexical/html': patch
---

[fix] Keep an empty list item, and the numbers after it, when a nested list that follows it is exported to HTML and imported back

Verify: HTML export snapshots of lists with nested lists. In an export of the whole list (no selection), a nested list after an empty item is now a `<li style="list-style-type: none;">` of its own; before, it went into the empty item's `<li>`, so the import lost the empty item and renumbered the items after it. This also holds for an empty item whose own style is `list-style-type: none`. A nested list that directly follows an item with content still goes into that item's `<li>`. This also holds when a `ListNode` subclass or export override returns its own output instead of spreading the list's. Every `<li>` that holds only a nested list and is exported on its own (for example at the start of a list) now has `style="list-style-type: none;"`.
