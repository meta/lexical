---
'@lexical/mark': patch
---

[feature] Add the experimental `SuggestionMarkupExtension`: suggestions render as `<del>` and `<ins>` with ARIA descriptions, plus commands and a listener to move between them and announce them

`SuggestionMarkupExtension` is opt-in. In the editor it renders the text of a TextNode that is a pending deletion in a `<del>` and that of a pending insertion in an `<ins>`, inside the elements the TextNode already renders and right around the text (`<strong><del>text</del></strong>`), so formatting keeps its own elements, their default styles and the theme classes. A pending deletion of someone else's pending insertion renders as `<del>`. Each leaf of a suggestion gets a `data-lexical-suggestion="deletion|insertion"` hook for CSS on its own element, and the `<del>` or `<ins>` gets the `aria-description` from the `describe(kind, ids)` config and the `aria-details` from the `details(ids)` config. Pending deletions get `spellcheck="false"`. Ids hidden by a flavor's `isMarkIDShown` are not rendered, and HTML export is unchanged.

`SELECT_NEXT_SUGGESTION_COMMAND` and `SELECT_PREVIOUS_SUGGESTION_COMMAND` (or `$selectAdjacentSuggestion`) select the next or previous suggestion in document order, a replacement's deleted and inserted text together. `$getSuggestionAtSelection()` returns the ids, kinds and text of the suggestion at the caret. `registerSuggestionAtSelectionListener` tells the app when the caret enters a different suggestion, so it can announce it through a live region.
