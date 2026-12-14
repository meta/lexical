---
'@lexical/y': patch
---

[fix] Preserve NodeState changes made as a held composition ends when a collaborator joined the held code line into a line containing an inline decorator or converted the held block into a text class with a different flat/nested NodeState layout

Verify: a NodeState value set as an IME composition ends stays on every peer when a collaborator joins the composed code line into a paragraph containing an inline decorator, or converts the code block into a text class with a different flat/nested NodeState layout.
