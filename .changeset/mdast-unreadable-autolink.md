---
'@lexical/mdast': patch
---

[fix] A link that Markdown export would write as an autolink (`<…>`) that does not read back as one is written in resource form (`[a@b_c.de](mailto:a@b_c.de)`)

Verify: A link whose text is its URL, or the address of its `mailto:` URL, but which micromark does not read as an autolink, exported as one anyway and read back with `<` and `>` as text. Examples are an email whose domain holds `_` (`<a@b_c.de>`) or a label longer than 63 characters, or whose address holds `!` before the `@`, and a link whose scheme is longer than 32 characters. In a table cell, so did an email link whose address holds `|`, and a link whose URL holds an odd number of backslashes right before a `|` lost one of them. This happened to such a link made in code, and to an email literal imported with GFM once text was typed right before or after it (`see a@b_c.de` then `x` exported as `see <a@b_c.de>x`). These now export as `[text](url)` and read back as the same link. Links that read back as autolinks export as before. `ConstructName` from mdast-util-to-markdown now includes `'lexicalTableCell'` when `@lexical/mdast`'s types are loaded.
