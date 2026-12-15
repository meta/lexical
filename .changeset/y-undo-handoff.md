---
'@lexical/y': patch
---

[feature] Hand a binding's undo history to the next binding on the same document and root: `binding.detachUndo()` returns a handle that `new YBinding(editor, doc, {..., undo: {adopt: handle}})` adopts, so an editor bound again to a live document (switching tabs) keeps its undo and redo

The format items the history's steps read stay kept from garbage collection until a binding adopts it, so a collaborator's change made in between does not alter what an undo does. Each step keeps its selection across the handoff. Until a binding adopts it the history captures nothing, also a write with an origin the app added to the `UndoManager`, and `detachUndo()` tells the binding's editor it has nothing to undo or redo. A handle is adopted once; `handle.dispose()` releases a history nothing will adopt. `YCollabExtension` now also removes its `CAN_UNDO_COMMAND` / `CAN_REDO_COMMAND` listeners from the binding's `UndoManager` when it stops.

Verify: an editor that unmounts and binds a new editor to the same document with `undo: {adopt}` undoes the previous editor's steps; without it, undo starts empty as before.

`YCollabBinding.history` (from `createYBinding` or `yCollab`) is now null while the binding has not started or has stopped, as well as after `detachUndo()`: before, a view read once stayed cached after `dispose()`. A view read earlier reads `canUndo` and `canRedo` false from then on, does nothing, and tells its subscribers once. Verify: code that reads `collab.history` after `collab.dispose()` (in a cleanup, say) handles null.
