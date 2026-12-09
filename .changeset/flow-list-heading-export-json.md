---
'@lexical/list': minor
'@lexical/rich-text': minor
---

[breaking] The Flow declarations of `ListNode.exportJSON()`, `HeadingNode.exportJSON()` and `SerializedListNode` now match their TypeScript declarations

`ListNode.exportJSON()` returns `SerializedListNode` and `HeadingNode.exportJSON()` returns `SerializedHeadingNode`, so `ListNode.importJSON(node.exportJSON())` type checks. `SerializedListNode` is an object spread of `SerializedElementNode`, like `SerializedHeadingNode`; the intersection it was before could not be built as an object literal.

Detect: Flow subclasses of `ListNode` or `HeadingNode` whose `exportJSON()` override returns `SerializedElementNode`. Flow reports `incompatible-type` on the override.

Migration: return the node's own serialized type (`SerializedListNode` or `SerializedHeadingNode`, or a type that spreads it), as the TypeScript declarations do.
