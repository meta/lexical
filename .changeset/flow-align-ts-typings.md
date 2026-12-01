---
'@lexical/a11y': minor
'@lexical/clipboard': minor
'@lexical/code-core': minor
'@lexical/code-prism': minor
'@lexical/devtools-core': minor
'@lexical/dragon': minor
'@lexical/eslint-plugin': minor
'@lexical/extension': minor
'@lexical/hashtag': minor
'@lexical/headless': minor
'@lexical/history': minor
'@lexical/html': minor
'@lexical/markdown': minor
'@lexical/offset': minor
'@lexical/overflow': minor
'@lexical/plain-text': minor
---

[breaking] The Flow declarations of these packages now declare exactly what their TypeScript declarations do

Every export the TypeScript declarations have is now declared in Flow with the same type, and Flow-only exports are removed. Runtime behavior is unchanged.

Detect: Flow errors where code relied on a Flow declaration that differed from the TypeScript one, in particular imports of `Token` from `@lexical/code-prism`, which TypeScript does not export from the package.

Migration: write such code against the TypeScript types. Replace `Token` from `@lexical/code-prism` with the `Token` type of `prismjs`.
