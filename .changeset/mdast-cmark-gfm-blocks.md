---
'@lexical/mdast': patch
---

[perf] Strict Markdown export searches only the blocks that may need a character reference for cmark-gfm, so a large document with one repair exports many times faster

It searches the top-level blocks that may need a reference, or the items of a list or the children of a block quote that is more than half the export, together with every block that holds a definition. It still searches the whole document, as fast as 0.54.0, when the serializer is configured beyond lexical's own (an option such as `bullet` or `fences`, or a to-markdown handler, escape or join of your own), when raw HTML written by an export rule holds a line that a blank line may not end or that may start a list or code (a comment, `<pre>`, a fence, `- x`), or when the blocks to search are more than half the export. An attempt in brackets is judged by what the labels match of the definitions, without parsing. micromark reads the export as before either way. In a 1 MB document with one repair, the export takes about 55 ms where 0.54.0 takes about 940 ms.
