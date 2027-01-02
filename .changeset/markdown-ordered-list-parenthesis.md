---
'@lexical/markdown': patch
---

[feature] Import, export, and type ordered lists with the `)` delimiter

Verify: Markdown such as `1) a` / `2) b` imports as an ordered list and exports with `)`, falls back to `-` when converted to a bullet or check list, and typing `1) ` starts an ordered list when `ORDERED_LIST` is registered.
