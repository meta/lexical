---
'@lexical/list': patch
---

[fix] Recognize Word list paragraphs that carry an extra class

The Word list import rule matched `<p>` elements by class token but validated
them against the whole `className` with an anchored regex, so a
`MsoListParagraph*` element with an extra class or surrounding whitespace
(e.g. `<p class=" MsoListParagraph">`) was matched by the rule yet rejected by
the walk, leaving no items and throwing a `TypeError` that aborted the entire
HTML import. Detection now uses `classList.contains` everywhere, so these
paragraphs import as list items.

Verify: importing or pasting HTML that has `<meta name="Generator" content="Microsoft Word...">` and a `MsoListParagraph*` paragraph whose class list includes another class or leading/trailing whitespace.
