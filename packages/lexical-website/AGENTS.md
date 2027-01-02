# Documentation site

Read the [root guide](../../AGENTS.md). lexical.dev is built by
[`lexical-website-astro`](../lexical-website-astro/README.md), from the
guides, images and components in this folder. The Docusaurus site here is no
longer published, but CI still builds it. Run the commands here from the
repository root. Use `pnpm run start:website` for a local preview on port
3001. Check examples against this checkout's exports and signatures.

## Edit the source, not the build

- For a guide, edit `docs/`. For generated API pages, edit the public type
  or its doc comment in the owning package. Keep the old URL working if
  a page moves. Check incoming links and the sidebar.
- For code from a runnable example, edit its source and import a named
  [example region](plugins/example-source/README.md) into MDX. Don't paste
  a second copy. A short alternative snippet can stay in MDX. Run and
  type-check changed examples in their own project. For a TypeScript or
  JavaScript fence, run `pnpm run check-doc-examples`.
- For changes to Markdown export or example rendering, check the generated
  text as well as the page. Don't commit generated site output.

## Verify

Run `pnpm run ci-check` before generating bundles. For the production site,
run `pnpm run build-docs`, then
`pnpm -C packages/lexical-website-astro run test-site`, which checks the
links within the site and tries the pages in Playwright's Chromium.

Until the Docusaurus site is deleted, CI builds it too. Link to an export the
way both understand, as `/docs/api/modules/lexical#createeditor`. After a
change to links, MDX or an embedded example, also run
`pnpm -C packages/lexical-website run build` and its `test-examples`, which
uses Playwright's Chromium or the one at `PLAYWRIGHT_CHROMIUM_PATH`.
Check altered links, headings and rendered code in the preview.
