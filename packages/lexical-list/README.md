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

### ListItemBodyNode

The blocks a list item holds after its text: a table, a code block, a quote, a
heading, more paragraphs. A list item holds inline content, a nested list (in
an item of its own, the shape indent builds) or a body. The body declares
`children: 'block'` and is always a shadow root, so a table in a list item
stays in the item without breaking the rule that blocks sit only under a root
or a shadow root. `ListExtension` registers it. With it, inserting a table at
a caret in a list item's text puts the table at the start of the item's body
(at the start of the text, or in an empty item, the list is split around it as
before), the HTML
importer puts an `<li>`'s blocks after its text in a body
(`<li><p>text</p></li>` is still plain item text), and `NodeStructureExtension`
puts a block it finds in a list item into the item's body instead of splitting
the list. The exported HTML has no wrapper: `<li>text<table>…</table></li>`.
In the editor it renders as a `<div>` in the item's `<li>`, with the theme
class `list.listitemBody`.

Enter at the end of an item's text adds an item after it (its body stays with
it), and Enter in the empty last paragraph of a body leaves it for a new item.
No edit at the boundary of the item's text and its body moves text across it,
as at the boundaries of table cells: Backspace at the start of the body's first
paragraph moves the caret to the end of the item's text (an empty first
paragraph is removed), and Delete at the end of the item's text moves it into
the body. A collaborator's concurrent typing on either side stays where it was
typed. Inserting a block in the middle of the item's text, or pasting content
that holds one (or any content, into an item that has a body), puts it at the
start of the body and leaves the text whole; into an item that has a body, a
paste's first paragraph joins the text at the caret. A pasted list is pasted
as items, as before, and splits the item. Backspace at the start of an item's
first line (its text, or the first block of its body when it has no text)
turns the item out of the list, as in any list item, and the body's blocks
follow it.

In a check list the body is inside the item's `<li role="checkbox">`, whose
children assistive technology treats as presentational, so a table there is
not announced as a table (in bullet and number lists it is).

Every editor that reads a document with a body needs this node, a
collaborator on `@lexical/yjs` included. To keep the old document shape while
those readers upgrade, build the list feature without the body instead of
depending on `ListExtension` (which `CheckListExtension` depends on): register
`ListNode` and `ListItemNode`, call
`registerList(editor, {restoreNumbering})` (`restoreNumbering` is what
`ListExtension`'s `shouldPreserveNumbering` sets; with
`registerListStrictIndentTransform(editor)` for strict indent and
`registerCheckList(editor)` for check lists), and for HTML import add
`configExtension(DOMImportExtension, {rules: ListImportRules})`.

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
    $insertList(editor, 'bullet');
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
{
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
    // Applies to the blocks a list item holds after its text (ListItemBodyNode)
    listitemBody?: EditorThemeClassName;
    // Applies only to list and list items that are not at the top level.
    nested?: {
      list?: EditorThemeClassName;
      listitem?: EditorThemeClassName;
    };
  };
}
```
