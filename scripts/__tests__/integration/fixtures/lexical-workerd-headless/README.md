# lexical-workerd-headless

Integration fixture that bundles `withDOM` from `@lexical/headless/dom` into a
Cloudflare Worker and runs it in [workerd](https://github.com/cloudflare/workerd)
through [Miniflare](https://developers.cloudflare.com/workers/testing/miniflare/).

`bundle.mjs` resolves packages with the conditions wrangler uses (`workerd`,
`worker`, `browser`), which must select the happy-dom build rather than the
browser build, and `verify-worker.mjs` imports and exports HTML in workerd,
which has no `node:vm` contexts for a happy-dom `Window`.

Run from the monorepo root with the other integration fixtures:

```
pnpm run test-integration
```
