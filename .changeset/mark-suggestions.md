---
'@lexical/mark': patch
---

[feature] Add an experimental Suggesting mode (suggestions, or track changes) built on mark flavors: `SuggestionExtension`, `$acceptSuggestion`, `$rejectSuggestion` and the accepted-view readers

`SuggestionExtension` records local edits as pending insertions and pending deletions while its `suggesting` signal is on, as ids in two new mark flavors (`SuggestedInsertionExtension`, `SuggestedDeletionExtension`) on ordinary leaves; a replacement is a deletion and an insertion with the same id. `$acceptSuggestion(id)` and `$rejectSuggestion(id)` decide one, and `$acceptSuggestions(ids)` and `$rejectSuggestions(ids)` several together (use them for "Accept all": the result matches the preview of those ids). Deleting someone else's pending insertion marks it as a pending deletion on top of the insertion; accepting that deletion leaves the insertion pending, to be decided on its own, so that a collaborator's insertion made concurrently inside a deleted range is not removed by someone else's decision. Text deleted without a command (a DOM mutation, as some input methods delete) is put back as a pending deletion, for a change within one block that leaves a collapsed caret after it. Edits it cannot record yet (splitting or joining blocks, inserting or deleting a line break, tabs, formatting, a paste of several lines or of nothing that is text, drag and drop) are refused and reported with `SUGGESTION_REFUSED_COMMAND`.

Readers that cannot show suggestions get the document without them from `$getAcceptedTextContent`, `$exportAcceptedJSON` and `getAcceptedJSON` (a pure function of a serialized editor state, for a server), or as if some or all suggestions were accepted from `$getSuggestionPreviewTextContent`, `$exportSuggestionPreviewJSON` and `getSuggestionPreviewJSON`.

A copy, cut or drag of a selection that holds suggestions puts its preview on the clipboard (as if they were accepted, without suggestion ids), through `GetClipboardDataExtension`; `@lexical/mark` now depends on `@lexical/clipboard`.

`defineMarkExtension` takes a `$getInsertedTextIDs` option, a flavor's own rule for the ids of inserted text in place of the default one. Flavors without it, including `MarkStateExtension`, behave as before.
