---
'@lexical/list': patch
---

[fix] Don't throw in the Word list importer when a MsoListParagraph element has an extra class

Verify: import or paste HTML that has `<meta name="Generator" content="Microsoft Word...">` and a `<p>` whose class list contains a `MsoListParagraph*` token next to another class or with surrounding whitespace (e.g. `<p class=" MsoListParagraph">`). Previously the whole HTML import threw a `TypeError`; now the paragraph imports through the normal pipeline.
