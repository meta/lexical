---
'@lexical/y': patch
---

[fix] Preserve the composing TextNode and DOM text node when a remote deletion also re-tokenizes, wraps, or formats the line during IME composition

Verify: In a collaborative code block or paragraph where one peer starts IME composition while another peer deletes text elsewhere on the line and re-tokenizes it (for example plain TextNode to CodeHighlightNode or HashtagNode), wraps it in a link, or applies bold/italic/comment/style formatting, confirm the remote deletion applies immediately without replacing or splitting the composing DOM text node and both commit and cancel converge cleanly afterward. Also note that characters composed at the end of a run formatted by a remote delete+format update now stay unformatted (matching the no-deletion hold-back path and what the composer saw).
