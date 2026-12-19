---
'lexical': patch
'@lexical/clipboard': patch
---

[fix] Copy the full selection across slots in read-only editors and keep selections at the edges of wrapped slots valid

When a read-only selection crosses a slot boundary, the browser copies the rendered content. These copies omit `application/x-lexical-editor` and bypass `GetClipboardDataExtension` and `exportDOM` overrides.

Verify: Drag from the body across the footnotes heading into a note in a read-only editor. Copy and paste in both directions. The pasted text should include both regions. Copying within either region should still include Lexical data. Select from within a note to either edge of its slot container. The editor selection should stay within the note.
