---
'@lexical/clipboard': patch
---

[fix] Pasting HTML whose top-level content is inline (a copied text fragment such as `<span>text</span>`) over selected text in a heading inserts the text in the heading instead of replacing the heading with a paragraph; `ClipboardDOMImportExtension` imports an inline-only fragment without the document root paragraph wrapper, matching the legacy `$generateNodesFromDOM` paste path

Verify: copy a text fragment from a regular paragraph on an HTML page (or write `<span>Lexical is an extensible text editor framework</span>` into the clipboard's `text/html` slot), select all text in a heading, and paste. The heading stays and the pasted text is inserted in place of the selection instead of the heading becoming a paragraph. Pasting a fragment with a top-level block element such as `<p>` still replaces the heading.
