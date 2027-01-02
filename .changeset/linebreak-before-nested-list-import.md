---
'lexical': patch
---

[fix] Import `<li>a<br><br><ul>…</ul></li>` with one line break, so a list item that ends with a line break before a nested list no longer gains a line break on each copy and paste

Verify: `isLastChildInBlockNode` also returns true for a `<br>` in an `<li>` that follows another `<br>` when only `<ul>` or `<ol>` elements follow it, so the HTML importers drop that `<br>` as the terminator that the HTML export writes after a trailing line break. Pasted HTML such as `<li>a<br><br><ul>…</ul></li>` now gives the item one LineBreakNode instead of two. A single `<br>` before a nested list, and two `<br>` followed by anything besides nested lists (even whitespace), import as before.
