---
'@lexical/markdown': patch
---

[fix] Recognize Windows and carriage-return line endings when preserving Markdown newlines

Verify: Import a Markdown document with Windows line endings and `shouldPreserveNewLines` enabled. A heading after a fenced code block remains a heading, and blank lines are preserved.
