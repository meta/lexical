---
'lexical': patch
'@lexical/list': patch
'@lexical/selection': patch
'@lexical/utils': patch
'@lexical/extension': patch
---

[feature] List items can hold blocks: `ListItemBlocksExtension` makes every list item of an editor a `BlockListItemNode`, `li > paragraph block*`, its text in a head paragraph

Opt in per editor: an editor that registers `ListItemBlocksExtension` holds only items of that shape; editors without it behave as before, apart from reading JSON of such items (below). `BlockListItemNode` keeps the type `'listitem'`, so `$createListItemNode()`, `$isListItemNode()`, the `<li>` import, the Markdown shortcuts and JSON work as before. JSON of an item saved without the extension (its text as its children) loads with that text in a head paragraph. `$getListItemHead`, `$isListItemHead` and `$isBlockListItemNode` read the new shape. The list commands treat the head as the item's line: Enter, Backspace at its start, Tab, the list type and check list commands, `$insertList`, `$removeList` and `$setBlocksType` behave as they do for an item that holds its text directly. Inserting a block from the head puts it after the head. Backspace at the start of the paragraph after the head, and Delete at the end of the head, join the two; before another kind of block, such as a table, the caret moves and no text does. The item owns what its line carries (alignment, direction, text format and style, NodeState). A check item's checkbox is a control of its own (`<span role="checkbox">`, theme class `listitemCheckbox`, named by the item's text), so assistive technology reads the item's blocks as content rather than as a checkbox's label; exported HTML of an item with blocks keeps the control (`aria-label` names it), and that of an item that holds only its text keeps the check state on the `<li>`, as without blocks.

Every editor that reads a document must register the extension before any editor writes items with blocks to it. Without it, at this version, JSON of such an item keeps each paragraph as a line of the item's text (a paragraph appended to a list item that already holds text now starts a new line, where it used to join the text) and other blocks stay in the item as they are, with a warning in development.

Core gains what the extension is built on, each usable on its own:

- A node replacement whose class keeps the type of the class it replaces (`{replace, with, withKlass}` where `withKlass` declares the same type): it takes the place of that class under the type, and its nodes serialize with it. Such a replacement used to throw when a node was created.
- A `head` declaration in `$config()` (`head: {klass, unlessOnly?}`, with `children: 'block'`): the node always leads with a node of `klass`, which core adds. Inserting blocks, the seam rule above, `insertParagraph` (which calls the holder's `insertNewAfter`), Backspace or Delete next to the holder's list, `$setBlocksType`, `$wrapNodes` and indenting treat the head as its holder, and `BlockIdExtension` identifies the holder instead of its head.

Plan: items that hold blocks become the default in a later release, a `[breaking]` change with an opt-out; a release after that removes items that hold their text directly, and their JSON keeps loading.

Verify: an editor without `ListItemBlocksExtension` behaves as before, except in two paths, where a paragraph after a list item's text now becomes a new line of it (a line break), where the text used to be joined to the line before:

- `ListItemNode.append(paragraph)` on an item that already holds text (an item that is empty, or ends in a nested list or another block, is unchanged);
- loading JSON of an item that holds blocks (`li > [p, p]` reads as `"Install\nthen run it"`, no longer `"Installthen run it"`), which also warns once per editor in development; a block other than a paragraph stays in the item as before.

HTML import (the `DOMImportExtension` rules and the legacy `importDOM`) already put an `<li>`'s paragraphs on lines of their own and is unchanged by this.

With the extension, the list commands, paste and HTML export behave as for inline items, and a table or code block in an item stays in it. A check item with blocks exports its checkbox as a control (`<span role="checkbox" aria-label>`), and both forms import back with their state, with or without the extension.

With the extension, also check that formatting, list kind and check state are kept when editing items that hold only text: format a range across two items, press Enter then Delete between checked items, and paste a list into an empty bullet. Copying all the text of one checked item should keep the check, while copying a fragment should paste only the selected text.
