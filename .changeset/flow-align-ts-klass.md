---
'lexical': minor
'@lexical/extension': minor
'@lexical/react': minor
'@lexical/utils': minor
'@lexical/yjs': minor
---

[breaking] The Flow declarations of `lexical` (`Klass`, `KlassConstructor`), `@lexical/utils`, `@lexical/yjs`, `@lexical/extension/LexicalBuilder`, `@lexical/extension/config` and `@lexical/react/LexicalCollaborationPlugin` now match their TypeScript declarations

`Klass`, `KlassConstructor` and `ObjectKlass` are constructor types (`new (...) => T`), which Flow parses only with `experimental.tslib_syntax=true`. A Flow project that checks these declarations without that option gets no error for the syntax, but the constructor types are unchecked there, and a call that infers a node class through `Klass` (such as `$getNearestNodeOfType(node, ParagraphNode)`) reports `underconstrained-implicit-instantiation`.

Detect: Flow code that imports `unstable_convertLegacyJSONEditorState` from `@lexical/utils`; imports `XmlElement`, `YMap`, `TextOperation`, `Cursor`, `CursorSelection`, `CollabDecoratorNode`, `CollabElementNode`, `CollabLineBreakNode`, `CollabTextNode` or `SyncCursorPositionsOptions` from `@lexical/yjs`; imports `Provider`, `ProviderFactory` or `CursorsContainerRef` from `@lexical/react/LexicalCollaborationPlugin`; passes `syncYjsChangesToLexical` events other than `YEvent<Text>`s or `syncYjsChangesToLexicalV2__EXPERIMENTAL` events other than `YEvent<XmlElement | XmlText>`s; or calls a `Klass` API in a project without `experimental.tslib_syntax=true`.

Migration: import `XmlElement`, `Map` and `Text` from `yjs` rather than from `@lexical/yjs`, and `Provider` from `@lexical/yjs`; drop the other removed names, which have no TypeScript declaration; type Yjs events with the `YEvent` type argument the function takes; and add `experimental.tslib_syntax=true` to `.flowconfig`, or pass the node type explicitly (`$getNearestNodeOfType<ParagraphNode>(node, ParagraphNode)`).
