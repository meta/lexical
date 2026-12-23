---
'lexical': minor
---

[breaking] The Flow declarations of `LexicalNode.getTextContent()`, `LexicalNode.__state` and `$getChildCaret()` now match their TypeScript declarations

`getTextContent()` takes no argument, `LexicalNode` declares `__state`, and `$getChildCaret` requires an `ElementNode` origin and returns a `ChildCaret`.

Detect: Flow calls of `getTextContent` with an argument (`extra-arg`), and calls of `$getChildCaret` whose origin may be `null` (`incompatible-type`: `null` is incompatible with `ElementNode`).

Migration: call `getTextContent()` without an argument, and check the origin for `null` before calling `$getChildCaret`, such as `origin === null ? null : $getChildCaret(origin, 'next')`.
