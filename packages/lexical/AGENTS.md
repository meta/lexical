# Lexical core

Read this with the [root guide](../../AGENTS.md). Check the public export in
[src/index.ts](src/index.ts), its callers in sibling packages and the matching
Flow declaration before changing a type or default.

## Updates and selection

Trace reads and writes through [updates](../lexical-website/docs/concepts/updates.mdx)
and [editor state](../lexical-website/docs/concepts/editor-state.md). Check
which state the caller needs before forcing a commit:

- `editor.update(fn)` mutates the pending state. Updates can batch. Transforms
  and command handlers already run in an update. Guard transforms so they
  settle. Avoid nested updates and never force a commit inside an update.
- `editor.read('pending', fn)` reads pending changes if any, otherwise current
  state. `editor.read('latest', fn)` reads the last commit without flushing.
  Prefer it to `editor.getEditorState().read(fn)` for new code.
- `editor.read(fn)` or `editor.read('force-commit', fn)` flushes first. Don't
  update inside a read. Test both selection directions: the anchor can be
  the end of the range.

## Built-in nodes

For [node properties](../lexical-website/docs/concepts/nodes.mdx), check the
[cloning rules](../lexical-website/docs/concepts/node-cloning.md) before
adding an override. A custom `afterCloneFrom` replaces the synthesized one:
call `super` first and copy every field of this class, even schema fields.
Use [NodeState](../lexical-website/docs/concepts/node-state.md) for ad hoc data.

Exercise a second update, a JSON round trip and older saved input. For DOM
changes, check both [HTML import paths](../lexical-website/docs/serialization/dom-import.md)
where supported. Run `pnpm run test-unit packages/lexical/` from the root;
use browser tests for native selection, geometry and input.
