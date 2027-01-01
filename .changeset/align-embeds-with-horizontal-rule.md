---
'@lexical/react': patch
---

[fix] Aligning a selection that holds a `BlockWithAlignableContents` embed no longer throws when a horizontal rule is selected too, and aligns every block in a node selection

Verify: put a paragraph, a horizontal rule and an embed in the editor, select all and choose center alignment; the paragraph and the embed are centered and no error is reported. Then click one embed, Shift+click another and choose right alignment; both move.
