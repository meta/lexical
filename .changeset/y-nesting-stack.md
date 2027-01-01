---
'@lexical/y': patch
---

[fix] Read and write documents that nest as deep as before list items could hold blocks

Reading and writing a container take stack for each container it is inside of, and the support for list items that hold blocks made each level take more: on Node's main thread, a document of nested quotes failed to open at about 600 levels instead of about 680 (`Maximum call stack size exceeded`, the editor read only), and to be written at once at about 500 instead of about 540. Documents now open to more than 700 levels and are written at once to more than 530.
