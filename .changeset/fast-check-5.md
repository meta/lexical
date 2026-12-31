---
'@lexical/fast-check': patch
---

[fix] `nodeArbitrary` works with fast-check 5

The `fast-check` peer range already admitted version 5, but `nodeArbitrary`
threw `TypeError: fc.sample(...).some is not a function` there for a node
with a schema that declares its own `accepts` predicate, because `fc.sample`
returns a promise from version 5 on. It no longer samples while it builds the
arbitrary, and works with fast-check 4 and 5.

A predicate that accepts none, or almost none, of the values its metadata
generates is now reported while values are drawn, not when `nodeArbitrary` is
called.

Verify: with fast-check 5, `await` every `fc.assert` and `fc.sample`. A failing
property that is not awaited is an unhandled rejection, not a failed test.
