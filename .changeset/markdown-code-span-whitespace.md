---
'@lexical/markdown': patch
---

[fix] Keep a tab inside inline code as part of the code when importing Markdown, and keep a paragraph that holds only whitespace inline code instead of dropping it

Verify: import `` `a<tab>b` `` and check that it is one inline-code text node that exports back unchanged. Import a paragraph that holds only `` ` ` `` between two other paragraphs and check that it is kept.
