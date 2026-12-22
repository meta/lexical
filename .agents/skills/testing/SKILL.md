---
name: testing
description: Use when choosing a test tier, writing a regression test or running Lexical unit, browser, size, playground or collaboration suites.
---

# Verify a Lexical change

Run commands from the repo root after `pnpm install`. Start with the smallest
test that demonstrates the reported problem. For a bug fix, save the failure
before fixing it. After all edits, rerun the same command and the affected
suites. Confirm the filter actually selected the new test.

## Choose the tier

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

## Runners and servers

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

## The task is complete when

- The assertion distinguishes the fix from the broken behavior. For a regression,
  it fails for the intended reason without the fix and passes with it.
- The checks cover the affected environments. For a [test plan](../pull-requests/SKILL.md),
  quote the actual command that produced each excerpt, including filters.
  Don't pair a full-suite command with a count from a subset. Report any
  skipped checks and the reason. Stop only servers you started.
