---
'lexical': patch
---

[fix] Text typed in one editor no longer makes another editor skip a change to its DOM text, and one editor's mutation flush no longer makes another editor ignore its DOM selection

Verify: pages with several editors, or an editor nested in another (an image caption): an autocorrection or other DOM text change in one editor within 100 ms of typing in another is now read into the editor state. The difference shows in WebKit (Safari), which sends `textInput` before `beforeinput`; Chrome and Firefox send none once the editor cancels `beforeinput`.
