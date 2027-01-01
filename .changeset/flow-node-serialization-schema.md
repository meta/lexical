---
'lexical': minor
'@lexical/mark': minor
---

[breaking] The Flow declarations of `NodeSerializationSchema`, `StaticNodeConfigValue.json`, `ParagraphNode.$config()` and `MarkNode.$config()` now match their TypeScript declarations

`NodeSerializationSchema<N, In>` is now generic and keyed by `unique symbol`s, and `lexical` exports the `StaticNodeTypeAccessor` and `StaticNodeConfigAccessor` types. Like `Klass`, the `unique symbol` declarations parse only with `experimental.tslib_syntax=true`.

Detect: Flow subclasses of `ParagraphNode` or `MarkNode` that override `$config()` with a `BaseStaticNodeConfig` return type (`incompatible-type` on `$config`), and Flow code that assigns a `NodeSerializationSchema` to an exact object type such as `{readonly meta: NodeSchemaMeta}` (`incompatible-exact`).

Migration: annotate the `$config()` override with the type its `this.config(...)` call returns, as TypeScript infers it: `BaseStaticNodeConfig` intersected with the node's `StaticNodeTypeAccessor` and `StaticNodeConfigAccessor`. Read a `NodeSerializationSchema` through its fields instead of as an exact object.
