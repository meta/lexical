---
'@lexical/y': patch
---

[fix] Don't read a document again and again when a collaborator's join of two blocks arrives during a local update

With `BlockIdExtension`, joining a block (a paragraph, a list item) into the one before it gives the block that stays the first one's block id. Where that change was applied while a local update of the second block had not committed yet, the binding used the new id before it showed the join. Two blocks had one id for a moment, and the binding read them again up to four times, with the console warning "follow-ups keep changing content the binding does not write". The content was right in the end.

Verify: with block ids on, apply a collaborator's join of two paragraphs in the same task as an `editor.update` that types in the second: the console shows no such warning.
