---
'lexical': patch
---

[fix] A NodeState key named like an `Object.prototype` property (`toString`, `constructor`, `hasOwnProperty`) reads its default until it is set, instead of the inherited function, on a node that holds other unknown NodeState

Verify: a `createState('toString', …)` read on a node imported from JSON with other NodeState keys returns the state's default.
