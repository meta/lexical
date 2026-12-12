---
'@lexical/list': patch
'@lexical/html': patch
---

[fix] Keep an empty list item, and the numbers after it, when a nested list that follows it is exported to HTML and imported back

Verify: HTML export snapshots of lists with nested lists. In an export of the whole list (no selection), a nested list after an empty item is now a `<li style="list-style-type: none;">` of its own; before, it went into the empty item's `<li>`, so the import lost the empty item and renumbered the items after it. This also holds for an empty item whose own style is `list-style-type: none`. A nested list that directly follows an item with content still goes into that item's `<li>`. This also holds when a `ListNode` subclass or export override returns its own output instead of spreading the list's. A wrapper's own `after` no longer moves its nested list into the `<li>` before it, so code that calls `exportDOM()` and its `after` outside `$generateHtmlFromNodes` gets a `<li style="list-style-type: none;">` of its own. An item export override that drops a wrapper's `after` now gets the nesting instead of a separate `<li>`, unless the wrapper's `<li>` carries a `data-` attribute other than Lexical's own `data-lexical-` ones (a block id, for one), which keeps it separate. Every `<li>` that holds only a nested list and is exported on its own (for example at the start of a list) now has `style="list-style-type: none;"`.
