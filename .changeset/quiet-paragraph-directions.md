---
'lexical': patch
---

[perf] Skip redundant direction attribute writes when reconciling unchanged blocks

Verify: Restoring editor state without changing a block's direction does not
mutate its `dir` attribute. Real direction changes still update the DOM.
