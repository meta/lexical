---
name: custom-nodes
description: Use when creating, changing or reviewing a Lexical node class, including its $config, schema, NodeState, cloning, JSON serialization, DOM rendering, HTML import or export, or registration.
---

# Custom nodes

1. Extend `TextNode`, `ElementNode` or `DecoratorNode`. Make construction with
   no arguments work. In `$config()` return
   `this.config('type', {extends: BaseNode, json: schema})`. Define
   `const schema = nodeSchema<YourNode>()({...})` **above the class** at
   module scope. Inlining it in `$config()` can silently disable TypeScript
   checking of the class.
2. Declare every inherent property in the [schema](../../../packages/lexical-website/docs/serialization/serialization.md).
   For a verbatim field use `withField(stringValue(), {field: '__name'})` and
   initialize it as an own property (`__name: string = '';`). Use
   `withAccessors` only when not a plain field. Ad hoc data belongs in
   NodeState (`createState`), which clones automatically.
3. Let `$config` derive `clone`, `importJSON`, `exportJSON` and `updateFromJSON`.
   A field omitted from the schema can disappear on the next writable clone.
   Test a **later update**, not just creation. For a built-in schema change,
   regenerate specialized implementations with `pnpm run generate-node-json`.
4. Override [afterCloneFrom](../../../packages/lexical-website/docs/concepts/node-cloning.md)
   only for storage neither schema nor NodeState covers. An accessor backed by
   one field can name it (`setter: {field: '__ids', method: 'setIDs'}` in
   `MarkNode`). An override must call `super.afterCloneFrom(prevNode)` first
   and copy **every** field of the class, including schema fields. Lexical
   doesn't augment a class's own override.
5. Implement `createDOM()` and `updateDOM()`, plus `decorate()` for a
   `DecoratorNode`. Keep `exportDOM()` on the class if the default isn't enough.
   For [HTML import](../../../packages/lexical-website/docs/serialization/dom-import.md)
   prefer `defineImportRule` rules in the providing extension's dependencies:
   `CoreImportExtension` and `configExtension(DOMImportExtension, {rules})`.
   See [ListImportRules](../../../packages/lexical-list/src/ListImportExtension.ts).
   These only apply to editors routing HTML through that pipeline. `importDOM()`
   is legacy, with deprecation planned but not yet in effect.
6. Register via `nodes: () => [YourNode]` in an extension or via editor config.
   Export `$createYourNode()` using `$create(YourNode)` and setters, and a
   `$isYourNode()` guard.

## The task is complete when

- [ ] The editor can create the registered node through its factory and the
      guard recognizes it.
- [ ] Tests show that a later edit preserves the node's other properties,
      saved values round-trip through JSON and older JSON still loads.
- [ ] Tests cover any changed rendering or HTML conversion through the path
      the editor uses.
