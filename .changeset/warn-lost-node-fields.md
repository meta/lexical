---
'lexical': patch
---

[feature] Warn in development when an edit resets a node field that nothing copies

A `$config()` node with a field that isn't in its schema lost the field's value on the node's next edit, with no error. Development builds now log one `console.warn` per class that names the field and says how to fix it. Classes that write their own `clone` or `afterCloneFrom` are not checked. Neither is a field whose name doesn't start with `__`, which suits a cache that should reset on every edit. Production behavior doesn't change.

Verify: tests that fail on an unexpected `console.warn`. A new warning there names a field that was already being reset.
