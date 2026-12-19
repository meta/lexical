---
'lexical': minor
'@lexical/table': minor
---

[breaking] The Flow declarations of `UpdateListenerPayload`, `LexicalNode.afterCloneFrom()` and `getTableObserverFromTableElement()` now match their TypeScript declarations

`UpdateListenerPayload` has TypeScript's `mutatedNodes: null | MutatedNodes` field and is inexact, as a TypeScript interface is; `afterCloneFrom(prevNode: this)` replaces `afterCloneFrom(prevNode: any)`; and `getTableObserverFromTableElement` takes an `HTMLTableElementWithWithTableSelectionState`.

Detect: Flow code that builds an `UpdateListenerPayload` without `mutatedNodes` (`incompatible-type`: property `mutatedNodes` is missing); calls of `afterCloneFrom` with a node whose type is not the receiver's own, such as `super.afterCloneFrom(prevNode)` in an override typed `afterCloneFrom(prevNode: MyNode)` (`incompatible-type`); and calls of `getTableObserverFromTableElement` with an `HTMLElement` that is not known to be an `HTMLTableElement` (`incompatible-type`).

Migration: include `mutatedNodes` (`null` when there are none) in a hand-built payload; type an `afterCloneFrom` override's parameter as `this`, as the TypeScript declarations do, with `// $FlowFixMe[incompatible-variance]` on it because Flow does not accept `this` in a parameter; and narrow the element with `instanceof HTMLTableElement` before passing it to `getTableObserverFromTableElement`.
