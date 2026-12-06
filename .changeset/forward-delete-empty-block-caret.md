---
'lexical': patch
---

[fix] Delete in an empty block leaves the caret at the start of the next block

Verify: put an empty paragraph between two headings, press Delete in it and type. The text goes into the heading below, and no new paragraph appears.
