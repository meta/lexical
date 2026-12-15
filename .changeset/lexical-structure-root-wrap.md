---
'lexical': patch
---

[perf] The node structure normalization (`NodeStructureExtension`, and `@lexical/y`, which registers it) no longer checks every top-level block in every update: a character typed after a local edit costs the same in a document of any length. The first key after a collaborator's change, a state set whole, or an update without transforms still checks every top-level block once
