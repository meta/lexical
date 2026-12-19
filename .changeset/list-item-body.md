---
'lexical': patch
'@lexical/list': patch
'@lexical/markdown': patch
'@lexical/mdast': patch
'@lexical/y': patch
---

[feature] A list item can hold blocks (a table, a code block, a quote, a heading, more paragraphs) in a body after its text, `ListItemBodyNode`, which `ListExtension` registers

The body is a shadow root that declares `children: 'block'`, so blocks still sit only under a root or a shadow root. Where the editor registers it: `NodeStructureExtension` (and so every `@lexical/y` editor) puts a block it finds in a list item into the item's body instead of splitting the list around it; inserting a table or another block at a caret in a list item's text puts it in the body (at the start of the text, or in an empty item, the list is split around it as before); the HTML importer wraps an `<li>`'s blocks after its text in a body (`<li><p>text</p></li>` is still plain item text), and the export writes them back into the `<li>` without a wrapper (`<li>text<table>…</table></li>`); `@lexical/mdast` reads and writes an item's blocks under the item, and `@lexical/markdown` does for code blocks (other blocks of a top-level item are written after the item, where its line-based import reads them back as blocks; those of a nested item, or of an item that its own sublist follows, are written under the item, which other Markdown readers read right and this import reads back as text). Enter at the end of an item's text adds an item after it (its body stays with it), Enter in the empty last paragraph of a body leaves it for a new item, and Backspace at the start of the body joins its first paragraph to the item's text. An editor that registers `ListNode` and `ListItemNode` itself, without `ListExtension`, behaves as before.

The core rule is generic: any holder of inline content whose class lists a class that declares `children: 'block'` and is always a shadow root keeps blocks in a node of that class.

A document that holds a body needs `ListItemBodyNode` in every editor that reads it: an editor that registers `ListNode` and `ListItemNode` itself fails to parse its JSON (`listitem-body` not found). Upgrade those readers first: register the node in every editor that reads these documents (headless and server editors, and every collaborator on `@lexical/yjs`, where a peer without the node fails on the first body it receives) before any `ListExtension` editor writes one. An app that cannot do that yet keeps the old shape by building its lists without the body, instead of depending on `ListExtension` (which `CheckListExtension` depends on): register `ListNode` and `ListItemNode`, call `registerList(editor, {restoreNumbering})` (and `registerListStrictIndentTransform(editor)` for strict indent, `registerCheckList(editor)` for check lists), and for HTML import add `configExtension(DOMImportExtension, {rules: ListImportRules})`.

A custom Markdown list transformer writes an item's body through the fourth argument of `export` (the block exporter that the built-in list transformers use): the inline export of an item now skips its body, so a transformer that only calls `traverseChildren` leaves the body out.

In `@lexical/y` a list item is still stored as a line, and its body as a container of blocks inside that line: Tab, Enter and a change of the list's type are marker writes, and concurrent typing in the body is kept. No layout changes. A client without `ListItemBodyNode` opens a document that holds one read only, so ship it with a `schemaVersion` bump.

Verify: a table, code block or quote inside a list item stays in the item (in an editor with `NodeStructureExtension`, after a `@lexical/y` seed or edit, after HTML or Markdown import, and after inserting a table with the caret in an item), and the list is no longer split around it. Inserting a horizontal rule or a table in the middle or at the end of a list item's text no longer splits the list in an editor built with `ListExtension`. `$getTopListNode` stops at a shadow root, so a list inside a table cell or a list item's body is a list of its own. Without the body class, `DOMImportExtension` keeps a table in an `<li>` whole instead of flattening it into its rows.
