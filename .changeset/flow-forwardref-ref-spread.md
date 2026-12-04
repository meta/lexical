---
'@lexical/devtools-core': patch
'@lexical/react': patch
---

[fix] The Flow declarations of `ContentEditable`, `ContentEditableElement` and `TreeView` accept a `ref` again

Verify: in a Flow project, `<ContentEditable ref={divRef} />` type-checks without a suppression, while an unknown prop and a `placeholder` without a matching `aria-placeholder` are still rejected.
