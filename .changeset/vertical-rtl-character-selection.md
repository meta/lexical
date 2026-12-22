---
'@lexical/selection': patch
---

[fix] Check the correct neighboring node when moving the caret with arrow keys in vertical-rl text with RTL direction.

Verify: In a vertical-rl paragraph with RTL direction, place the caret at the end of a word immediately before an inline decorator. Press ArrowLeft and check that the decorator is selected.
