---
'lexical': minor
---

[breaking] The Flow declaration of `DOMExportOutput` now matches its TypeScript declaration

`DOMExportOutput` is an interface whose `element` is required and may be an `HTMLElement`, a `DocumentFragment`, a `Text` or `null`, with the `after`, `append` and `$getChildNodes` hooks typed as in TypeScript.

Detect: Flow code that uses `exportDOM()`'s `element` as an `HTMLElement` (`prop-missing` on `DocumentFragment` or `Text`); `after` callbacks whose parameter is typed `?HTMLElement` (`incompatible-type`); `exportDOM` overrides that return an object without `element` (`incompatible-type`); and object spreads of a `DOMExportOutput`, such as `{...super.exportDOM(editor), after}` (`cannot-spread-interface`).

Migration: narrow `element` with `instanceof HTMLElement` before using it as one; type an `after` parameter as `HTMLElement | DocumentFragment | Text | null | undefined`; return `element: null` when there is no element; and build the output object from named properties, such as `{element: output.element, after}`, instead of spreading it.
