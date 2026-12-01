---
'@lexical/devtools-core': minor
'@lexical/extension': minor
'@lexical/headless': minor
'@lexical/offset': minor
'@lexical/plain-text': minor
---

[breaking] More Flow declarations now match their TypeScript declarations: `@lexical/devtools-core`, `@lexical/headless`, `@lexical/offset`, `@lexical/plain-text`, and the `@lexical/extension` barrel with its EditorState, IME, NodeSelection, RootElement and WatchEditable extensions

Detect: Flow code that uses `Signal` from `@lexical/extension` as a value (it is a type-only export, as in TypeScript), annotates `EditorStateExtension`, `IMEExtension`, `NodeSelectionExtension`, `RootElementExtension`, `WatchEditableExtension`, `HeadlessExtension` or `PlainTextExtension` with `void` where they now have `unknown`, or passes `generateContent` an array of command logs instead of a `LexicalCommandLog`.

Migration: import `Signal` with `import type`, write `unknown` for those type arguments, and pass `generateContent` the `LexicalCommandLog` itself.
