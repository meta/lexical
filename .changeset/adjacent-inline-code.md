---
'@lexical/markdown': patch
---

[fix] Export adjacent inline code as one span when it differs only in formatting Markdown cannot represent, such as text color or underline

Verify: Apply a text color to part of an inline code span. Export the paragraph or a selection across the color change to Markdown and import it again. The code should retain its original text without extra backticks.
