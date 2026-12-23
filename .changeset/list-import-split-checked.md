---
'@lexical/list': patch
---

[fix] Keep the checked state of a checklist item that is split around a nested list on HTML import

Content after a nested list in the same `<li>` goes in an item of its own after the nested list. In a checked item, that new item came in unchecked.

Verify: pasting `<ul><li><input type="checkbox" checked>a<ul><li>b</li></ul>c</li></ul>` gives a checked `a` and a checked `c`; before, `c` was unchecked.
