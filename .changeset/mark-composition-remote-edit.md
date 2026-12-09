---
'@lexical/mark': patch
---

[fix] Text composed with an IME next to a mark keeps the inserted-text rule of `MarkStateExtension` (and of every mark flavor) when a collaborator's edit arrives during the composition

Before, a collaborator's update that changed the paragraph of a composition in progress made the flavor skip its rule for that composition: the composed text stayed in the TextNode it was composed in, so text composed at the end of a comment joined the comment. The composition is now compared with the document as the collaborator's update left it, without the composed text, so the result is the same as without the collaborator: text composed at the edge of a marked run does not join it, and text composed inside one does.

Every flavor, `MarkStateExtension` included, now also skips its inserted-text rule in the updates that the `@lexical/y` binding makes on its own after it applied remote content (`lexical-y-normalize`, `lexical-y-registration` and `lexical-y-refresh`), since what they change is not text the local user typed.

Verify: with a collaboration binding, compose text (an IME, or an Android keyboard) at the end of a commented run while another client edits the same paragraph. The composed text should not carry the comment's id. Composing inside the run, or over a selection of it, should still give the text the id.
