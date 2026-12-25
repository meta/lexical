---
'@lexical/mdast': patch
---

[fix] Typing `[ ] ` or `[x] ` on an item of a bullet list that already has task items marks only that item, keeping the list a bullet list and its plain items plain

Verify: with `MdastShortcutsExtension`, import `- a\n- b\n- [x] done`, put the caret at the start of `b` and type `[ ] `; it exports as `- a\n- [ ] b\n- [x] done` (before, `a` also got a checkbox). Typing `- [ ] ` in a new paragraph, or `[ ] ` at the start of an item of a bullet list with no task items, still makes a check list.
