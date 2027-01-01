---
'@lexical/mdast': patch
---

[fix] Export only the selected part of a code block in `$convertSelectionToMarkdownString`

Verify: select part of a code block and export the selection. The fenced block should hold only the selected code, with its language. Before, a selection inside the block exported an empty string, and one that crossed its edge exported the whole block.
