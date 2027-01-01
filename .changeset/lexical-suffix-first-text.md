---
'lexical': patch
---

[fix] An element two levels above a parent of four or more blocks keeps the text format and style of the parent's first text after an edit in the parent's last block

Verify: in an editor with a root element, build root > A > [B > C, D], where C holds four or more paragraphs, the first one bold and the others plain, and A and B are elements that are not the root. Type in C's last paragraph twice, then in D: `A.getTextFormat()` is 1 (bold), the format of C's first text, which a full reconcile also gives. Before, it was 0, the format of the edited paragraph.
