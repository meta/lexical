---
'lexical': minor
---

[breaking] The Flow declaration of `LexicalEditor.update()` returns `void`, as the TypeScript declaration does

Detect: Flow code that uses the result of `editor.update(...)` as a boolean, such as `return editor.update(() => {...});` from a command listener. Flow reports `incompatible-type` (`void` is incompatible with `boolean`).

Migration: call `editor.update(...)` as a statement and return `true` or `false` explicitly.
