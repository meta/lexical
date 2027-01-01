---
'@lexical/markdown': patch
---

[fix] Drop the closing `#` sequence of an ATX heading when importing Markdown

Verify: Markdown import of headings that end in `#`s, such as `## Hello world ##` (now "Hello world") and `# Hello C#` (unchanged). Heading text saved by an earlier version that ends in a space and `#`s now imports without them, and exporting such headings escapes the final `#` so they round-trip.
