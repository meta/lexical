---
'lexical': patch
---

[fix] Delete in an empty block leaves the caret at the start of the next block

Verify: put an empty paragraph between two headings, press Delete in it and type. The text goes into the heading below, and no new paragraph appears. Backspace in an empty block after a block that ends with a block-level shadow root now puts the caret at the end of the shadow root's content, as Backspace in an empty block right after a shadow root already does.
