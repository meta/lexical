---
'lexical': patch
'@lexical/clipboard': patch
---

[fix] Copy the full selection across slots in read-only editors and keep selections at the edges of wrapped slots valid

When a read-only selection crosses a slot boundary, the browser copies the rendered content. These copies omit `application/x-lexical-editor` and bypass `GetClipboardDataExtension` and `exportDOM` overrides.

Verify: Drag from the body across the footnotes heading into a note in a read-only editor. Copy and paste in both directions. The pasted text should include both regions. Copying within either region up to its edge should still include Lexical data. In an editable paragraph, place the caret at either end of a slot container. For a slotted paragraph the caret should stay in the slot. For a block decorator it should stay in the host text. A caret on a root slot holding a block decorator should not throw.
