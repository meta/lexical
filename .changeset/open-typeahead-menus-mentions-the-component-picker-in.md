---
'@lexical/react': patch
---

[fix] Open typeahead menus (mentions, the component picker) in the text of an editor that replaces TextNode with a node replacement that sets withKlass

Verify: in an editor that registers `{replace: TextNode, with: (node) => new MyTextNode(node.getTextContent()), withKlass: MyTextNode}`, type the trigger of a `LexicalTypeaheadMenuPlugin` (for example `@`): the menu opens, and choosing an option replaces the typed query. Typeahead still does not open in other TextNode subclasses (such as code highlighting) or in token and segmented text.
