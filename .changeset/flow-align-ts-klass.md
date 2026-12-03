---
'lexical': minor
'@lexical/extension': minor
'@lexical/react': minor
'@lexical/utils': minor
'@lexical/yjs': minor
---

[breaking] The Flow declarations of `lexical` (`Klass`, `KlassConstructor`), `@lexical/utils`, `@lexical/yjs`, `@lexical/extension/LexicalBuilder`, `@lexical/extension/config` and `@lexical/react/LexicalCollaborationPlugin` now match their TypeScript declarations

`Klass`, `KlassConstructor` and `ObjectKlass` are constructor types (`new (...) => T`), and `builderSymbol` in `@lexical/extension/LexicalBuilder` is a `unique symbol`, both of which Flow parses only with `experimental.tslib_syntax=true`. A Flow project that checks these `.js.flow` files directly without that option gets `unsupported-syntax` errors; one that loads them under `[declarations]` gets no syntax error, but constructor types are unchecked and calls inferring a node class through `Klass` (such as `$getNearestNodeOfType(node, ParagraphNode)`) report `underconstrained-implicit-instantiation`.

Detect: Flow code that imports `unstable_convertLegacyJSONEditorState` from `@lexical/utils`; imports `XmlElement`, `YMap`, `TextOperation`, `Cursor`, `CursorSelection`, `CollabDecoratorNode`, `CollabElementNode`, `CollabLineBreakNode`, `CollabTextNode` or `SyncCursorPositionsOptions` from `@lexical/yjs`; imports `Provider`, `ProviderFactory` or `CursorsContainerRef` from `@lexical/react/LexicalCollaborationPlugin`; calls `syncYjsChangesToLexical` with 3 arguments or events other than `YEvent<Text>[]`, `syncYjsChangesToLexicalV2__EXPERIMENTAL` with events other than `YEvent<XmlElement | XmlText>[]`, `initLocalState`/`setLocalStateFocus` with 4 arguments (omitting `awarenessData`), or `removeCursorHighlightRule` with 1 argument (omitting `binding`); calls `$descendantsMatching` with a non-type-guard predicate, `$getNearestNodeOfType` with a non-`ElementNode` class, or `markSelection`/`selectionAlwaysOnDisplay` with a mutable `Array<HTMLElement>` callback; or uses `Klass`/`builderSymbol` in a project without `experimental.tslib_syntax=true`.

Migration: import `XmlElement`, `Map` and `Text` from `yjs` rather than from `@lexical/yjs`, and `Provider` from `@lexical/yjs`; drop the other removed names, which have no TypeScript declaration; pass the required `isFromUndoManger`, `awarenessData` and `binding` arguments and type Yjs events with the `YEvent` type argument the function takes; type `$descendantsMatching` predicates as type guards, pass `ElementNode` subclasses to `$getNearestNodeOfType`, and type `onReposition` callbacks over `ReadonlyArray<HTMLElement>`; and add `experimental.tslib_syntax=true` to `.flowconfig` (or pass the node type explicitly to `$getNearestNodeOfType<ParagraphNode>(node, ParagraphNode)`).
