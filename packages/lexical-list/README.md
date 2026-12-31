# `@lexical/list`

[![See API Documentation](https://lexical.dev/img/see-api-documentation.svg)](https://lexical.dev/docs/api/modules/lexical_list)

This package exposes the primitives for implementing lists in Lexical. If you're trying to implement conventional lists with React, take a look at the ListPlugin exposed
by [@lexical/react](https://lexical.dev/docs/packages/lexical-react), which wraps these primitives into a neat component that you can drop into any LexicalComposer.

The API of @lexical/list primarily consists of Lexical Nodes that encapsulate list behaviors and a set of functions that can be called to trigger typical list manipulation functionality:

## Functions

### $insertList

As the name suggests, this inserts a list of the provided type according to an algorithm that tries to determine the best way to do that based on
the current Selection. For instance, if some text is selected, $insertList may try to move it into the first item in the list. See the API documentation for more detail.

### $removeList

Attempts to remove lists inside the current selection based on a set of opinionated heuristics that implement conventional editor behaviors. For instance, it converts empty ListItemNodes into empty ParagraphNodes.

## Nodes

### ListNode

### ListItemNode

### List items that hold blocks: `ListItemBlocksExtension`

:::warning Experimental
:::

By default a `ListItemNode` holds its text directly (`li > text`), and a nested
list in an item of its own. Register `ListItemBlocksExtension` to make every
list item of an editor a `BlockListItemNode`, which holds blocks: its text in a
paragraph, its **head**, then any other blocks the item holds (more
paragraphs, a table, a code block, a quote), as in ProseMirror and CommonMark:

```ts
const editor = buildEditorFromExtensions({
  dependencies: [RichTextExtension, ListItemBlocksExtension],
  name: 'my-editor',
});
// li > paragraph block*
```

It opts in per editor, for all its list items. `BlockListItemNode` keeps the
type `'listitem'` (a node replacement that keeps the type), so
`$createListItemNode()`, `$isListItemNode()`, the `<li>` import, the Markdown
shortcuts and JSON all work as before, and JSON of an item saved without
the extension (its text as its children) loads with that text in a head
paragraph. A nested list is still all an item holds (the item indent builds):
a list after the head of an item is lifted into an item of its own.

`$getListItemHead(item)` returns the head, `$isListItemHead(node)` tells
whether a paragraph is one, and `$isBlockListItemNode(node)` whether an item
holds blocks.

To add a paragraph without starting a new item, dispatch the command from
`@lexical/list` in an editor with `ListItemBlocksExtension`:

```ts
editor.dispatchCommand(INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND, undefined);
```

With the caret in the head or a later paragraph directly under the item,
the command inserts an empty paragraph immediately after it and moves the
caret there. For example, with the caret at `ins|tall` before a table, the
item now contains `install`, an empty paragraph, then the table. The command
returns `false` without editing if text is selected or the caret is inside a
nested block such as a table cell. It has no keyboard binding and does not
change Enter or Shift+Enter.

The head stands for the item:

- Enter at the end of the head adds an item after the item (its blocks stay
  with it); in the middle of the head it splits the item, the new item before
  taking the text before the caret; in an empty item it leaves the list or
  outdents, as in any list; in the empty last paragraph of an item it adds an
  item after it. Elsewhere in the item's blocks it splits the block, as in any
  shadow root.
- Backspace at the start of the head outdents a nested item. An item that
  holds only its head turns out of the list (its head becomes a paragraph).
  An item that holds blocks joins the item before it when that item holds
  blocks too (its head and blocks become blocks of it); otherwise its head
  alone leaves the list as a paragraph and the item keeps its blocks under an
  empty head. No block is moved out of an item, so a collaborator's typing in
  it is kept.
- Backspace at the start of the paragraph after the head, and Delete at the
  end of the head, join the two paragraphs. Before another kind of block the
  caret moves and no text does. Delete at the end of an item's head joins the
  next item's text to it; at the end of its last block, the next item's head
  and blocks join it as blocks. Backspace at the start of a paragraph after a
  list whose last item holds blocks moves the caret to the end of the item.
- Pasting a list into an item adds its items next to the item, as in any
  list: a new item before it takes the text before the caret, and the item
  keeps the text after the caret and its blocks, joined by the last pasted
  item's text.
- A selection deleted from one item's text into the next item's text joins
  the two, as in any list; into an item that holds blocks, the rest of its
  text stays in it.
- Tab and Shift+Tab in the head indent and outdent the item, with its blocks.
- `$setBlocksType` on the head turns the item into the new block (the item
  leaves the list as before, its blocks following); `$insertList` and the list
  commands change the item's list, from its head or any of its blocks;
  `$removeList` turns each head into a paragraph, its blocks after it, the
  item's NodeState (a block id) going to that paragraph.
- A block inserted from the head goes right after it (at the start of the
  head, before the item, splitting the list), and the head is never split; a
  paste of paragraphs alone into a head adds items, as in any list.
- The item owns what its line carries: alignment and direction set on the
  head move to the item, the head's indent is the list's, its text format and
  style are the item's, and NodeState set on it moves to the item.

HTML, Markdown and mdast read and write these items:

- HTML export writes a lone head as the item's own text (`<li>text</li>`,
  `<li></li>` when empty), the same HTML as an item without blocks, the head's
  `data-` attributes and direction on the `<li>`; an item with blocks is
  `<li><p>text</p><table>…</table></li>`. A check item with blocks exports its
  checkbox as the editor shows it, a control of its own named by the item's
  text (`<li><span role="checkbox" aria-checked="true" aria-label="text"></span><p>text</p>…</li>`),
  so the `<li>` and its blocks keep their own semantics; a check item that
  holds only its text writes `role` and `aria-checked` on the `<li>`, as an
  item without blocks does. Both import back, with or without the extension.
- HTML import (the `DOMImportExtension` rules, the legacy `importDOM`,
  clipboard paste and `WordListImportExtension`) keeps an `<li>`'s blocks: each
  run of text is a paragraph (whitespace, `<br>` and wrapping spans make none),
  the first paragraph is the head, and its alignment (Google Docs aligns the
  `<p>` in the `<li>`) and direction go to the item. A first block of another
  kind (`<li><h2>T</h2></li>`) follows an empty head, rather than becoming the
  item's text, so nothing is lost.
- Markdown (`@lexical/markdown` and `@lexical/mdast`) writes an item's blocks
  under it, indented to its content, as CommonMark nests blocks in a list item,
  and reads them back into the item. Block shortcuts typed in a head do what
  they do in an item without blocks (nothing, but a task marker, which checks
  the item); typed in another paragraph of the item they work as anywhere.
- An item's content after a nested list (`<li>a<ul>…</ul><h2>H</h2></li>`, or a
  block indented under an item after its sublist) goes in an item after the
  nested list's, with an empty head, so the order is kept;
  `$isListItemContinuation(item)` tells such an item, and the exporters write
  it back after the nested list, so it round-trips. This applies to items
  without blocks too: the HTML importers put the text after a nested list in an
  item after it, rather than before the nested list.

Collaboration: `@lexical/y` stores an item without extra blocks as it stores
an inline item, so a room needs no migration and inline and block clients share
it. Once an item holds a block, clients that cannot read it open the room read
only.
`@lexical/yjs` (collab v1 and v2) stores an item's head as the item's own
content too, so existing documents open without a write; it stores the blocks
after a head only in a document marked with
`allowListItemBlocks__EXPERIMENTAL(root)`, once every client registers the
extension (see the collaboration documentation).

Rollout: every editor that reads a document must register the extension
before any editor writes items with blocks to it. JSON of such items, read by
an editor without the extension (at this version), keeps each paragraph of an
item as a line of its own and keeps other blocks in the item as they are,
with a warning in development; older versions join an item's paragraphs into
one line of text.

Plan: block items are opt-in now. A later release will make them the default
(a breaking change, with an opt-out for a release or more), and a release
after that will remove items that hold their text directly; JSON of such items
will keep loading.

## Commands

For convenience, we provide a set of commands that can be used to connect a plugin to trigger typical list manipulation functionality:

### INSERT_UNORDERED_LIST_COMMAND

### INSERT_ORDERED_LIST_COMMAND

### INSERT_CHECK_LIST_COMMAND

### REMOVE_LIST_COMMAND

It's important to note that these commands don't have any functionality on their own. They are just for convenience and require you to register a handler for them in order to actually change the editor state when they are dispatched, as below:


```ts
// MyListPlugin.ts

editor.registerCommand(INSERT_UNORDERED_LIST_COMMAND, () => {
    $insertList('bullet');
    return true;
}, COMMAND_PRIORITY_LOW);

// MyInsertListToolbarButton.ts

function onButtonClick(e: MouseEvent) {
    editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
}

```

## Theming

Lists can be styled using the following properties in the EditorTheme passed to the editor in the initial config (the values are classes that will be applied in the denoted contexts):

```ts
type EditorThemeClasses = {
  // ...
  list?: {
    // Applies to all lists of type "bullet"
    ul?: EditorThemeClassName;
    // Used to apply specific styling to nested levels of bullet lists
    // e.g., [ 'bullet-list-level-one', 'bullet-list-level-two' ]
    ulDepth?: Array<EditorThemeClassName>;
    // Applies to all lists of type "number"
    ol?: EditorThemeClassName;
    // Used to apply specific styling to nested levels of number lists
    // e.g., [ 'number-list-level-one', 'number-list-level-two' ]
    olDepth?: Array<EditorThemeClassName>;
    // Applies to all list items
    listitem?: EditorThemeClassName;
    // Applies to all list items with checked property set to "true"
    listitemChecked?: EditorThemeClassName;
    // Applies to all list items with checked property set to "false"
    listitemUnchecked?: EditorThemeClassName;
    // Applies only to list and list items that are not at the top level.
    nested?: {
      list?: EditorThemeClassName;
      listitem?: EditorThemeClassName;
    };
  };
};
```
