---
'@lexical/mdast': patch
---

[fix] Emphasis, strong or strikethrough opened right after a letter or decimal digit of any script, such as `café*x*` or `слово*курсив*`, stays as typed, as it already did after an ASCII letter or digit

Verify: with `MdastShortcutsExtension`, type `café*x*` and `cafe\u0301*x*` (a combining accent); both stay as typed. Text written without spaces between words still converts after a letter (`日本*語*`, `ภาษาไทย*เอียง*`), as does `café *x*` after a space, `❤️*x*` after an emoji and `½*x*` after a fraction. Markdown import is unchanged.
