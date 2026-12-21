---
'lexical': patch
---

[fix] Keep highlight, subscript and superscript in HTML export when they are combined with code or highlight

A text node renders only one of code, highlight, subscript and superscript as its outer tag, so `exportDOM` wrote, for example, inline code that is also highlighted as a bare `<code>`, and the other format was lost on copy and paste or any HTML round trip. The missing formats are now exported as `<mark>`, `<sub>` and `<sup>` wrappers.

Verify: HTML export snapshots of text that combines code, highlight, subscript or superscript.
