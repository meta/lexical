---
'@lexical/mdast': patch
---

[fix] Write the character references for cmark-gfm in an item of a tight list beside a backtick in another item

Verify: With the default `exportPunctuation: 'strict-commonmark'` and no syntax of your own in `micromarkExtensions`, an export rule that writes the lines `` - ` `` and `- x ©_a_` exports the second as `- x &#xA9;_a_` (in 0.54.0, `- x ©_a_`, which GitHub renders with literal underscores).
