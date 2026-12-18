---
'@lexical/clipboard': patch
---

[fix] Let the browser copy the full selection when it crosses a slot boundary in a read-only editor

Verify: Select text from the body into a footnote slot in either direction and copy it. The browser should copy both parts. Copying within either region should still include Lexical data.
