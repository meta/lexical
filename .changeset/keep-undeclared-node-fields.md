---
'lexical': minor
---

[breaking] Keep plain values in the fields of a node that its `$config()` schema doesn't declare

A `$config()` node with a `__` field that isn't in its schema lost the field's value on the node's next edit. The next version of the node, and a copy made with `$copyNode`, now keep a string, number, boolean or other plain value. So does a node without `$config()` whose `clone` Lexical supplies. An array or another object still resets, as does a field that a new node of the class doesn't have, and development builds log one `console.warn` per class that says how to keep it. A kept value is still not in the node's JSON: development builds log one `console.warn` per class when they export a node with a value in such a field. Classes that write their own `clone` or `afterCloneFrom` still copy their own fields.

Migration: move a plain value that has to reset on every edit, such as a cached count, to a `WeakMap` keyed by the node. If it describes an array or object in another undeclared field, such as its length, declare both in the schema with `withField`. Nothing else has to change.

Detect: a node class with a `__` field that has a plain default, is not named in the class's `json` schema, and is read as if every edit resets it. The class has no `clone` or `afterCloneFrom` of its own.

Codemod: none, since only the class's author knows which fields have to reset.

Verify: such nodes after two edits. Also tests that fail on an unexpected `console.warn`: a new warning there names a field that was already being lost.
