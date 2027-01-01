---
'lexical': minor
'@lexical/table': minor
---

[breaking] The Flow declarations of `TableRowNode.updateDOM()`, `LexicalNode.selectStart()`/`selectEnd()` and `ElementNode.getFirstChildOrThrow()`/`getLastChildOrThrow()` now match their TypeScript declarations

`TableRowNode` declares `updateDOM(prevNode: this): boolean`, `LexicalNode` declares `selectStart()` and `selectEnd()`, and the deprecated generic overloads `getFirstChildOrThrow<T>()` and `getLastChildOrThrow<T>()` are removed, as they were from TypeScript in v0.53.0.

Detect: Flow subclasses of `TableRowNode` that override `updateDOM` with more than one parameter, such as `updateDOM(prevNode, dom, config)` (`incompatible-type`: requires another argument), and calls that pass `dom` or `config` to `TableRowNode.updateDOM`, such as `super.updateDOM(prevNode, dom, config)` (`extra-arg`); Flow calls of `getFirstChildOrThrow` or `getLastChildOrThrow` with a type argument (`nonpolymorphic-type-arg`).

Migration: override `TableRowNode.updateDOM` with the single `prevNode` parameter and call `super.updateDOM(prevNode)`; call `getFirstChildOrThrow()` and `getLastChildOrThrow()` without a type argument and narrow the result with a node guard such as `$isTableRowNode`.
