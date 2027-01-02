---
'@lexical/list': patch
---

[perf] Changing the type of a long list is no longer quadratic

`$insertList` over many selected items now replaces each list once.
