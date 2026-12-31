# Included Extensions

Every extension that the `lexical` packages export. Each has its description
and configuration in the [API reference](/docs/api/modules).

Some come with others, so you don't have to add them:

- Every editor has `InitialStateExtension`.
- `RichTextExtension` and `PlainTextExtension` include `DragonExtension`,
  `NormalizeInlineElementsExtension` and
  `NormalizeTripleClickSelectionExtension`. `RichTextExtension` also includes
  `HeadingAnnounceExtension`.
- `SelectBlockExtension` includes `PreventSelectAllExtension`.
- An extension that provides nodes includes `CoreImportExtension` when it
  imports them from HTML.

Guides about some of them: [Block IDs](./block-ids.md),
[Comments and Annotations](../collaboration/comments.md),
[Keyboard Accessibility](../concepts/keyboard-accessibility.md),
[Markdown with @lexical/mdast](../serialization/markdown-mdast.md) and
[Node structure](../serialization/serialization.md#node-structure).

<!-- list: extensions -->
