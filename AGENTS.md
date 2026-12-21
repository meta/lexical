# Lexical Agent Guide

Rules for changing this repository, for people and agents alike. `CLAUDE.md`
only imports this file, so edit this one. A directory with its own `AGENTS.md`
(such as `packages/lexical-y`) adds rules for work under it; follow both.

## Before you code

1. **Look for existing work.** Search open and recently merged pull requests
   and the issue for the same fix. Build on open work; discuss on the issue
   before resubmitting an approach a maintainer rejected.
2. **Reproduce first.** Write the regression test from the reported scenario
   and run it before fixing: it must fail for the reported symptom, then pass
   with the fix. See [Testing Strategy](#testing-strategy).
3. **Keep the default.** A bug fix corrects the buggy behavior directly; it
   needs no flag. New behavior, or a change to behavior that works as
   designed, keeps today's default and is opt-in: a config option that is off
   by default, or a new export. See
   [Backwards Compatibility](#backwards-compatibility).
4. **Build features as extensions.** New editor behavior is an extension
   (`defineExtension`), not a React plugin, a `register*` function callers
   must wire up, or a plugin kept beside the extension.
5. **Find every path.** The same data often arrives several ways (legacy
   `importDOM` and `DOMImportExtension`, HTML and JSON, Markdown import and
   export). Fix the shared origin, or fix and test each path; change an
   importer and its exporter together.
6. **Stay in scope.** Make the smallest change where the decision is made,
   narrow conditions to the exact trigger, and leave unrelated cleanup for its
   own pull request.

## Commands

Run scripts from the repository root as `pnpm run <script>`. Extra arguments
pass through, so `pnpm run test-unit packages/lexical-list` runs one
package's tests.

| Script | What it does |
| --- | --- |
| `build` | Build all packages in development mode |
| `build-prod` | Clean, then build all packages in production mode |
| `build-release` | Production release build; minifies errors that have a code in `scripts/error-codes/codes.json` (`LEXICAL_EXTRACT_CODES=true` also assigns new codes) |
| `build-types` | Build the TypeScript declarations and validate them |
| `test-unit` | Unit tests: the `unit`, `unit-size` and `scripts-unit` Vitest projects |
| `test-unit-watch` | Unit tests in watch mode (no `unit-size`) |
| `test-browser`, `test-browser-watch` | Browser-mode tests (Vitest and Playwright, real browser), once or watching |
| `test-integration` | Tests of the packed release builds; runs `prepare-release` first unless `npm/*.tgz` packs exist, and warns when it reuses them |
| `test-e2e-chromium`, `test-e2e-firefox`, `test-e2e-webkit` | Playwright E2E; needs a running dev server |
| `debug-test-e2e-chromium`, `debug-test-unit` | E2E in headed debug mode; unit tests under the inspector |
| `start` | Playground dev server (http://localhost:3000) and collab server |
| `dev` | Playground dev server only, without collab |
| `start:website` | Docusaurus website (http://localhost:3001) |
| `collab` | Collab server on localhost:1234 (collab v1/v2, `@lexical/yjs`) |
| `collab:y` | Yjs 14 collab server on localhost:1235 (collab Y, the experimental `@lexical/y`; open the playground with `?isCollab=true&useCollabY=true`) |
| `start:y` | Playground dev server and the Yjs 14 collab server |
| `test-e2e-collab-y-chromium` | Collab Y E2E specs (`Collaboration.spec.mjs`, `CollabY*.spec.mjs`); needs `pnpm run start:y` |
| `lint`, `lint:fix` | ESLint on all files; with autofix |
| `prettier`, `prettier:fix` | Check formatting; rewrite it |
| `flow` | Full foreground Flow check (does not reuse a server) |
| `lint-flow` | Check that each public package's `.js.flow` files declare the exports its TypeScript sources do (skips `@lexical/eslint-plugin`) |
| `tsc` | TypeScript compiler; `tsc-test`, `tsc-scripts` and `tsc-website` check tests, scripts and the website |
| `changeset:new`, `check-changesets`, `changelog` | Create a changeset; validate them; preview the next CHANGELOG.md entry |
| `ci-check` | `tsc`, `tsc-test`, `tsc-scripts`, `tsc-extension`, `tsc-website`, `flow`, `prettier`, `lint` and `check-changesets`; runs no tests |

For E2E, start `pnpm run start` (or `pnpm run dev` without collab), then run
`pnpm run test-e2e-chromium` in another terminal.

### Which checks a change needs

Iterate with a focused run; run the full set once, on the final code. A full
`test-unit` or `tsc` can take many minutes on a busy machine, so give it a
long timeout or run it in the background instead of abandoning it.

| You changed | Run |
| --- | --- |
| Source of a package | `pnpm run test-unit packages/<dir>` while working; `pnpm run test-unit` and `pnpm run ci-check` at the end |
| A public API, type or signature | `pnpm run build-types`; update the `.js.flow` file, then `pnpm run flow` and `pnpm run lint-flow` |
| Selection, focus, layout, input or IME | A browser test: `VITEST_BROWSER=chromium,firefox,webkit pnpm run test-browser <path>` |
| Module-scope code, exports or entry points | `pnpm run test-unit scripts/__tests__/unit/treeShakingSource.test.ts`; `pnpm run test-integration` for the published builds (delete stale `npm/*.tgz` first) |
| Code that walks or spreads document-sized input | A size test under `__tests__/size/`, run by `pnpm run test-unit` |
| Playground behavior | `pnpm run start`, then `pnpm run test-e2e-chromium <spec>` |
| Collaboration | `pnpm run start`, then `pnpm run test-e2e-collab-chromium` (v1) and `pnpm run test-e2e-collab-v2-chromium` (v2); for collab Y, `pnpm run start:y`, then `pnpm run test-e2e-collab-y-chromium` |
| A changeset | `pnpm run check-changesets`; `pnpm run changelog` |
| Website docs | `pnpm run tsc-website`; `pnpm run build-docs` builds the whole site |
| `scripts/` | `pnpm run test-unit scripts/__tests__/unit/<file>`; `pnpm run tsc-scripts` |
| An `AGENTS.md` | `pnpm run test-unit scripts/__tests__/unit/agentInstructionsBudget.test.ts` |

When a check cannot run (no browser, no dev server, no time), report which
one, why, and what covers the gap. Never present an unrun check as passing.

## Before you submit

1. **Format first.** Run `pnpm run prettier:fix` and `pnpm run lint:fix`
   before the final checks. Anything that edits a file afterwards, including
   the pre-commit hook's Prettier and ESLint fixes, means running them again.
2. **Run the final checks** from the table for every kind of change you made.
3. **Paste real, current output.** The test plan shows each command and its
   output from the final revision: failing before (on `main`, or with the fix
   reverted) and passing after. Re-run and re-paste after every change. State
   what you could not run and why.
4. **Add the changeset** when a published package's behavior, API, types or
   Flow types change, listing each affected published npm package, never a
   private one such as the playground.
5. **Check the staged files.** Only files for this task. Never commit
   `scripts/error-codes/codes.json`: that edit is not yours to make. Revert it
   to `main` and never `git add` it.
6. **Get an independent review.** Whoever opens a pull request is responsible
   for all of it, however it was written. Agent-written changes are reviewed
   in a fresh session that did not write them, and the reviewer verifies each
   finding (a failing test, a reproduction, or the exact code path) before
   reporting it.

## Backwards Compatibility

**All changes MUST be backwards compatible.** Lexical is a widely adopted OSS
library, and a break ripples out to every downstream consumer.

- Do NOT remove or rename public APIs, exported functions, types or `$`
  functions. Add new APIs alongside the old ones.
- Do NOT change the signature, return type or behavior of a public API in ways
  that could break callers. Prefer additive, optional parameters.
- Preserve the serialization format of `EditorState` and node JSON: content
  serialized by older versions must still deserialize correctly.
- An API that must change is deprecated first: keep it working and document
  the replacement.
- A fix may change the buggy output; its changeset says what to verify. A
  change to anything callers rely on that is not a bug (defaults, DOM shape,
  callback timing, key handling) is new behavior: pin today's behavior with a
  test and put the new one behind an opt-in.
- A break that cannot be avoided ships in a minor release with a `[breaking]`
  changeset whose `Migration:` paragraph tells callers what to change.
- When in doubt, assume external code depends on the current behavior.

### One Lexical per app

An app must resolve exactly one copy of `lexical` and of each `@lexical/*`
package it uses: the active editor and state are module-scope variables in
`LexicalUpdates.ts`, node registration and `instanceof LexicalNode` compare
classes, and commands are object identities. Separate apps that each bundle
Lexical can share a page (`isLexicalEditor` is an `instanceof` check for
that) but exchange only serialized data, never nodes, editors, states,
selections or commands.

- Packages here depend on siblings with `"lexical": "workspace:*"`, which
  `pnpm publish` rewrites to the exact version. Keep that for a new package;
  never hand-write a range.
- A library built on Lexical outside this repo lists `lexical` and
  `@lexical/*` in `peerDependencies` (plus `devDependencies`), never in
  `dependencies`.
- `examples/` and `packages/lexical-playground` are applications, so they
  depend on Lexical directly, and that stays.

Keep `packages/lexical-website/docs/concepts/one-lexical-per-app.md`, the
user-facing version, in sync with this section.

## Editor model

- **`$` functions** (`$getRoot()`, `$getSelection()`, node methods) run only
  inside `editor.update(...)`, `editor.read(...)`, node transforms and command
  handlers, of the editor they belong to. The context is synchronous: after
  an `await`, enter a new `editor.update()` or `editor.read()`.
- **Updates are double-buffered:** `editor.update()` works on a clone of the
  current state and batches synchronous updates before reconciling. Nodes are
  frozen after reconciliation; node methods call `getWritable()` for you.
- **Reads:** `editor.read(fn)` or `editor.read('force-commit', fn)` flushes
  pending updates first; `editor.read('pending', fn)` reads the pending state
  (like an update, read-only); `editor.read('latest', fn)` reads the latest
  reconciled state; prefer it to `editor.getEditorState().read()` in new code.
  Inside `editor.update()` you see pending state, before transforms and
  reconciliation.
- **Nesting:** `editor.update(() => editor.update(...))` works but is strongly
  discouraged. Never nest an update in a read or force a commit in an update.
- **Node references:** every version of a node shares one runtime key, and
  node methods resolve the latest version. Use nodes only inside a read or
  update; do not keep them across update boundaries.
- **Extensions** add features and configuration. The set is fixed when the
  editor is built with `buildEditorFromExtensions`. Toggleable behavior
  usually has a `disabled` config property and output signal, default
  `false`. React plugins (`useLexicalComposerContext` and `useEffect`) are
  legacy. See `packages/lexical-extension` and the support code in `lexical`.

```tsx
export interface MyConfig {
  disabled: boolean;
}
export const MyExtension = defineExtension({
  build: (_editor, config, _state) => namedSignals(config),
  config: safeCast<MyConfig>({ disabled: false }),
  name: '@lexical/docs/My',
  nodes: () => [MyNode],
  register: (editor, _config, state) => {
    const {disabled} = state.getOutput();
    return effect(() => {
      if (!disabled.value) {
        return editor.registerUpdateListener(({editorState}) => {
          // React to updates
        });
      }
    })
  },
})
```

- **Commands:** create with `createCommand()`, send with
  `editor.dispatchCommand(command, payload)`, handle with
  `editor.registerCommand(command, handler, priority)`. Handlers run by
  priority until one stops propagation.
- **Node transforms** (`editor.registerNodeTransform(Klass, fn)`) run during
  updates when nodes of that type change, with implicit update context.
- **Every `editor.register*()`** returns a cleanup function.

## Type System

Sources are TypeScript (`.ts`, `.tsx`). Each published package also has
hand-maintained Flow declarations in `packages/*/flow/*.js.flow`. An API you
add or change is updated in both, with matching signatures; CI checks both
through `pnpm run ci-check`.

- Write `.js.flow` in the syntax the www sync accepts (`T extends X`,
  `readonly`, `unknown`), not legacy forms (`T: Bound`, `+`/`-` variance,
  `mixed`, `$ReadOnly`).
- Keep a statement under a `$FlowExpectedError` or `$FlowFixMe` suppression on
  one line of at most 80 characters. Prettier ignores `.js.flow` here, but the
  www sync (`scripts/www/transformFlowFileContents.mjs`) runs Prettier over
  them, and a wrapped statement moves the error off the suppressed line, so
  the www copy fails Flow.
- Put types in TypeScript, not JSDoc. Write `@param name - description` and
  `@returns description`, with no `{type}` or `[optional]`: a second copy of
  the type drifts.

## Custom Nodes

1. Extend `TextNode`, `ElementNode` or `DecoratorNode`. The constructor must
   work with no arguments.
2. Implement `$config()` with `this.config('type', {extends: BaseNode, json:
   schema})`, where `schema` is built with `nodeSchema<YourNode>()({...})` as
   a module-scope `const` above the class. Written inline in `$config()`, it
   makes TypeScript skip checking the class without a diagnostic. Declare
   every property inherent to the node in it, and each one stored verbatim in
   a field with `withField(stringValue(), {field: '__name'})`. Initialize that
   field in the class (`__name: string = '';`) so it is an own property of a
   fresh node. Use `withAccessors` only where a property is not a plain field.
3. Do not hand-write `clone`, `importJSON`, `exportJSON` or `updateFromJSON`:
   `$config` derives them from the schema and carries every `withField`
   property across a clone. A field missing from the schema is lost at the
   next clone; declare it rather than writing `afterCloneFrom`. Ad-hoc data
   not inherent to the node type belongs in NodeState (`createState`), which
   clones on its own. Write `afterCloneFrom` only for storage neither covers,
   such as an accessor property whose value is not one field (one that is can
   name it: `setter: {field: '__ids', method: 'setIDs'}` in `MarkNode`). Call
   `super.afterCloneFrom(prevNode)` first and copy every field of the class,
   schema fields included: Lexical does not add to a class's own
   `afterCloneFrom`.
4. Implement `createDOM()` and `updateDOM()` (and `decorate()` for a
   `DecoratorNode`). Keep `exportDOM()` on the class when the default export
   is not enough.
5. For HTML import, prefer `defineImportRule` rules registered by the
   extension that provides the node: list `CoreImportExtension` and
   `configExtension(DOMImportExtension, {rules: [...]})` in its `dependencies`
   (see `ListExtension` and `ListImportRules` in `@lexical/list`). The rules
   apply only where the editor routes HTML through the pipeline; see
   `packages/lexical-website/docs/serialization/dom-import.md`. `importDOM()`,
   which that page calls legacy, is not deprecated yet, but will be.
6. Register with an extension (`nodes: () => [YourNode]`) or editor config.
7. Export a `$createYourNode()` factory built on `$create(YourNode)` and the
   node's setters, and a `$isYourNode()` guard.

The schema reference is
`packages/lexical-website/docs/serialization/serialization.md`; the cloning
rules are in `packages/lexical-website/docs/concepts/node-cloning.md`.

## Shadow DOM and iframe realm safety

An editor's root can live in a Shadow DOM or an `<iframe>`, and the editor
takes its `window` and `document` from `rootElement.ownerDocument`, so code
using the global `window` or `document` silently reads the wrong realm across
a frame boundary. Shadow DOM also retargets selection and focus reads to the
shadow host, hiding the real nodes. Use the helpers exported from `lexical`:

| Instead of | Use | Why |
| --- | --- | --- |
| `window` | `element.ownerDocument.defaultView` or `getDefaultView(element)` (@internal) | Returns the window that owns the element |
| `window.getSelection()` | `getDOMSelection(rootElement.ownerDocument.defaultView)` | Reads selection from the correct window |
| `selection.getRangeAt(0)` | `getDOMSelectionRange(selection, rootElement)` | Unwraps retargeted shadow-DOM selection |
| `document` in `createDOM`/`updateDOM`/`exportDOM` | `$getDocument()` | Returns the document that owns the editor root (falls back to `globalThis.document`) |
| `document` elsewhere | `getRootOwnerDocument(rootElement)` or `element.ownerDocument` | Returns the document that owns a specific element |
| `document.activeElement` | `getActiveElement(element)` / `getActiveElementDeep(document)` | Walks through shadow roots to find the real focused element |
| `event.target` | `getComposedEventTarget(event)` | Returns the un-retargeted target for composed events |
| `element.parentElement` | `getParentElement(element)` | Crosses shadow boundaries correctly |
| `selection.anchorNode` / `focusNode` | `getDOMSelectionPoints(selection, rootElement)` | Returns un-retargeted boundary points |

ESLint enforces the globals rows in library sources: `no-restricted-syntax`
catches every `document.*` and `window.*` member access, and
`@lexical/no-document-in-dom-methods` (autofix) rewrites `document.*` in
`createDOM`/`updateDOM`/`exportDOM` to `$getDocument().*`. Lint cannot see
the other rows (properties of local variables), so check them yourself and in
review. Details: `packages/lexical-website/docs/concepts/shadow-dom.md`.

## Build and Imports

### Build System

- Rollup bundles through `scripts/build.mjs`, in development, production and
  www (Meta internal) modes. Package logic is in
  `scripts/shared/packagesManager.mjs`.
- TypeScript compiles to ESM for npm (`dist/*.js` in the `"type": "module"`
  packages) and to CommonJS for www only (`--www`). CommonJS consumers load
  the ESM through `require(esm)`, so the fork modules must stay free of
  top-level await.

### Extension source imports

Import from the `@lexical/extension` barrel across package boundaries; within
`packages/lexical-extension`, use relative imports and re-exports. Do not
rewrite these source imports to `@lexical/extension/*` by hand: ESLint
enforces the convention, and `@lexical/compiler`'s `subpathImports` pass
rewrites them in every published build, www included. Public sibling entries
stay external so shared modules such as signals keep one instance. Helpers
with one owning entry live under `src/internal` and are bundled into it,
without new public subpaths. Downstream users may import the barrel or the
public subpaths.

### Tree-shaking annotations

Module-scope calls to the side-effect-free factories (`defineExtension`,
`configExtension`, `safeCast`, `createCommand`, `createState`,
`defineImportRule`, etc.) need `/* @__PURE__ */` so bundlers can drop unused
definitions. **Do not write those annotations by hand**: `@lexical/compiler`
(`packages/lexical-compiler`) injects them, as a Rollup plugin in
`scripts/build.mjs` for the published bundles and as a Vite plugin in
`scripts/vite/lexicalMonorepoPlugin.ts` for everything built from source.
Consumers who compile Lexical from its `source` export condition add the
same package to their build. A hand-written annotation on such a call is a
lint error (`@lexical/internal/no-pure-annotation`) that `pnpm run lint:fix`
removes; annotations on anything else (a third-party factory, a call inside a
function body) are left alone.

- A new factory of this kind gets `@__NO_SIDE_EFFECTS__` on its definition,
  which covers calls in its own package; add its name to
  `PURE_FACTORY_FUNCTIONS` in
  `packages/lexical-compiler/src/passes/pureAnnotations.mjs` for code that
  imports it by package name. An object whose methods only build values (like
  `@lexical/html`'s `sel`) is marked `@lexical-pure-namespace` instead.
- A factory whose body is a trivial expression of its arguments (`safeCast`,
  `defineExtension`, `configExtension`) is also marked `@lexical-inline
  <form>` and listed in that file's `INLINE_FACTORIES`; the build replaces its
  calls with the expression. **The build reproduces the body of a marked
  function**, so keep it trivial: the compiler's unit tests fail if the
  emitted form and the real function drift apart.
- The build runs with `strict`, which fails on a call inside one of these
  definitions that nothing has shown to be side-effect free, since it pins the
  definition into every bundle importing the module. Make the call lazy (a
  `nodes: () => [...]` callback is not evaluated at module scope) or declare
  the callee side-effect free. A third-party factory that cannot be declared
  is annotated by hand at the call site.
- Other module-scope statements pin a module too. esbuild and webpack keep a
  property read (`navigator.userAgent`, `Date.now`, `SomeExtension.name`), a
  call or `new` not known to be pure (`new RegExp(...)`, `Object.freeze(...)`,
  `[...].join(',')`), an array or object spread, an `in` test, a `try`, a
  mutation (`table.push(...)`, `Klass.static = ...`), a class with a computed
  member (write `declare` on `[SOME_SYMBOL]?: number`) and an IIFE, with
  everything they reference. One `LexicalEditor.version = ...` after the class
  kept nearly all of `lexical` in a bundle that imported only `createCommand`
  (#9120). Move such work into a function declared `@__NO_SIDE_EFFECTS__` and
  call it at module scope; annotate a builtin or third-party call by hand
  (`/* @__PURE__ */ forwardRef(...)`).
- `scripts/__tests__/unit/treeShakingSource.test.ts` (sources, in
  `test-unit`) and `scripts/__tests__/integration/tree-shaking.test.mjs`
  (published builds) bundle a bare `import 'pkg'` of every entry with esbuild
  and require that nothing is retained. A failure prints the retained code;
  its first statement is usually the culprit.

## Testing Strategy

- **Every fix has a test that fails without it.** Confirm by running it on
  `main` or with the fix reverted. Drive the production path (the real
  command, extension or input), not a copy of its logic, and assert the exact
  result (node types and JSON, selection keys and offsets), not only that
  nothing throws or the text matches. Build test editors with
  `buildEditorFromExtensions` (or `LexicalExtensionComposer` /
  `LexicalExtensionEditorComposer` in React).
- **Unit tests** (Vitest): `packages/**/__tests__/unit/**/*.test.{ts,tsx}`.
  Add `// @vitest-environment node` after the copyright header when a test
  only uses editor state, headless behavior or pure utilities. DOM tests run
  in jsdom with each file's window and module graph isolated, which
  platform-mocked tests rely on. Compiler tests run in `scripts-unit`, in
  plain Node workers, because native build tools are not VM-realm-safe.
  Parse HTML with `DOMParser` and use iframes for separate-window tests;
  construct `JSDOM` directly only for Node fixtures or CSSOM behavior jsdom's
  `DOMParser` lacks.
- **Browser tests** (Vitest browser mode, Playwright):
  `packages/**/__tests__/browser/**/*.test.{ts,tsx}`, for behavior that needs
  a real layout or selection engine, instead of stubbing what jsdom lacks in
  `vitest.setup.mts` (`Range.getBoundingClientRect`, the Selection API).
  `VITEST_BROWSER` (comma-separated, default `chromium`) picks the browsers;
  run all three before claiming cross-browser results, and never skip an
  engine to pass. **Do not use `using` or `Disposable` in browser tests or
  any browser-facing code**: WebKit/Safari throws a `SyntaxError` on it. Clean
  up with `onTestFinished(() => editor.dispose())`; `using` is fine in unit
  tests.
- **Size tests**: `packages/**/__tests__/size/**/*.test.ts`, the `unit-size`
  project (in `test-unit`, not the watch script). They run in `forks`, on a
  child process's main thread, whose argument limit (roughly 100,000 to
  125,000 on Node, depending on stack depth) is the one production code runs
  under; a worker thread allows 4x that. Put a test here when it needs a
  document past that limit (spreading content into a call's arguments throws
  only there). One case per file, so the files run in parallel.
- **E2E tests** (Playwright):
  `packages/lexical-playground/__tests__/e2e/**/*.spec.{ts,mjs}`. They need
  the playground dev server; debug with `pnpm run debug-test-e2e-chromium`.

## Commits and Pull Requests

Write every commit message, including one-line fixes, in the shape of
`.github/pull_request_template.md`, so any commit can seed a pull request
unchanged. Read the template rather than working from memory, treat its HTML
comments as instructions rather than text to copy, and drop sections that do
not apply instead of leaving empty headings.

- **Subject:** `[Affected Packages] PR Type: title`, where the packages are
  the directory names under `packages/` that the diff touches and the type is
  Breaking change / Refactor / Feature / Bug Fix / Documentation Update /
  Chore. Test-only and tooling changes are `Chore`.
- **`## Description`:** the current behavior and what this change makes it
  do. Add `Closes #<issue>` only for a real issue number; otherwise drop the
  line.
- **`## Test plan`**, with `### Before` and `### After`: real commands and
  output, as in [Before you submit](#before-you-submit). Do not describe
  output; paste it. Name any platform or browser in the matrix you could not
  exercise under `### After`.

### Changesets

A user-facing change (a published package's behavior, API, types or shipped
Flow types) needs a changeset in `.changeset/`, from `pnpm run changeset:new`
or by hand (format in `.changeset/README.md`). The changeset file is the
record, so the commit's `## Changeset` section is optional. Tests, website,
playground, examples and tooling need none.

- Frontmatter lists each affected npm package with `patch`, or `minor` for
  `[breaking]`, never `major`. The body starts `[category] one-line summary`
  with category `breaking`, `deprecation`, `feature`, `fix`, `perf`, `docs`
  or `chore`, and no PR number. No Markdown headings in the body.
- `[breaking]` needs `Migration:` and `Detect:` (usually just the affected
  symbol, import or CSS class); add `Codemod:` when useful. A type signature
  change that can stop existing call sites compiling (overloads, generics,
  branded or narrowed types, calls relying on an inferred type argument) is
  `[breaking]` even when it only deprecates; its `Detect:` names those call
  shapes and its `Migration:` the replacement (see "Type signature changes"
  in `.changeset/README.md`).
- `[deprecation]` needs `Replacement:` and `Removal:` (`v0.NN`,
  `no earlier than v0.NN`, or `not scheduled`).
- A non-breaking change to observable output or behavior gets a `Verify:`
  paragraph saying what to test (it renders under "Behavior changes"); add
  one when reviewing such a fix without it.
- Add a `PR: #123` line only when the changeset lands in a different pull
  request than the change. Validate with `pnpm run check-changesets`.

### Commit and PR Hygiene for Agents

This is an open source project: never put agent-session URLs or other
private or team-internal links in commit messages, PR titles or PR bodies.
They are private to whoever ran the session and meaningless or misleading to
everyone else. Co-authorship attribution (`Co-Authored-By:`) is fine. The
checked-in `.claude/settings.json` turns session links off for Claude Code
(`attribution.sessionUrl: false`); other agents follow this rule as written.

## Searching and refactoring

Prefer **ast-grep** over line-oriented regex (`grep`, `sed`) for structural
matches and rewrites (imports, call sites, JSX, type annotations). Regexes
miss multi-line forms (a symbol on its own line in a multi-line
`import { ... }`) and match too much (`IS_APPLE` inside `IS_APPLE_WEBKIT`).
It is not a dependency, so run it through npx; the binary is `ast-grep`, not
the shadow-utils `sg` that may be on `PATH`:

```sh
# Every import from '@lexical/utils' (ts and tsx are separate grammars, so
# pass -l for each; add --json=compact to post-process)
npx --package @ast-grep/cli ast-grep run \
  -p "import { \$\$\$NAMES } from '@lexical/utils'" -l ts packages
```

Metavariables (`$NAME`, `$$$LIST`) capture nodes for reports or `--rewrite`,
for precise changes across many files (such as moving symbols that
`@lexical/utils` only re-exports back to a direct `lexical` import).

## Editing these guides

- **What belongs here:** a rule for a mistake that has actually been made
  (in a pull request, review or issue), written so it applies beyond that one
  case. A multi-step procedure belongs in a skill. Do not repeat what a tool
  already says when it fails (a lint message, a type error, a test's output).
- **Size:** this file stays within 30,324 bytes (about 7,581 tokens at 4
  bytes a token), and the guides on the path from here to any nested
  `AGENTS.md` stay within 32 KiB together, counting a blank-line separator
  between files. `scripts/__tests__/unit/agentInstructionsBudget.test.ts`
  enforces both in `pnpm run test-unit`. To add a rule, cut or move another;
  do not raise the limits.
- **Nested guides** add only the rules for their directory, link back to this
  file, and sit beside a `CLAUDE.md` that contains only `@AGENTS.md`.
