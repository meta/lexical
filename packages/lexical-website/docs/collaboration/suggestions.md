---
sidebar_position: 5
---

# Suggestions (track changes)

:::caution Experimental

Every API on this page is experimental and may change in a minor release.

:::

Suggesting mode records local edits as suggestions that someone accepts or
rejects later, as in Google Docs or Word's track changes. It is part of
`@lexical/mark` and is built on [mark flavors](./comments.md#mark-flavors):
an app that only uses comments does not ship it.

## How a suggestion is stored

A suggestion is an id on ordinary leaves, in two mark flavors:

| Flavor | NodeState key | Meaning |
| --- | --- | --- |
| `SuggestedInsertionExtension` | `suggestedInsertionIds` | the text is proposed |
| `SuggestedDeletionExtension` | `suggestedDeletionIds` | the text is proposed for removal |

Replacing "Q3" with "Q4" keeps both texts, next to each other, under one id:

```json
[
  {"type": "text", "text": "Ship in "},
  {"type": "text", "text": "Q3", "$": {"suggestedDeletionIds": ["s1"]}},
  {"type": "text", "text": "Q4", "$": {"suggestedInsertionIds": ["s1"]}},
  {"type": "text", "text": " 2027."}
]
```

There is no new node type. The author, time, status and discussion of a
suggestion are not in the document: keep them in your own store under its id,
the way you keep a comment thread.

With the [Yjs 14 binding](./y.md), each key is stored as a paired run around
the characters, so two people suggesting on the same text both keep their
marks. `@lexical/yjs` (collaboration v1 and v2) syncs the same NodeState, and
a suggestion made, extended by a collaborator and decided on one client
reaches the others, but it stores each TextNode's ids as one value: when two
people suggest on the same text at the same time, one person's ids win there
and the other's suggestion is dropped from that text (the text stays). Use
the Yjs 14 binding when several people suggest at once.

## Usage

```ts
import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $acceptSuggestion,
  $rejectSuggestion,
  SuggestionExtension,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {configExtension, defineExtension} from 'lexical';

const editor = buildEditorFromExtensions(
  defineExtension({
    dependencies: [
      // Suggesting mode prepares each edit and leaves the editing itself to
      // the editor: it needs RichTextExtension or PlainTextExtension
      RichTextExtension,
      configExtension(SuggestionExtension, {
        author: currentUser.id,
        createSuggestionID: () => crypto.randomUUID(),
        isOwnSuggestion: (id, author) => store.authorOf(id) === author,
        suggesting: true,
      }),
    ],
    name: 'my-editor',
  }),
);
editor.setRootElement(document.getElementById('editor'));

// Accept or reject one suggestion
editor.update(() => {
  $acceptSuggestion('s1');
});
```

`suggesting`, `author`, `createSuggestionID` and `isOwnSuggestion` are also
output signals: switch modes by assigning `suggesting.value`. Provide
`isOwnSuggestion` from your store, otherwise the editor only recognizes the
suggestions it minted since it was created.

## What Suggesting mode does

| Edit | Result |
| --- | --- |
| Typing | Goes into your own pending insertion. Text typed inside someone else's suggestion gets your own id; it never joins theirs. |
| Backspace, Delete (character, word, line), deleting a selection | Marks the text as your pending deletion and moves the caret past it. Text already pending deletion is stepped over. |
| Deleting your own pending insertion | Removes the text you delete for real, and nothing else. No other text is ever removed for real while suggesting. |
| Deleting someone else's pending insertion | Marks your pending deletion on top of it (see [Deciding](#deciding)). |
| Selecting text and typing, or deleting and then typing | One replacement: the old text pending deletion, then the new text pending insertion, under one id, also right next to an earlier insertion of your own. |
| Paste | Inserted as plain text, as your pending insertion. Suggestion ids carried by the pasted content are dropped. A paste of several lines, of text with a tab, or of nothing that is text (an image, a file) is refused. |
| Cut and copy | The clipboard gets the preview of the selection: pending deletions left out, pending insertions kept, in `text/plain`, `text/html` and the Lexical format, without suggestion ids. |
| Editing part of a code highlighting token, a hashtag or another TextNode that cannot be split | Refused (see [Text that cannot be split](#text-that-cannot-be-split)). |
| Paragraph breaks, inserting or deleting a line break, tabs (typed, input as text by an input method or dictation, or composed), formatting, indent, drag and drop | Refused in this version. A tab in composed text is taken out of it when the composition ends. |

The clipboard gets the preview in Editing mode as well. Moving text that
holds suggestions there, by cut and paste or by dragging it within the
editor, settles them as if they were accepted: the moved text has no
suggestion ids and leaves out the text pending deletion, without anyone
deciding them. Accept or reject the suggestions in a passage before moving
it.

A refused edit changes nothing and dispatches `SUGGESTION_REFUSED_COMMAND`
with `{command, reason}`, so the app can explain why. The refusals run
ahead of the critical-priority handlers of other extensions, whatever order
the extensions are listed in, so `TabIndentationExtension` cannot indent
while suggesting. Commands from other packages (lists, tables, block type)
are not intercepted: disable them while suggesting. Neither are Markdown shortcuts (`registerMarkdownShortcuts`),
which run from an update listener rather than a command: typing `# ` or `- `
at the start of a paragraph turns it into a heading or a list for real.
Unregister them while suggesting.

One refusal is not complete. A composition (IME) cannot be cancelled, so
when it starts over a selection that cannot be marked (one that holds a line
break, or spans blocks), the refusal is dispatched and the text is composed
after the selection instead of over it. A tab in composed text is taken out
when the composition ends, and the refusal is dispatched as
`COMPOSITION_END_COMMAND`. Firefox delivers text that an automation inserts
(Playwright's `insertText`), and that some input methods commit, as a
composition.

### Text that cannot be split

A suggestion is an id on whole leaves, so a pending insertion or deletion of
part of a TextNode needs the node split where the suggestion starts and
ends. Some TextNodes cannot be split into nodes of their own class: a code
highlighting token (`CodeHighlightNode` of `@lexical/code`), a hashtag or
another text entity, a token or segmented node. The pieces would be plain
text, which their transforms merge back, so a suggestion on part of one would
cover all of it, and deciding it would remove text that was not part of it.
Suggesting mode refuses those edits, with the reason `unsplittable-text`:

- typing, pasting, Backspace or Delete inside one, and typing over a
  selection that holds one;
- typing right next to one that is not a token or segmented node, where the
  editor or a transform would add the text to it: at the end of a hashtag,
  right before one, anywhere between the tokens of highlighted code.

Deleting one whole is recorded: a code token or a hashtag that the range
covers entirely is a pending deletion of exactly it. Backspace or Delete next
to a token marks the whole token, which is what the editor deletes in
Editing mode, and the text typed next goes after it. A hashtag or a code
token that is all your own pending insertion (one you typed while
suggesting) takes your typing and deleting like the rest of your own text.
In practice, the existing text of highlighted code cannot be edited while
suggesting.

Text that no command inserted is held to the same rule: text that an input
method, autocorrect or a composition writes into such a node, beside text
that was there, is taken back out, and so is text that a transform merges
with existing text into one (typing `#` right before a word makes a hashtag
of both). The refusal is dispatched as `CONTROLLED_TEXT_INSERTION_COMMAND`. A
composition inside one cannot be refused when it starts: its text is taken
out when it ends. Text deleted from one without a command is put back as a
pending deletion of exactly that text, in a leaf of its own (code
highlighting keeps it as a token of its own); where the node's transform
merges it back, as a hashtag's does, the text is put back without a
suggestion. In every case none of the node's text gets an id that it was not
given.

Text that no command inserted or deleted (IME composition, autocorrect,
spellcheck, and Android keyboards that edit the DOM directly) is recorded
too, by comparing each local update with the state before it, around the
caret. That has limits. These deletions are not recorded and are applied as
they are:

- one that joins two blocks or removes a block;
- one that removes a whole inline element (a link with all its text), or a
  line break;
- one in an update that does not leave a collapsed caret after the change
  (a range selection, or none: the usual case for an update your own code
  makes on an editor that is not focused).

A forward delete made this way is recorded, with the caret left before the
struck text rather than after it, so repeating it does not move on (the
Delete key itself does). Code that should delete for real can turn
`suggesting` off around its update, when that update is `{discrete: true}`
and not made inside another update (a command handler, a listener). The
check runs again at the end of every later update before it commits, and
reads `suggesting` then: after a non-discrete or nested update, the text
comes back as a pending deletion.

## Deciding

`$acceptSuggestion(id)` removes the text of the id's pending deletions and
keeps its pending insertions as ordinary text. `$rejectSuggestion(id)` does
the opposite. Adjacent TextNodes left with the same state merge back.

A pending deletion only deletes text that is in the document for good. Where
it covers text that is still someone's pending insertion, accepting the
deletion does not remove that text: it loses the deletion's id and stays a
pending insertion, to be decided on its own (reject it to remove the text).
Deleting someone's pending insertion is a vote against it, not a decision.
The order therefore matters: once the insertion is accepted its text is
ordinary, and accepting the deletion then deletes it.

To decide several suggestions, pass them together to
`$acceptSuggestions(ids)` or `$rejectSuggestions(ids)`.
`$acceptSuggestions` accepts the insertions before the deletions, so its
result does not depend on the order of `ids` and is what the previews show:
"Accept all" with every id leaves the text and marks that
`$getSuggestionPreviewTextContent()` and `getSuggestionPreviewJSON(json)`
return. Accepting one by one in document order does not, when a deletion
comes before an insertion it covers. Only the structure can differ from the
JSON preview: the editor normalizes what a decision leaves (a link whose
text was all deleted is removed, text nodes merge), and the JSON functions
keep such a link, empty.

```ts
editor.update(() => {
  $acceptSuggestions(store.pendingSuggestionIds());
});
```

The library does not order decisions between collaborators. If one person
accepts a suggestion while another rejects it, both texts are deleted once
the edits merge. Decide on your server, one decision per suggestion, and
apply it there or reject the second decision.

## Readers that cannot show suggestions

Anything that reads the document without rendering suggestions (exports,
search indexing, previews, server-side text) should read the accepted view,
otherwise it shows both texts ("Q3Q4"):

| Function | Returns |
| --- | --- |
| `$getAcceptedTextContent(selection?)` | text with pending insertions left out and pending deletions kept |
| `$exportAcceptedJSON()` | the same, as serialized editor state |
| `getAcceptedJSON(json)` | the same from serialized editor state, without an editor |
| `$getSuggestionPreviewTextContent(ids?, selection?)` | text as if every suggestion, or the given ids, were accepted |
| `$exportSuggestionPreviewJSON(ids?)`, `getSuggestionPreviewJSON(json, ids?)` | the preview, as serialized editor state |

`getAcceptedJSON` and `getSuggestionPreviewJSON` are pure functions over
JSON, so a server can run them without Lexical's runtime.

## Rendering and accessibility

`SuggestionMarkupExtension` renders the text of pending deletions in a
`<del>` and of pending insertions in an `<ins>`, which more screen readers
announce than roles on spans. The element goes inside the elements the text
already renders, right around the text, so formatting keeps its own
elements and their default styles: bold text pending deletion is
`<strong><del>text</del></strong>`. Inside an editor, inline markup alone is
not reliable (VoiceOver on macOS announces neither element), so it also
adds:

- `aria-description` from your `describe(kind, ids)`, for example
  "suggested deletion by Ana", and `aria-details` from `details(ids)`, the
  id of the element that holds the suggestion's card, both on the `<del>`
  or `<ins>`;
- `data-lexical-suggestion="deletion"` or `"insertion"` on the leaf's own
  element for CSS, and `spellcheck="false"` on deletions;
- `SELECT_NEXT_SUGGESTION_COMMAND` and `SELECT_PREVIOUS_SUGGESTION_COMMAND`
  to move between suggestions, `$getSuggestionAtSelection()`, and
  `registerSuggestionAtSelectionListener`, which tells you when the caret
  enters another suggestion so you can announce it with
  `@lexical/a11y`'s `AriaLiveRegionExtension`.

Install it like any extension, in the `dependencies` of the extension the
editor is built from:

```ts
import {
  registerSuggestionAtSelectionListener,
  SuggestionExtension,
  SuggestionMarkupExtension,
} from '@lexical/mark';

const editor = buildEditorFromExtensions(
  defineExtension({
    dependencies: [
      RichTextExtension,
      configExtension(SuggestionExtension, {/* as above */}),
      configExtension(SuggestionMarkupExtension, {
        describe: (kind, ids) =>
          `suggested ${kind} by ${ids
            .map((id) => store.authorName(id))
            .join(', ')}`,
        details: (ids) => `suggestion-card-${ids[0]}`,
      }),
    ],
    name: 'my-editor',
  }),
);

registerSuggestionAtSelectionListener(editor, (current) => {
  if (current !== null) {
    announce(`${current.suggestions.length} suggestion(s) here`);
  }
});
```

Don't rely on color alone. Keep the line-through and underline, also in
Windows High Contrast, and give screen readers a cue at the text itself with
visually hidden generated content, which is outside the DOM text, so the
editor and copy never see it:

```css
[data-lexical-suggestion='deletion']::before,
[data-lexical-suggestion='deletion']::after,
[data-lexical-suggestion='insertion']::before,
[data-lexical-suggestion='insertion']::after {
  clip-path: inset(100%);
  clip: rect(1px, 1px, 1px, 1px);
  height: 1px;
  overflow: hidden;
  position: absolute;
  white-space: nowrap;
  width: 1px;
}
[data-lexical-suggestion='deletion']::before {
  content: ' [suggested deletion start] ';
}
[data-lexical-suggestion='deletion']::after {
  content: ' [suggested deletion end] ';
}
[data-lexical-suggestion='insertion']::before {
  content: ' [suggested insertion start] ';
}
[data-lexical-suggestion='insertion']::after {
  content: ' [suggested insertion end] ';
}
@media (forced-colors: active) {
  [data-lexical-suggestion='deletion'] {
    text-decoration: line-through;
  }
  [data-lexical-suggestion='insertion'] {
    text-decoration: underline;
  }
}
```

Give people a review panel that lists the suggestions with Accept and Reject
buttons and keyboard shortcuts: it is the path that works with every
assistive technology.

## Limits

- Text inside one paragraph. Suggested paragraph breaks and line breaks,
  new or deleted blocks, formatting suggestions, tables and moves (drag and
  drop) are not supported yet.
- Part of a TextNode that cannot be split into its own class: a code
  highlighting token, a hashtag or another text entity, a token or segmented
  node. Editing part of one, or typing next to one where the text would join
  it, is refused, so highlighted code is effectively read-only while
  suggesting (see [Text that cannot be split](#text-that-cannot-be-split)).
  In Editing mode, typing into such a node that carries a suggestion keeps
  only the ids every character of it shares, so the suggestion on it is
  settled: no text is lost, but the node is no longer pending.
- With the [Yjs 14 binding](./y.md), a pending deletion is a pair of marks
  around its characters, so text that a collaborator inserts inside the
  range at the same time, before they have seen the deletion, ends up under
  it as well. If that text is their own suggestion it is safe: accepting the
  deletion leaves it pending (see [Deciding](#deciding)). If they typed it
  in Editing mode it is ordinary text under your pending deletion, shown
  struck through, and accepting the deletion deletes it. Review a deletion
  as it is shown when you accept it, not as it was when it was made.
- Text deleted without a command is recorded only in the cases listed under
  [What Suggesting mode does](#what-suggesting-mode-does).
- An input method that replaces existing text while it composes (it takes
  the word before the caret into the composition) deletes that text without
  a command. If a collaborator deletes the same characters before the
  composition ends, they come back when it ends, as your pending deletion:
  the editor cannot tell that case from one where the collaborator left them
  alone. Reject the suggestion's deletion, or accept it, to settle it; no
  text is lost either way.
- With `@lexical/history`, each suggested Backspace or Delete is an undo
  step of its own, where Editing mode undoes a run of them at once. History
  merges deletions of one character in one TextNode; a suggested deletion
  splits the TextNode and marks the text, and the only other way to merge
  an update, `HISTORY_MERGE_TAG`, would also hide it from listeners that
  skip that tag (`OnChangePlugin` does by default).
- Pending suggestions are in the document, so everyone who can read it
  receives them, even when the UI hides them.
- Rejected text stays in undo history and in saved versions, like any text
  someone typed and deleted.
