---
'lexical': patch
---

[fix] The Flow declaration of `DecoratorNode` is covariant in its type parameter, as TypeScript measures it, so a `DecoratorNode<React.Node>` is accepted where a `DecoratorNode<unknown>` is expected
