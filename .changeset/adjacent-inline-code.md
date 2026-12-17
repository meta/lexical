---
'@lexical/markdown': patch
---

[fix] Export adjacent inline code as one Markdown span when only the text style changes

Verify: Apply a text color to part of an inline code span. Export the paragraph or a selection across the color change to Markdown and import it again. The code should retain its original text without extra backticks.
