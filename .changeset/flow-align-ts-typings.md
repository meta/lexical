---
'@lexical/devtools-core': minor
'@lexical/extension': minor
'@lexical/headless': minor
'@lexical/offset': minor
'@lexical/plain-text': minor
'@lexical/react': minor
'@lexical/selection': minor
---

[breaking] More Flow declarations now match their TypeScript declarations: `@lexical/devtools-core`, `@lexical/headless`, `@lexical/offset`, `@lexical/plain-text`, `@lexical/selection`, the `@lexical/extension` barrel with its EditorState, IME, NodeSelection, RootElement and WatchEditable extensions, and 40 `@lexical/react` entry points

Detect: Flow code that uses `Signal` from `@lexical/extension` as a value (it is a type-only export, as in TypeScript), annotates `EditorStateExtension`, `IMEExtension`, `NodeSelectionExtension`, `RootElementExtension`, `WatchEditableExtension`, `HeadlessExtension`, `PlainTextExtension` or `ReactProviderExtension` with `void` where they now have `unknown`, passes `generateContent` an array of command logs instead of a `LexicalCommandLog`, imports `HistoryStateEntry` from `@lexical/react/LexicalHistoryPlugin`, `LexicalNestedComposerProps` from `@lexical/react/LexicalExtensionEditorComposer`, `PlaceholderProps` from `@lexical/react/LexicalContentEditable`, or `MenuTextMatch` or `TriggerFn` from `@lexical/react/LexicalNodeMenuPlugin`, reads `clientID` from a `CollaborationContextType`, passes `DraggableBlockPlugin_EXPERIMENTAL` a ref typed `React.RefObject<?HTMLElement>` or over a subtype of `HTMLElement`, declares a `MenuOption` subclass that narrows `title` or `icon`, or relies on a component in these entry points returning `React.Node` rather than `React.JSX.Element` or `null`.

Migration: import `Signal` with `import type`, write `unknown` for those type arguments, pass `generateContent` the `LexicalCommandLog` itself, use `NonNullable<HistoryState['current']>` for `HistoryStateEntry`, `LexicalExtensionEditorComposerProps` for `LexicalNestedComposerProps` and `ContentEditableProps` for `PlaceholderProps`, import `MenuTextMatch` and `TriggerFn` from `@lexical/react/LexicalTypeaheadMenuPlugin`, drop reads of `clientID`, which the context does not have, type the refs `React.RefObject<HTMLElement | null>`, and keep the `title` and `icon` types `MenuOption` declares.
