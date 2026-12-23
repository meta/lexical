# Lexical Agent Guide

The person opening the PR is responsible for the whole change, including
agent-written code, tests and claims about what passed.

## Before you edit

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [PR template](.github/pull_request_template.md).
Check `git status`, callers and tests. Before editing or reviewing, read each
applicable `AGENTS.md` down the path, even if not auto-loaded:
[core](packages/lexical/AGENTS.md), [React](packages/lexical-react/AGENTS.md),
[website](packages/lexical-website/AGENTS.md), [Y](packages/lexical-y/AGENTS.md).

1. **What happens to an app that upgrades and changes nothing?** Preserve its
   defaults, even if the request doesn't mention compatibility. Make new
   behavior opt-in: add an option that's off by default or a separate extension
   the app must install. Don't add an option or code path if an existing one
   fits: each needs tests and support. Test both an unchanged caller and one
   that opts in.
   Fix a broken contract by default. Check docs, tests and callers for that
   contract: a report that calls the old behavior a bug isn't enough. If
   intent is unclear, preserve the default and flag the decision for review.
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

1. Check [compatibility](#public-apis-types-and-saved-content), update docs
   and both type systems for API changes, and add a [changeset](#changesets)
   for each user-facing change.
2. Get independent review in a fresh session with just the request and diff.
   Verify findings, fix confirmed issues and review the final diff yourself.
3. Finish generation, then ESLint fixes and Prettier. Inspect staged and
   untracked files. **Never stage or commit `scripts/error-codes/codes.json`.**
   Undo only your build's edits to it before staging.
4. Rerun the regression test, affected suites and `pnpm run ci-check` on
   the final diff. Check `git diff --check` and `git diff --cached --check`.
   Refresh evidence after any fix, formatting or hook edits.

### Every commit and PR

Read the [pull request workflow](.agents/skills/pull-requests/SKILL.md) before
writing **any commit or PR**. Follow the template: `[Affected Packages] PR Type: title`,
`## Description`, `## Test plan`, `### Before` and `### After`. Paste actual
commands and verbatim output from the relevant runs. Report skipped checks
and why. Keep everything public: no private links or agent session URLs.

## Checks and commands

Run from the root after `pnpm install`. Start narrow. `pnpm run ci-check`
checks types, exports, formatting, lint and changesets, **not tests**.

| Change | Start with | Also check |
| --- | --- | --- |
| Editor state, nodes or serialization | `pnpm run test-unit` with a file or package path | Older input, round trips, later edits and large inputs |
| Browser layout, selection, focus or events | `pnpm run test-browser` with the test path | Affected engines, shadow roots and iframes |
| Playground or collaboration | [Testing workflow](.agents/skills/testing/SKILL.md) for the server and Playwright commands | Other affected browsers and collaboration modes |
| Public API, export or type | `pnpm run tsc` and `pnpm run flow` | `pnpm run check-public-exports`, `pnpm run build-types`, callers and examples |
| Module scope, factories or exports | [Tree shaking](#tree-shaking-and-builds) | Source and release bundles |
| Scripts or compiler | `pnpm exec vitest run --project scripts-unit` with a filter | `pnpm run tsc-scripts` for script sources, not script unit tests |
| Docs or examples | [Website guide](packages/lexical-website/AGENTS.md) | Type-check and run examples against current exports |
| Changeset | `pnpm run check-changesets` | `pnpm run changelog` for the preview |
| Instructions | `pnpm run test-unit agentInstructions.test.ts` | Read each affected path and check links |

## Choosing a test

Read the [testing workflow](.agents/skills/testing/SKILL.md) before choosing
or running a suite. Use a real browser, not jsdom, for geometry, selection or
input. In browser code and tests avoid `using`, `Disposable` and `Symbol.dispose`
for WebKit. Use `onTestFinished(() => editor.dispose())` in browser tests.

## Public APIs, types and saved content

Assume external callers rely on current signatures, return types and behavior.
Never remove or rename exports, types or `$` functions in place. Add an API
alongside the old one or use optional parameters. Deprecate the old API first,
keep it working and document the replacement. Preserve `EditorState` and node
JSON formats. Test older documents, not just a new writer and reader together.

Update TypeScript, exports, shipped `packages/*/flow/*.js.flow` declarations
(including subpaths) and docs together. Use node guards over casts. Put types
in TypeScript, not JSDoc: `@param name - description` and `@returns description`.
Keep the statement below `$FlowExpectedError` or `$FlowFixMe` on **one line,
at most 80 characters**. Local Prettier ignores `.js.flow`; the
[www sync](scripts/www/transformFlowFileContents.mjs) formats it and wrapping
moves the error off the suppressed line.

### Changesets

Read the [changeset workflow](.agents/skills/changesets/SKILL.md) for published
behavior, API, types or shipped docs. Name every affected package. Use `patch`
unless `[breaking]` (`minor`, with `Migration:` and `Detect:`). Add `Verify:`
for observable fixes. Tests, website, playground, examples and tooling alone
need none. A signature that breaks existing calls is breaking, even if the
intent is deprecation.

## Extensions and React

[Define the extension](packages/lexical-website/docs/extensions/defining-extensions.md)
in its owning package. Use `buildEditorFromExtensions`, `configExtension`
for overrides, `nodes: () => [...]` for nodes and `register` for behavior.
Return cleanup with `mergeRegister`. See [ListExtension](packages/lexical-list/src/LexicalListExtension.ts)
for an off-by-default transform and [signals](packages/lexical-website/docs/extensions/signals.md)
for runtime toggles.
For new React code, tests and examples use `LexicalExtensionComposer` with a
stable extension. Check [editor ownership](packages/lexical-react/AGENTS.md).

## Editor state and updates

Use `$` functions and nodes only **synchronously** in a read, update, transform
or command handler. Re-enter after `await`. Keep keys, not nodes, across
updates. Resolve them again, handle missing nodes, read via `getLatest()` and
write via `getWritable()`. See [core read modes](packages/lexical/AGENTS.md#updates-and-selection)
before flushing an update. Guard [transforms](packages/lexical-website/docs/concepts/transforms.md)
so they settle. Clean up subscriptions and return `true` from a
[command handler](packages/lexical-website/docs/concepts/commands.md) only
when handled: it stops propagation.

## Custom nodes

Declare plain fields with `withField` in a module-scope
[schema](packages/lexical-website/docs/serialization/serialization.md).
Test a later edit: a clone can drop undeclared fields.

For a built-in schema change, regenerate with `pnpm run generate-node-json`.
See [node creation and cloning](packages/lexical/AGENTS.md#built-in-nodes).

## Shadow DOM and iframe realm safety

Use the editor root's document and window for listeners, selection and
portals. Use `$getDocument()` in node DOM methods, `getRootOwnerDocument`
or `element.ownerDocument` elsewhere, and `ownerDocument.defaultView` for
the window. Use `isDOMNode`, not the global `instanceof Node`.

Read the [Shadow DOM helper table](packages/lexical-website/docs/concepts/shadow-dom.md).
Lint misses local variables. Check `getComposedEventTarget`, `getParentElement`,
`getActiveElement` or `getActiveElementDeep` and `getDOMSelection` plus the
range and point helpers instead of raw reads. Test the affected realms.

## Dependencies and imports

Resolve [one copy per app](packages/lexical-website/docs/concepts/one-lexical-per-app.md)
of `lexical` and each `@lexical/*` package. Separate apps can exchange
serialized data, not nodes, editors, states, selections or commands. Use
`workspace:*` here; external libraries use `peerDependencies` plus
`devDependencies`, apps depend directly. Import `@lexical/extension` through
its barrel across packages and relatively inside it. Let the compiler rewrite
public subpaths. For structural searches and refactors prefer `ast-grep`
(not `sg`), separately with `-l ts` and `-l tsx`.

## Tree shaking and builds

Before changing module scope, factories, exports or bundles, read the
[tree-shaking workflow](.agents/skills/tree-shaking/SKILL.md). A bare import
must retain nothing. Don't hand-write purity annotations on Lexical factories.

## Maintaining this guide

Start with a reproduced mistake. Prefer a safer API, type, lint rule or CI
check, then a doc comment or example. Keep local conventions in the nearest
package guide and workflows in skills. Only cross-package decisions belong
here. Replace text rather than raising the budget. Keep `CLAUDE.md` pointing
at the adjacent guide. The [budget test](scripts/__tests__/unit/agentInstructions.test.ts)
allows 10,000 root bytes with LF and 32 KiB per path with actual line endings.
