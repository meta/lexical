---
'@lexical/code-prism': patch
---

[fix] Code blocks keep their Prism highlighting in production builds that tree-shake with `moduleSideEffects: false`

Verify: build an app that uses `@lexical/code-prism` with `treeshake.moduleSideEffects: false` (Vite/Rolldown) and open a code block; the block highlights with the core grammars (JavaScript, CSS, markup, C-like) instead of rendering unhighlighted. Go and Diff highlight too, because the published build bundles their grammars. The other component grammars (Python, TypeScript, and the rest) still need the app to exempt `prismjs` from `moduleSideEffects: false`.
