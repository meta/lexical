---
'lexical': patch
'@lexical/list': patch
'@lexical/markdown': patch
'@lexical/mdast': patch
'@lexical/y': patch
---

[feature] A list item can hold a table or code block: `ListConfig.blockItemTypes` names the block types that stay in their list as a block item instead of being lifted out

Verify: with `blockItemTypes: ['table', 'code']` and `NodeStructureExtension`, a table or code block written inside a list item (for example by Markdown import) stays in the list in an item of its own, drawn with the nested item class, taking no number, and exports back into the item before it; without the option, nothing changes. Content after the block in the same item starts a new item numbered after it. Every client of a `@lexical/y` room needs the same `blockItemTypes`. `@lexical/mdast` and `@lexical/markdown` (code blocks; other blocks at the margin) write a block item back indented under its item and read it there. Exports need `editor.read()` or `editorState.read(fn, {editor})` to recognize block items. When a block item's item goes (deleted, or turned into a paragraph by Enter or Backspace), a block item left first in its list leaves the list with it, and one after a nested list stays in place with a new empty item in front of it. Set `blockItemTypes` when the editor is built.
