---
'lexical': patch
---

[perf] The node structure normalization (`NodeStructureExtension`, and `@lexical/y`, which registers it) no longer checks every top-level block in every update: a character typed after a local edit costs the same in a document of any length. The first key after a collaborator's change, a state set or restored whole, or an update without transforms still checks every top-level block once, and so does each key of a composition (IME input, and mobile keyboards that compose words), since core gives the node being composed no transforms
