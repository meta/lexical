---
'@lexical/code-prism': patch
---

[fix] Code blocks keep their Prism highlighting in production builds that tree-shake with `moduleSideEffects: false`

Verify: build an app that uses `@lexical/code-prism` with `treeshake.moduleSideEffects: false` (Vite/Rolldown) and open a code block; the block highlights with its language grammar instead of rendering unhighlighted.
