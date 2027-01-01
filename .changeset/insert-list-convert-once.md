---
'@lexical/list': patch
---

[perf] Changing the type of a long list is no longer quadratic

`$insertList` over many selected items now replaces each list once.

Verify: select across list items and change the list type. The document is the
same as before. A selection point that sat between two items can now stay on the
list, where it used to move to the end of the item before it.
