---
'@lexical/mdast': patch
---

[fix] Write the character references for cmark-gfm in a strict Markdown export only beside syntax that lexical provides

They are written only where every micromark extension of the import is syntax that lexical provides (strikethrough, task list items, literal autolinks and tables), or one in `micromarkExtensions` that only disables `autolink`, `codeIndented`, `htmlFlow` or `htmlText`. Beside any other syntax, parser state can cross blocks, and matching cmark-gfm there needs whole-document parses whose cost grows with the repairs, so such an export, including one with a GFM extension added directly such as `gfmTable()`, writes the text as it did before 0.54.0. The syntax objects that lexical contributes to `micromarkExtensions` are now frozen copies, which cannot be changed.

Verify: With `micromarkExtensions: [gfmTable()]`, `©` followed by `_a_` written by an export rule exports as `©_a_` (in 0.54.0, `&#xA9;_a_`).
