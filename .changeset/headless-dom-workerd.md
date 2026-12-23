---
'@lexical/headless': patch
---

[feature] Support Cloudflare Workers in `withDOM` from `@lexical/headless/dom`

`withDOM` now creates its happy-dom window, and the windows of child frames such as an iframe with `srcdoc`, without a `node:vm` context, which workerd does not implement. The `./dom` export adds a `workerd` condition so Workers bundlers select the happy-dom build instead of the browser build; it needs Node.js compatibility, which is on by default from compatibility date 2026-08-04. `withDOM` also deletes the globals it set that did not exist before, instead of leaving them behind as `undefined`.

Verify: the window passed to a `withDOM` callback now shares the host's JavaScript built-ins (`window.Array === Array`); code that relied on them being separate copies should be checked. Worker bundles that import `@lexical/headless/dom` now include happy-dom instead of the browser build, so a Worker with a compatibility date before 2026-08-04 must add the `nodejs_compat` flag or it no longer bundles.
