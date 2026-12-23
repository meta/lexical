---
'@lexical/y': patch
---

[fix] A value's `UNSYNCED_VALUE_WARNING` is reported only by the binding, or headless call, that read or wrote that value

A NodeState value or a node property that is not plain JSON was noted once per process and then reported by every binding in the process, so after one document wrote such a value, every later `seedYState`, `readYState`, `editYState` or editor binding in that process reported the same warning, for documents that hold no such value. The warning now goes only to the binding whose own read, write or seed met the value (a headless call's `onWarn` and `warnings` included), once per binding and property. `NESTED_FALLBACK_WARNING`, which is about a class, is unchanged: every binding whose editor registers the class reports it once.

Verify: an `onWarn` that counts `UNSYNCED_VALUE_WARNING` across documents in one process (a server seeding or reading many rooms) now sees it only for the documents that hold the value; one that relied on seeing it from any binding, once per process, must listen to the binding of the document that holds the value.
