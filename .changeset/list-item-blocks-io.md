---
'@lexical/list': patch
'@lexical/html': patch
'@lexical/markdown': patch
'@lexical/mdast': patch
---

[feature] HTML, Markdown and mdast read and write list items that hold blocks (`ListItemBlocksExtension`) as `li > paragraph block*`

HTML import (the `DOMImportExtension` rules, the legacy `importDOM`, clipboard paste and Word paste) keeps an `<li>`'s blocks, its first paragraph as the head (its alignment and direction go to the item), with no empty paragraph from whitespace, `<br>` or wrapping spans; a first block of another kind follows an empty head. HTML export writes a lone head as `<li>text</li>`, the same HTML as an item without blocks. `@lexical/markdown` and `@lexical/mdast` write an item's blocks under it, indented as CommonMark nests them, and read them back into it; block shortcuts typed in a head do what they do in an item without blocks. Content after a nested list goes in an item after it, which keeps the item's checked state in a check list, and which `$isListItemContinuation` (new, experimental) tells, and which the exporters write back after the nested list. `@lexical/markdown` writes an item that is stored after others with a nested list first, and then only lists, each followed by at most one paragraph of text, as an edit of it leaves it: the lists nested in the item before, and each paragraph an item.

Verify: the HTML importers now put an item's content after a nested list (`<li>a<ul><li>b</li></ul>c</li>`) in an item after the nested list, where they put it before the nested list (the DOMImportExtension rules joined it to the item's text with a line break, which is no longer left where the list was); editors without `ListItemBlocksExtension` are otherwise unchanged.
