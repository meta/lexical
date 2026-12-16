---
'lexical': patch
'@lexical/list': patch
'@lexical/mdast': patch
'@lexical/y': patch
---

[fix] Keep a table, code block, quote or heading inside a list item where it is, instead of lifting it out of the list, in editors that enforce the node structure (`NodeStructureExtension`, every `@lexical/y` editor)

A `@lexical/y` seed or edit of a document holding such a block in a list item used to split the list around it and give the block a new id; it now keeps the block nested, as a plain Lexical load and `@lexical/yjs` do, stored as a node inside the item's line. Documents without such a block store the same bytes. A plain paragraph in a list item still becomes a line of it, and a horizontal rule still splits the list. `@lexical/mdast` imports such an item with `NodeStructureExtension` as it does without it (the paragraph after the block keeps its break).

Verify: a document with a table, code block or quote inside a list item reads back from a `@lexical/y` room (and from an editor with `NodeStructureExtension`) with the block still inside the item. A `@lexical/y` client on an earlier release in the same room lifts these blocks out on its first edit and writes that: upgrade every client of a room at once, or raise the app's `schemaVersion` with this release, so that earlier clients open every room an upgraded client has written to read only.
