---
'@lexical/mdast': patch
---

[fix] A name like `__init__` inside another construct keeps its underscores when that construct's closing delimiter is typed, as in `*the __init__*`, `~~old __init__~~`, `**__init__**` or `[see __init__](https://example.com)`

Verify: with `MdastShortcutsExtension`, type `*the __init__*`; it becomes an italic `the __init__`. `__two words__` inside emphasis still converts to strong, and Markdown import is unchanged.
