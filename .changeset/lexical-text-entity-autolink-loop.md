---
'lexical': patch
'@lexical/text': patch
---

[fix] `registerLexicalTextEntity` no longer loops ("One or more transforms are endlessly triggering additional transforms") when a token or segmented text entity is edited or loaded next to `AutoLinkExtension` or other transforms that recreate adjacent node keys

`INTERNAL_getTransformPass` exposes the active `$applyAllTransforms` run and pass counter from `lexical` so `registerLexicalTextEntity` bounds repeated entity demotions per transform run and pass even when surrounding nodes receive new keys on each pass.

Verify: register a token or segmented text entity alongside `AutoLinkExtension`, edit inside an auto-linked URL or load a stored document with a token entity adjacent to formatted URL text, and verify that updates settle without throwing.
