---
'@lexical/list': minor
'@lexical/mark': minor
---

[breaking] The Flow declarations of `ListNode.setStart`, `MarkNode.addID` and `MarkNode.deleteID` now match their TypeScript declarations

Detect: Flow subclasses of `MarkNode` that override `addID` or `deleteID` with a `void` return type, and Flow subclasses of `ListNode` whose `setStart` does not return `this`. Flow reports `incompatible-type` on the override.

Migration: have the override return `this`, as the base method does, for example `return super.addID(id);` or `return this.getWritable();`.
