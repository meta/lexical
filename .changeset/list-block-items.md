---
'lexical': patch
'@lexical/list': patch
'@lexical/mdast': patch
'@lexical/y': patch
---

[feature] A list item can hold a table or code block: `ListConfig.blockItemTypes` names the block types that stay in their list as a block item instead of being lifted out

Verify: with `blockItemTypes: ['table', 'code']` and `NodeStructureExtension`, a table or code block written inside a list item (for example by Markdown import) stays in the list in an item of its own, drawn with the nested item class, taking no number, and exports back into the item before it; without the option, nothing changes. Content after the block in the same item starts a new item numbered after it. Every client of a `@lexical/y` room needs the same `blockItemTypes`. `@lexical/mdast` writes a block item back inside its item; `@lexical/markdown` writes it as a numbered item of its own. Set `blockItemTypes` when the editor is built.
