---
'@lexical/clipboard': patch
---

[fix] Keep the selected text when a paste over it fails and no other format can be pasted

When inserting pasted Lexical nodes or HTML threw, the error was only logged and the next format was tried. The selected text was often deleted by then, so without a plain-text version it was gone and nothing was pasted. A drop that failed this way also lost the dragged text, from another editor too. `$insertDataTransferForRichText` now throws the error when no format is left, which discards the update: the text and the selection stay. With a plain-text version, that is pasted as before.

What an app notices:

- The editor's `onError` now gets this error, which was only logged with `console.error` before. An `onError` that throws makes the paste throw.
- Every other change in the same update is discarded with the paste, including earlier updates that aren't committed yet. What a paste had inserted before it failed is discarded too.
- Data that can't be read is still only logged. A drop of such data with no other format still loses the dragged text.

Verify: if your `onError` reports errors, or shows a crash screen, it can now get one from a failed paste or drop. If you call `$insertDataTransferForRichText` yourself, or `$insertDataTransfer` of `ClipboardImportExtension`'s output, it can now throw for HTML and Lexical nodes, as the first already did for plain text. If you call it in a command handler, do so inside `editor.update()`, as `RichTextExtension` does for a paste: an error thrown from a command handler leaves the command to the handlers of lower priority, which can run the same paste again, and then to a parent editor. If you call `$handleRichTextDrop` or `$handlePlainTextDrop` in a `try`, an insert that fails no longer throws there: they return `true` and the update fails.
