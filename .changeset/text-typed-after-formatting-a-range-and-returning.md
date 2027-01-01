---
'lexical': patch
---

[fix] Text typed after formatting a range and returning the caret to where it was now takes the new format

Verify: code or tests that format a range and then, within 200 ms, put the caret back where it was before the range and type now get the range's format for the new text. A format set at a collapsed caret still applies to the next character typed.
