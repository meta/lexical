---
'@lexical/react': patch
---

[fix] Keep the empty line after a list or link when deleting with `CharacterLimitPlugin`

With `CharacterLimitPlugin` mounted, Backspace or Delete in a list item, a link or text over the limit also removed the block after it when that block was empty, whether or not the text was over the limit. Deleting the last character of a link that was alone in its paragraph removed the paragraph too.

Verify: with `CharacterLimitPlugin` mounted, type a list with an empty line after it, then press Backspace in the list. The empty line should stay.
