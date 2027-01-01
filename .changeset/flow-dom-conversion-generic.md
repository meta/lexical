---
'lexical': minor
---

[breaking] The Flow declarations of `DOMConversion` and `DOMConversionFn` now match their TypeScript declarations

Both take a type parameter `T extends HTMLElement = HTMLElement`: a `DOMConversionFn<T>` receives a `T` rather than any `Node`, and a `DOMConversion<T>`'s `priority` is optional.

Detect: Flow code that calls a `DOMConversionFn` or a `DOMConversion`'s `conversion` with a node that is not an `HTMLElement`, such as a `Text` node (`incompatible-type`), and code that reads `priority` as a number (`incompatible-type`: `undefined` is incompatible with `number`).

Migration: narrow the node with `instanceof HTMLElement` before calling the conversion, and read `priority` with a default, such as `conversion.priority ?? 0`.
