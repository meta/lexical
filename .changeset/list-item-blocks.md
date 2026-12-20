---
'lexical': patch
'@lexical/list': patch
'@lexical/selection': patch
'@lexical/utils': patch
'@lexical/extension': patch
---

[feature] List items can hold blocks: `ListItemBlocksExtension` makes every list item of an editor a `BlockListItemNode`, `li > paragraph block*`, its text in a head paragraph

Opt in per editor: an editor that registers `ListItemBlocksExtension` holds only items of that shape, and editors without it are unchanged. `BlockListItemNode` keeps the type `'listitem'`, so `$createListItemNode()`, `$isListItemNode()`, the `<li>` import, the Markdown shortcuts and JSON work as before. JSON of an item saved without the extension (its text as its children) loads with that text in a head paragraph. `$getListItemHead`, `$isListItemHead` and `$isBlockListItemNode` read the new shape. The list commands treat the head as the item's line: Enter, Backspace at its start, Tab, the list type and check list commands, `$insertList`, `$removeList` and `$setBlocksType` behave as they do for an item that holds its text directly. Inserting a block from the head puts it after the head, and no edit moves text across the boundary between the head and the block after it, so a collaborator's concurrent typing on either side stays where it was typed. The item owns what its line carries (alignment, direction, text format and style, NodeState). A check item's checkbox is a control of its own (`<span role="checkbox">`, theme class `listitemCheckbox`), so assistive technology reads the item's blocks as content rather than as a checkbox's label; exported HTML keeps the check state on the `<li>`.

Core gains what the extension is built on, each usable on its own:

- A node replacement whose class keeps the type of the class it replaces (`{replace, with, withKlass}` where `withKlass` declares the same type): it takes the place of that class under the type, and its nodes serialize with it. Such a replacement used to throw when a node was created.
- A `head` declaration in `$config()` (`head: {klass, unlessOnly?}`, with `children: 'block'`): the node always leads with a node of `klass`, which core adds. Inserting blocks, the seam rule above, `insertParagraph` (which calls the holder's `insertNewAfter`), Backspace or Delete next to the holder's list, `$setBlocksType`, `$wrapNodes` and indenting treat the head as its holder, and `BlockIdExtension` identifies the holder instead of its head.

Plan: items that hold blocks become the default in a later release, a `[breaking]` change with an opt-out; a release after that removes items that hold their text directly, and their JSON keeps loading.

Verify: an editor without `ListItemBlocksExtension` behaves as before. With it, the list commands, paste and HTML export behave as for inline items, and a table or code block in an item stays in it.
