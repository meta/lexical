# Lexical Agent Guide

The person opening the PR is responsible for the whole change, including
agent-written code, tests and claims about what passed.

## Before you edit

Read [CONTRIBUTING.md](CONTRIBUTING.md), the [PR template](.github/pull_request_template.md)
and any nested `AGENTS.md` that applies. Check `git status` for work that isn't
yours. Find the public entry point, its callers and the nearest tests.

1. **What happens to an app that upgrades and changes nothing?** Preserve its
   defaults, even if the request doesn't mention compatibility. Make new
   behavior opt-in: add an option that's off by default or a separate extension
   the app must install. Test both an unchanged caller and one that opts in.
   A bug fix that restores the existing contract should fix it by default,
   not require a flag. If unsure which this is, check the docs, tests and
   callers before changing what existing users get.
2. **Where does it belong?** Extend the owning package's extension or
   [define a new one](#extensions-and-react). React can use it directly.
   Do not add a parallel legacy React plugin, even for a demo. Keep existing
   plugins working.
3. **What test would catch the mistake?** For a fix, run a new regression test
   **before changing the implementation**. Assert the observable result, not
   just that the code ran or didn't throw. Confirm the failure is the bug and
   save the command and output for `### Before`. If the fix is already written,
   run the test with just the fix removed, keeping unrelated work intact.

Keep searches and scratch work in your checkout. Use a fresh, private directory
for logs and fixtures, never shared temporary filenames or another session's
files. Clean up only files and processes you created.

## Before you submit

1. Check [API and serialization compatibility](#public-apis-types-and-saved-content).
   Update docs and both type systems for API changes. Add a [changeset](#changesets)
   for each user-facing change.
2. Get **independent review of agent-written changes in a fresh session**.
   Give the reviewer the request and the diff, not the author's conclusions.
   Verify each finding against the source or a reproduction before reporting
   it. Resolve confirmed issues and review the resulting diff yourself.
3. Finish all edits, code generation and auto-fixes **before** final checks.
   Run ESLint fixes, then Prettier, on the files you changed. Inspect the
   result, including staged and untracked files. **Never stage or commit
   `scripts/error-codes/codes.json`**. Restore any changes your build made to
   that file to the `main` version before staging; protect unrelated edits.
4. Run the [applicable checks](#checks-and-commands) on the final diff, including
   the same regression test, the affected suites and `pnpm run ci-check`.
   Check `git diff --check` and `git diff --cached --check`. If a fix, formatter
   or commit hook changes the diff, rerun the affected checks and refresh the
   output. Report what failed or couldn't run and why.

### Every commit and PR

Read [.github/pull_request_template.md](.github/pull_request_template.md) and
use its shape for **every commit message**, even a one-line fix, as well as the
PR. Follow its comments; omit comments, placeholders and inapplicable sections.

- **Subject:** `[Affected Packages] PR Type: title`. Use one bracket per
  affected directory under `packages/`, e.g. `[lexical][lexical-react]`, or
  `[*]` for repo-wide work. Types: Breaking change, Refactor, Feature, Bug Fix,
  Documentation Update, Chore. Tests alone and tooling are Chore.
- **`## Description`**: current behavior and what changes. Include `Closes #123`
  only for a real issue. `## Changeset` is optional; the file is the record.
- **`## Test plan`**: under `### Before` paste the command and actual failure
  (including the relevant assertion); under `### After` paste the command and
  actual passing output from the final change. Use verbatim excerpts, not a
  summary, reconstructed output or an earlier run. For changes without a
  failing test, show the real before/after evidence instead. Include screenshots
  or recordings where useful. Under `### After` name any untested platform,
  browser or skipped check and the reason. Never claim a check you didn't run.

Keep commit messages, PR titles and bodies public: no session URLs or private
links. Co-author trailers are fine. Keep session URL attribution off as in
[the checked-in settings](.claude/settings.json), regardless of agent.

## Checks and commands

Run from the repo root after `pnpm install`. Start with a test file or path
filter, then widen coverage. Combine rows when the change crosses boundaries.
`pnpm run ci-check` runs TypeScript (including tests, scripts, devtools and
website projects), Flow, Prettier, ESLint and changeset validation, **not the
test suites**.

| Change | Start with | Also check |
| --- | --- | --- |
| Editor behavior, nodes or serialization | `pnpm run test-unit` with a file or package path, e.g. `pnpm run test-unit packages/lexical-list/` | Old inputs, round trips, later edits and large inputs |
| Browser selection, layout, focus or events | `pnpm run test-browser` with the test path | Affected engines, iframe and shadow root where relevant |
| Playground interaction or collaboration | Start the matching server below, then run the corresponding E2E command | Other affected browsers and collaboration modes |
| Public API, export or type | `pnpm run tsc` and `pnpm run flow` | `pnpm run build-types` for emitted declarations; old callers and updated examples |
| Module-scope code, factories or entry points | `pnpm run test-unit treeShakingSource.test.ts` | `pnpm run test-integration tree-shaking.test.mjs` for release bundles. Setup builds missing packages but can reuse stale tarballs in `npm/` |
| Scripts or compiler | `pnpm exec vitest run --project scripts-unit` with a file filter | `pnpm run tsc-scripts` for script sources and compiler passes, not script unit tests |
| Website or docs | `pnpm run start:website` (Docusaurus, port 3001) | Run and type-check changed examples against current exports; `pnpm run build-docs` for a site build |
| Changeset | `pnpm run check-changesets` | `pnpm run changelog` to preview the entries |
| `AGENTS.md` | `pnpm run test-unit agentInstructions.test.ts` | Read the full instruction path for conflicts |

### Test runners and servers

- `pnpm run test-unit` runs Vitest `unit`, `unit-size` and `scripts-unit`.
  `pnpm run test-unit-watch` omits `unit-size`. `pnpm run debug-test-unit`
  starts Vitest with the debugger paused; pass `--project unit` and a file to
  focus it. `pnpm run tsc-test` type-checks package tests.
- `pnpm run test-browser` and `pnpm run test-browser-watch` run Vitest in real
  browsers via Playwright. The default is Chromium. Set
  `VITEST_BROWSER=chromium,firefox,webkit` for all three.
- For Playwright E2E, keep `pnpm run dev` (playground only, port 3000) or
  `pnpm run start` (playground plus `pnpm run collab`, `@lexical/yjs` v1/v2,
  port 1234) running. In a second terminal run `pnpm run test-e2e-chromium`,
  `pnpm run test-e2e-firefox` or `pnpm run test-e2e-webkit`. Use
  `pnpm run debug-test-e2e-chromium` for headed debugging. For v1 or v2 use
  `pnpm run test-e2e-collab-chromium` or `pnpm run test-e2e-collab-v2-chromium`.
- For experimental `@lexical/y`, `pnpm run start:y` starts the playground and
  `pnpm run collab:y` (Yjs 14, port 1235). Open `?isCollab=true&useCollabY=true`
  or run `pnpm run test-e2e-collab-y-chromium` for `Collaboration.spec.mjs` and
  `CollabY*.spec.mjs`.

### Formatting, types and builds

- `pnpm exec eslint --fix <files>` then `pnpm exec prettier --write <files>`
  limit writes to the paths supplied. `pnpm run lint:fix` and
  `pnpm run prettier:fix` write repo-wide. `pnpm run lint` and
  `pnpm run prettier` only check. The [pre-commit hook](.husky/pre-commit)
  runs [automatic fixes](.lintstagedrc.mjs) on staged files.
- `pnpm run flow` is a foreground full check, not a reused server. `pnpm run tsc`
  checks TypeScript. `pnpm run build-types` emits and validates declarations.
- `pnpm run build` builds development packages. `pnpm run build-prod` cleans
  and builds production packages. `pnpm run build-release` makes a production
  release build and minifies errors with existing codes. `LEXICAL_EXTRACT_CODES=true`
  also assigns new codes; leave it unset for contributions.

## Choosing a test

Put the test beside the affected package's tests. Exercise the public path the
user takes. A useful assertion distinguishes a correct fix from a plausible
wrong one: check the resulting selection as well as the text, for example.

- **Unit** (`__tests__/unit/**/*.test.{ts,tsx}`): for editor state, headless
  code and pure utilities put `// @vitest-environment node` after the copyright
  header. DOM tests default to jsdom. Use `DOMParser` for HTML and iframes for
  other windows; construct JSDOM directly only for Node fixtures or missing
  CSSOM behavior. Preserve file isolation for platform mocks: Node 24.9+ uses
  `vmThreads` with separate windows and module graphs, older Node uses forks
  for jsdom's `require(esm)` dependencies. Compiler tests run with scripts in
  ordinary Node workers because native build tools aren't VM-realm-safe.
- **Size** (`__tests__/size/**/*.test.ts`): never spread an unbounded document
  into function arguments. Exercise inputs beyond the argument limit in an
  isolated fork on the main thread (roughly 100k to 125k arguments depending
  on stack depth; workers can take about four times that). One case per file
  lets the project run them in parallel.
- **Browser** (`__tests__/browser/**/*.test.{ts,tsx}`): use a real layout or
  selection engine instead of stubbing missing jsdom behavior. Build editors
  with extensions. Clean up with `onTestFinished(() => editor.dispose())`.
  Don't use `using`, `Disposable` or `Symbol.dispose` in browser tests or
  browser-facing code: WebKit/Safari can't run it. `using` is fine in Node
  and jsdom tests.
- **E2E** (`packages/lexical-playground/__tests__/e2e/**/*.spec.{ts,mjs}`):
  drive the running playground for end-to-end behavior.

## Public APIs, types and saved content

Keep changes backwards compatible. Assume external callers rely on current
signatures, return types and behavior even when no such caller is in this repo.

- Never remove or rename an export, type or `$` function in place. Add the new
  API alongside the old one or use optional parameters. Deprecate the old API
  first, keep it working and document the replacement. Unavoidable breaks
  require a minor release and a `[breaking]` [changeset](#changesets).
- Preserve `EditorState` and node JSON formats. Test that older documents
  still deserialize, not just that the new writer and reader agree.
- Update TypeScript source, public exports, the corresponding shipped
  `packages/*/flow/*.js.flow` declarations (including subpaths) and docs
  together. A passing TypeScript check doesn't update Flow. Use node guards
  rather than casts or suppressions. Put types in TypeScript, not JSDoc:
  `@param name - description` and `@returns description`, without `{type}` or
  `[optional]`.
- Keep the statement below `$FlowExpectedError` or `$FlowFixMe` on **one line,
  at most 80 characters**. Local Prettier ignores `.js.flow` but the
  [www sync](scripts/www/transformFlowFileContents.mjs) formats it. Wrapping
  moves the error off the line the suppression covers.

### Changesets

A change to published behavior, API, types (including Flow) or shipped docs
needs a file in `.changeset/`. Tests, website, playground, examples and tooling
alone don't. Use `pnpm run changeset:new -- --category fix --packages @lexical/list --summary "..."`
with the actual category, npm names and summary, or follow the
[changeset format](.changeset/README.md) by hand.

List every affected npm package in frontmatter with `patch`, except `minor`
for `[breaking]`, never `major`. Start the body with `[category] one-line summary`
for someone upgrading. Categories: `breaking`, `deprecation`, `feature`, `fix`,
`perf`, `docs`, `chore`. No Markdown headings or PR number. Only if the entry
lands separately, add `PR: #123` under the summary.

- **Observable non-breaking change** (including a fix): add `Verify:` saying
  what output or behavior to check. Add it in review if missing.
- **Breaking:** `Detect:` names affected symbols, imports, CSS classes or call
  shapes; `Migration:` gives replacements. Add `Codemod:` when useful. A
  signature change that can break type checking is breaking even if meant as
  a deprecation. Check overload order, generics, branded or narrowed types and
  inferred arguments. Identify calls that stop compiling and quote the error.
- **Deprecation:** include `Replacement:` and `Removal:` (version,
  `no earlier than v0.NN` or `not scheduled`). If also breaking, write a
  separate breaking entry and include `Detect:` in both.

## Extensions and React

Choose the extension set when creating the editor with
`buildEditorFromExtensions`. Use `defineExtension` for the feature,
`configExtension` for overrides, `nodes: () => [...]` for nodes and `register`
for behavior. Return the unregister function; combine several with
`mergeRegister`. See [ListExtension](packages/lexical-list/src/LexicalListExtension.ts)
for a configurable transform that's off by default.

For runtime toggles, build output with `namedSignals(config)` and use `effect`
in `register` to subscribe and return cleanup as signals change. A separately
installed extension can default its `disabled` config and output signal to
`false`: installing it is the opt-in. Within an existing extension, default
the new option to the old behavior instead.

In new React code, tests and examples use `LexicalExtensionComposer` with a
stable extension, not deprecated `LexicalComposer`. If you own the editor,
use `LexicalExtensionEditorComposer` with `ReactProviderExtension` and
`ReactExtension` installed and dispose it yourself. For UI, see
[React extension decorators and output components](packages/lexical-website/docs/extensions/react.md).
Check examples against current signatures and required props, not an older
plugin example.

## Editor state and updates

`createEditor()` manages a node tree and selection in `EditorState`. Updates
work on a pending copy; synchronous updates can batch. Transforms run before
reconciliation commits the next immutable state. Use `$` functions and access
nodes only **synchronously** in a read, update, transform or command handler.
After an `await`, enter a new context.

| Intent | Use |
| --- | --- |
| Mutate pending state, before transforms and reconciliation | `editor.update(fn)` |
| Inspect pending state without flushing, or current state if none | `editor.read('pending', fn)` |
| Read the latest committed state without flushing | `editor.read('latest', fn)`; prefer this to `editor.getEditorState().read(fn)` |
| Flush pending updates first, then read | `editor.read(fn)` or `editor.read('force-commit', fn)` |

Don't update inside a read or force a commit inside an update. Nested updates
are possible but strongly discouraged. Keep runtime-only keys, not node
references, across updates. Resolve the key again in context and handle a
missing node. Node versions share the key; read via `getLatest()` and write
via `getWritable()` so mutations clone rather than change a frozen snapshot.

- Create commands with `createCommand()`, send them with
  `editor.dispatchCommand(command, payload)` and register with
  `editor.registerCommand(command, handler, priority)`. Return `true` only
  when handled: it stops propagation to remaining handlers.
- `editor.registerNodeTransform(NodeClass, transform)` runs on dirty nodes of
  that type. Guard mutations so transforms settle. Transforms and command
  handlers already run in an update. Clean up `editor.register*` subscriptions.
- A range's anchor need not be its start. Test both directions when an
  operation should give the same result over the same content.

## Custom nodes

1. Extend `TextNode`, `ElementNode` or `DecoratorNode`. Make construction with
   no arguments work. In `$config()` return
   `this.config('type', {extends: BaseNode, json: schema})`. Define
   `const schema = nodeSchema<YourNode>()({...})` **above the class** at
   module scope. Inlining it in `$config()` can silently disable TypeScript
   checking of the class.
2. Declare every inherent property in the [schema](packages/lexical-website/docs/serialization/serialization.md).
   For a verbatim field use `withField(stringValue(), {field: '__name'})` and
   initialize it as an own property (`__name: string = '';`). Use
   `withAccessors` only when not a plain field. Ad hoc data belongs in
   NodeState (`createState`), which clones automatically.
3. Let `$config` derive `clone`, `importJSON`, `exportJSON` and `updateFromJSON`.
   A field omitted from the schema can disappear on the next writable clone.
   Test a **later update**, not just creation. For a built-in schema change,
   regenerate specialized implementations with `pnpm run generate-node-json`.
4. Override [afterCloneFrom](packages/lexical-website/docs/concepts/node-cloning.md)
   only for storage neither schema nor NodeState covers. An accessor backed by
   one field can name it (`setter: {field: '__ids', method: 'setIDs'}` in
   `MarkNode`). An override must call `super.afterCloneFrom(prevNode)` first
   and copy **every** field of the class, including schema fields. Lexical
   doesn't augment a class's own override.
5. Implement `createDOM()` and `updateDOM()`, plus `decorate()` for a
   `DecoratorNode`. Keep `exportDOM()` on the class if the default isn't enough.
   For [HTML import](packages/lexical-website/docs/serialization/dom-import.md)
   prefer `defineImportRule` rules in the providing extension's dependencies:
   `CoreImportExtension` and `configExtension(DOMImportExtension, {rules})`.
   See [ListImportRules](packages/lexical-list/src/ListImportExtension.ts).
   These only apply to editors routing HTML through that pipeline. `importDOM()`
   is legacy, with deprecation planned but not yet in effect.
6. Register via `nodes: () => [YourNode]` in an extension or via editor config.
   Export `$createYourNode()` using `$create(YourNode)` and setters, and a
   `$isYourNode()` guard.

## Shadow DOM and iframe realm safety

Use the editor root's document and window, including for event listeners and
portals. The globals can belong to another frame. Shadow DOM can retarget
selection, focus and events to the host. Review local variables too: lint
catches `window.*` and `document.*` in library sources and can fix document
access in DOM methods, but not every retargeted read.

| Instead of | Use |
| --- | --- |
| `window` | `element.ownerDocument.defaultView` or core's internal `getDefaultView(element)` |
| `document` in `createDOM`, `updateDOM`, `exportDOM` | `$getDocument()` (falls back to `globalThis.document`) |
| `document` elsewhere | `getRootOwnerDocument(rootElement)` or `element.ownerDocument` |
| `event.target` | `getComposedEventTarget(event)` for composed events |
| `instanceof Node` against the global constructor | `isDOMNode(value)` |
| `element.parentElement` | `getParentElement(element)` |
| `document.activeElement` | `getActiveElement(element)` or `getActiveElementDeep(element.ownerDocument)` |
| `window.getSelection()` | `getDOMSelection(rootElement.ownerDocument.defaultView)` |
| `selection.getRangeAt(0)` | `getDOMSelectionRange(selection, rootElement)` |
| `selection.anchorNode` / `focusNode` and offsets | `getDOMSelectionPoints(selection, rootElement)` |

See [Shadow DOM and iframes](packages/lexical-website/docs/concepts/shadow-dom.md)
for the platform behavior and helpers from `lexical`.

## Dependencies and imports

Resolve **one copy of `lexical` and each `@lexical/*` package per app**.
Module-local active state, class checks and command identity don't survive a
second copy. Separate apps can coexist on a page; exchange only serialized
data, never editors, nodes, states, selections or commands.

- Use `workspace:*` for siblings here; publishing pins exact matching versions.
  Outside this repo libraries use `peerDependencies` plus `devDependencies`,
  never `dependencies`. Apps (including `examples/` and the playground) depend
  directly on Lexical. Keep [one Lexical per app](packages/lexical-website/docs/concepts/one-lexical-per-app.md)
  in sync with this rule.
- Import `@lexical/extension` through its barrel across packages and use
  relative imports and re-exports inside `packages/lexical-extension`. Don't
  rewrite source to public subpaths. The compiler's `subpathImports` pass does
  that for published builds including www. Public sibling entries stay external
  so signals share one instance. Put single-entry helpers in `src/internal`
  to bundle them privately. Consumers may use the barrel or public subpaths.
- Prefer **ast-grep** for structural searches and refactors (imports, calls,
  JSX, types). Run separately with `-l ts` and `-l tsx`. `$NAME` captures one
  node, `$$$LIST` a sequence; use `--rewrite` to replace matches. Use the
  `ast-grep` binary, not `sg`:

  ```sh
  npx --package @ast-grep/cli ast-grep run \
    -p "import { \$\$\$NAMES } from '@lexical/utils'" -l ts packages
  ```

## Tree shaking and builds

A bare import should retain nothing. The [source test](scripts/__tests__/unit/treeShakingSource.test.ts)
checks individual modules and the [integration test](scripts/__tests__/integration/tree-shaking.test.mjs)
checks published builds with esbuild. Inspect the first retained statement.
A single eager read can keep everything it references.

- Avoid module-scope property reads (`SomeExtension.name`), unmarked calls or
  `new`, array/object spreads, `in`, `try`, mutations, computed class members
  (use `declare` for type-only fields) and IIFEs. Make work lazy, e.g.
  `nodes: () => [MyNode]`, or put pure initialization in a function declared
  `@__NO_SIDE_EFFECTS__` and call it at module scope.
- **Don't hand-write `/* @__PURE__ */` on Lexical factory calls** such as
  `defineExtension`, `configExtension`, `safeCast`, `createCommand`, `createState`
  and `defineImportRule`. `@lexical/compiler` annotates or inlines module-scope
  calls in Rollup and [Vite](scripts/vite/lexicalMonorepoPlugin.ts). Consumers
  compiling the `source` export can use the same compiler. `pnpm run lint:fix`
  removes redundant annotations. The pass doesn't annotate calls inside
  function bodies. For a genuinely pure builtin or third-party factory the
  compiler can't mark, annotate the call by hand, e.g. `/* @__PURE__ */ forwardRef(...)`.
- For a new pure factory, mark the definition `@__NO_SIDE_EFFECTS__` for local
  calls and add its name to `PURE_FACTORY_FUNCTIONS` in the
  [compiler pass](packages/lexical-compiler/src/passes/pureAnnotations.mjs)
  for package imports. Use `@lexical-pure-namespace` for an object of pure
  builders such as `sel`. Strict builds check nested calls too: defer unknown
  calls or establish their purity. Don't mark side effects as pure.
- For trivial expressions over arguments only, `@lexical-inline <form>` and
  `INLINE_FACTORIES` must agree. The build reproduces the body; compiler tests
  compare the emitted expression with the real return value.

[Rollup](scripts/build.mjs) emits ESM in `dist/*.js` for npm. CommonJS users
load it via `require(esm)`, so keep fork modules free of top-level await. Only
www (`--www`) gets CommonJS output. Package discovery and metadata live in
[packagesManager](scripts/shared/packagesManager.mjs).

## Maintaining this guide

Add a rule for an observed mistake. Put procedures in a skill. Don't repeat
feedback a tool already gives. Link to details rather than expanding the root.
Keep `CLAUDE.md` pointing here. The [budget test](scripts/__tests__/unit/agentInstructions.test.ts)
allows 30,324 UTF-8 bytes at the root (about 7,581 tokens at four bytes each)
and 32 KiB per root-to-directory path, counting each `AGENTS.md` once with
`\n\n` between guides.
