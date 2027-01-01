---
'@lexical/code': minor
'@lexical/code-core': minor
---

[breaking] The Flow declaration of `CodeNode.setLanguage` now matches its TypeScript declaration, and `CodeNode` declares `setTheme` and `getTheme`

Detect: Flow subclasses of `CodeNode` whose `setLanguage` override takes only a `string` or does not return `this`, and Flow subclasses that already declare a `setTheme` or `getTheme` with a different type. Flow reports `incompatible-type` on the override.

Migration: have a `setLanguage` override take `?string` and return `this`, as the base method does, for example `return super.setLanguage(language);`. Give a `setTheme` override the type `(theme: ?string): this`, and a `getTheme` override the return type `string | void`.
