# React adapters

Use the [root guide](../../AGENTS.md) and the
[React extension guide](../lexical-website/docs/extensions/react.md). Keep
editor behavior in the owning package's extension. React owns the UI and
component lifecycle, not a second implementation of the behavior.

## Who owns the editor?

- For new code, examples and tests, use
  [LexicalExtensionComposer](src/LexicalExtensionComposer.tsx) with a stable
  `extension`. Construct it outside render or memoize it. A new object can
  recreate the editor on every render and lose its state.
- If the caller owns the editor, use
  [LexicalExtensionEditorComposer](src/LexicalExtensionEditorComposer.tsx)
  with a stable `initialEditor` built with `ReactProviderExtension` and
  `ReactExtension`. The caller disposes it. Don't mount one editor into
  two roots at once.
- Keep existing `LexicalComposer` and plugin users working. For a new UI,
  check the extension's output components or decorators before adding a hook.

Exercise a re-render and cleanup when changing ownership or subscriptions.
From the repo root, run `pnpm run test-unit packages/lexical-react/`; test
native focus, selection or input with `pnpm run test-browser` and the affected
browser test path. For a public subpath, check `package.json` and the shipped
Flow declarations as well as TypeScript.
