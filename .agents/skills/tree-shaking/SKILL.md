---
name: tree-shaking
description: Use when adding or changing module-scope code, factories, package exports, compiler purity annotations or build output, or debugging retained code in a Lexical bundle.
---

# Check what a bare import retains

From the repository root, run `pnpm run test-unit treeShakingSource.test.ts`
first. Reproduce a failure with the smallest affected entry point before
changing its initialization.

A bare import should retain nothing. The [source test](../../../scripts/__tests__/unit/treeShakingSource.test.ts)
checks individual modules and the [integration test](../../../scripts/__tests__/integration/tree-shaking.test.mjs)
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
  calls in Rollup and [Vite](../../../scripts/vite/lexicalMonorepoPlugin.ts). Consumers
  compiling the `source` export can use the same compiler. `pnpm run lint:fix`
  removes redundant annotations. The pass doesn't annotate calls inside
  function bodies. For a genuinely pure builtin or third-party factory the
  compiler can't mark, annotate the call by hand, e.g. `/* @__PURE__ */ forwardRef(...)`.
- For a new pure factory, mark the definition `@__NO_SIDE_EFFECTS__` for local
  calls and add its name to `PURE_FACTORY_FUNCTIONS` in the
  [compiler pass](../../../packages/lexical-compiler/src/passes/pureAnnotations.mjs)
  for package imports. Use `@lexical-pure-namespace` for an object of pure
  builders such as `sel`. Strict builds check nested calls too: defer unknown
  calls or establish their purity. Don't mark side effects as pure.
- For trivial expressions over arguments only, `@lexical-inline <form>` and
  `INLINE_FACTORIES` must agree. The build reproduces the body; compiler tests
  compare the emitted expression with the real return value.

[Rollup](../../../scripts/build.mjs) emits ESM in `dist/*.js` for npm. CommonJS users
load it via `require(esm)`, so keep fork modules free of top-level await. Only
www (`--www`) gets CommonJS output. Package discovery and metadata live in
[packagesManager](../../../scripts/shared/packagesManager.mjs).

## Check the published entry point

`pnpm run build` builds development packages. `pnpm run build-prod` cleans
  and builds production packages. `pnpm run build-release` makes a production
  release build and minifies errors with existing codes. `LEXICAL_EXTRACT_CODES=true`
  also assigns new codes; leave it unset for contributions.

Across package boundaries, keep public sibling entries external so shared
signals have one identity. Put private single-entry helpers in `src/internal`.
The compiler's `subpathImports` pass rewrites `@lexical/extension` imports for
published builds, including www. Don't rewrite source imports by hand.

## The task is complete when

- Rebuild `dist/` with `pnpm run build-release` before checking the bundles.
  [Integration setup](../../../scripts/__tests__/integration/setup.mjs) can
  skip building when tarballs already exist in `npm/`. The test reads the
  actual entry points in `dist/`, not the tarballs.
- The source test and `pnpm run test-integration tree-shaking.test.mjs` pass.
  A bare import retains nothing except for documented side-effect entries.
- For compiler changes, `pnpm exec vitest run --project scripts-unit` covers
  the transformation. Check that the emitted expression and factory agree.
