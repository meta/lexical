# React FAQ

## My app does not work in dev when using StrictMode, help!?

When hooks are used correctly, there are no known issues with React StrictMode
and Lexical. The first thing you should do is go through React's documentation
to make sure that your usage of `useEffect` and other hooks follow React's
conventions and guidelines. This is a great place to start:
[My Effect runs twice when the component mounts](https://react.dev/reference/react/useEffect#my-effect-runs-twice-when-the-component-mounts)

Some Lexical-specific concerns (which are consequences of React's
concurrent and StrictMode semantics, not due to anything unusual in Lexical):

- In React 19, `useMemo` calls are cached across StrictMode re-renders, so
  only one editor will be used for both renders. If you have a `useEffect`
  call with side-effects (such as updating the document when a plug-in
  initializes), then you should first check to make sure that this effect
  has not already occurred (e.g. by checking the state of the document or
  undoing the change as a cleanup function returned by the effect)
- `LexicalComposer`'s initialConfig prop is only considered once during
  the first render (`useMemo` is used to create the `LexicalComposerContext`
  which includes the editor and theme)
- If you are using an `editorState` argument in the config when creating the
  editor, it will only be called once when the editor is created.
- You should generally prefer to use hooks that return state such as
  `useLexicalEditable` (`useLexicalSubscription` is a generalization of this
  style) rather than manually registering the listeners and expecting a
  particular sequence of triggers to be called, especially
  when their source is an effect. Listeners are only called when state
  changes, and in StrictMode the state may have changed during the initial
  render. The listeners registered from your second render will not be called
  if the change was triggered by the first render, and you will likely not
  see the listeners triggered during the first render because those effects
  were immediately cleaned up before the change effect occurred.

## LexicalComposerContext.useLexicalComposerContext: cannot find a LexicalComposerContext

This error happens for one reason: the `useLexicalComposerContext()` hook
was called from a component that is not a child of a `LexicalComposer`,
`LexicalNestedComposer`, or `LexicalComposerContext.Provider` from the same
build of Lexical that the hook was imported from.

The most common root causes of this issue are:

- You are trying to use `useLexicalComposerContext()` in a component that is
  not a child of the `LexicalComposer`. If you need to do that, you need to
  pass the context or editor up the tree with something like `EditorRefPlugin`.
- You have multiple builds of Lexical in your project. This could be because
  you have a dependency that has a direct dependency on some other version
  of Lexical (these packages should have Lexical as `peerDependencies`, but
  not all do), or because your bundler resolves Lexical to different files
  from different places (for example the `development` build in one and the
  `production` build in another, or a `source` condition in one and `dist`
  in another). Resolving this generally requires overriding what
  your package manager does in `package.json`, and/or what the bundler does in
  some configuration file for your framework or bundler. There are a lot of
  combinations of tools in the ecosystem (npm, pnpm, yarn, webpack, vite,
  next.js, etc.), so the syntax of that workaround is quite dependent on
  precisely which tools (and even versions of those tools) that your project
  is using. See [One Lexical per app](../concepts/one-lexical-per-app.md) for
  why one copy is required, how to confirm you have more than one, and why a
  library should declare Lexical in `peerDependencies`.

## Why does my placeholder show up below the editor?

The `placeholder` prop of `ContentEditable` is not the HTML `placeholder`
attribute. A `contentEditable` `<div>` has no native placeholder, so Lexical
renders your placeholder as a separate element. While the editor is empty,
it goes in an `aria-hidden` `<div>` right after the editable `<div>`:

```html
<div contenteditable="true" role="textbox" aria-placeholder="Enter some text...">
  <p><br /></p>
</div>
<div aria-hidden="true">
  <div class="editor-placeholder">Enter some text...</div>
</div>
```

This lets the placeholder be any JSX: several lines, formatted text, or
different content when the editor is read-only (pass a function of
`isEditable`). Keep it free of links and other focusable elements: it is
hidden from screen readers and, with the recipe below, cannot be clicked. Screen
readers get the text from `aria-placeholder` on the editable element, which is
why `ContentEditable` requires `aria-placeholder` whenever you pass
`placeholder`. That works while the element has a role: when the editor is
editable, has an accessible name (`aria-label`, `aria-labelledby` or `title`),
or is given a `role`. A read-only editor with none of these has no role, so
Lexical leaves `aria-placeholder` off.

`RichTextPlugin` and `PlainTextPlugin` also accept a `placeholder` prop. That
is the older API: it renders your JSX right after the editor without the
`aria-hidden` wrapper and does not require `aria-placeholder`, so screen
readers can read the placeholder as part of the document. Pass the placeholder
to `ContentEditable` instead.

Lexical leaves the layout to you. Without CSS, the placeholder is a normal
block after the editor, so it appears below it and clicks on it do not focus
the editor. To make it look and behave like a native placeholder, put the
editor in a positioned container and lay the placeholder over the first line:

```jsx
<div className="editor-container">
  <ContentEditable
    className="editor-input"
    aria-placeholder="Enter some text..."
    placeholder={<div className="editor-placeholder">Enter some text...</div>}
  />
</div>
```

```css
.editor-container {
  position: relative;
}

.editor-input {
  padding: 8px 12px;
}

/* Without a theme, paragraphs are bare <p> elements with a default top margin
   that would push the caret below the placeholder */
.editor-input p {
  margin: 0;
}

.editor-placeholder {
  position: absolute;
  /* Match the padding of .editor-input so the text lines up with the caret */
  top: 8px;
  left: 12px;
  right: 12px;
  color: #999;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: none;
  /* Let clicks fall through to the editor, as with a native placeholder */
  pointer-events: none;
}
```

The recipe keeps a one-line placeholder on one line and ends it with an
ellipsis when it is too long. For a placeholder of several lines, leave out
`white-space: nowrap` and `text-overflow: ellipsis` (and `overflow: hidden`),
and give `.editor-input` a `min-height` that fits it: the placeholder is
positioned over the editor and adds no height of its own, so a taller
placeholder would run past the editor's bottom edge.

As with a native `<input>`, the placeholder stays visible while the empty editor
has focus and goes away as soon as there is content. It is only shown while the
editor holds at most one empty, unindented paragraph and no IME composition is
in progress.

## Hot Module Replacement (HMR)

During development, HMR re-executes modules on every code change. Because Lexical uses object identity for node class registration, command dispatch, and extension deduplication, a naive HMR cycle destroys the editor state and resets the document.

### HMRExtension

`@lexical/extension` exports an `HMRExtension` that preserves editor state, the selection, the editable flag, and undo/redo history across HMR cycles. It stashes a reference to the current `EditorState` in the bundler's HMR data store, and the module instance that replaces it serializes that state and rebuilds it against the new node classes. Serializing only at that point keeps the cost off of every editor update.

The editor state and the undo/redo entries are serialized together, as one family of related states, rather than one at a time. Serializing each state on its own (`toJSON()` / `parseEditorState()`) would lose two properties the editor depends on: consecutive versions of a document share nearly all of their node objects, because an update clones only what it touches, and reconciliation is a diff over `NodeKey`s. Independently parsed states share nothing and have disjoint key spaces, so the history would cost memory proportional to its depth and the first undo after a reload would rebuild the whole document instead of the part that changed. The family format stores one entry per distinct node *version* and rebuilds each one once, so what was shared comes back shared and every version of a node answers to one key — which is also what lets the selection be carried by key.

```ts
import {buildEditorFromExtensions, configExtension, defineExtension, HMRExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {HistoryExtension} from '@lexical/history';

const editor = buildEditorFromExtensions(
  defineExtension({
    name: '[root]',
    namespace: 'my-editor',
    dependencies: [
      RichTextExtension,
      HistoryExtension,
      configExtension(HMRExtension, {hot: import.meta.hot ?? null}),
    ],
  }),
);
```

The `hot` config accepts any object with a mutable `data: Record<string, unknown>` property — Vite's `import.meta.hot` satisfies this directly. Webpack and Parcel expose `module.hot` instead, whose `data` is populated by dispose handlers and is not directly mutable, so `module.hot` cannot be passed here; those bundlers need a small adapter built on `module.hot.addDisposeHandler`. Pass `null` in production or when HMR is not available; the extension becomes a no-op.

When `HistoryExtension` is present as a peer, undo/redo stacks are preserved automatically. The extension does not declare `HistoryExtension` as a dependency — it detects it at runtime via peer dependency lookup.

Editors with distinct `namespace` values — set via `namespace` in `defineExtension` or `createEditor` — are isolated automatically, so no `id` is needed. An editor given no namespace at all is keyed without one, since the namespace `createEditor` generates in that case is a new random string on every reload; those editors all share a single key. When two editors share both the same `import.meta.hot` context and the same key, pass a stable `id` string to keep their states independent:

```ts
defineExtension({ name: '[main]', namespace: 'shared', dependencies: [configExtension(HMRExtension, {hot: import.meta.hot ?? null, id: 'main'})] })
defineExtension({ name: '[sidebar]', namespace: 'shared', dependencies: [configExtension(HMRExtension, {hot: import.meta.hot ?? null, id: 'sidebar'})] })
```

A nested editor inherits its parent's namespace, so the two are not isolated from each other automatically the way independent editors are; give the nested editor a distinct `id`. In development, sharing a key with the parent is warned about.

Saved state belongs to the namespace and `id` for as long as the page lives, not to the reload that produced it. An editor that is unmounted and later remounted under the same key during development restores what the previous one had rather than its own `$initialEditorState` — so two editors showing different documents need distinct namespaces even when they are never on screen at the same time.

### Fast Refresh compatibility

Vite (and similar tools) apply React Fast Refresh — state-preserving HMR for React components — only when a module exports nothing but React components. Modules that also export hooks, classes, commands, or constants fall back to a full remount, which discards component state.

Several `@lexical/react` plugin modules split their non-component exports into companion `*Utils` files. Consumers that import non-component values directly from the `*Utils` module get more granular HMR boundaries, since changes to the component file don't invalidate those imports. The original module re-exports these for backwards compatibility.

A companion module only earns that boundary if it imports no component module itself, so shared values it needs have to live somewhere component-free too: `MenuOption` — the class a menu plugin's options extend — is exported from `@lexical/react/LexicalMenuOption` for that reason, and re-exported from the plugin modules that used to define it.

Values shared between entry points also have to be defined in one, not in an internal module: an internal module is inlined into every entry point that imports it, so a command or class defined there is a different object in each of them, and commands and `instanceof` are matched by identity.

If you're building custom plugins, follow the same pattern: keep React components in one file and export hooks, constants, or classes from a separate file.

### Fallback: `// @refresh reset`

If a module can't be split (e.g. it defines both a component and tightly-coupled non-component logic), you can mark it for a full refresh using your framework's directive. For example, [Next.js fast refresh](https://nextjs.org/docs/architecture/fast-refresh#tips) supports a `// @refresh reset` comment at the top of the file. This forces a full remount of all components in the file on every change.
