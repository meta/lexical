/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/*
 * The gate on blocks in list items (see HeadHolder.ts): until a document is
 * marked with allowListItemBlocks__EXPERIMENTAL, a client stores no new
 * block after a head holder's head, because clients without
 * `ListItemBlocksExtension` flatten blocks inside a list item. A transform
 * on each head holder class handles a block added to an item there as an
 * item that holds inline content handles one (NodeStructureExtension's rule
 * for `ListItemNode`): a plain paragraph right after the item's text joins
 * it as a new line, and any other block moves out of the list, after the
 * item (and after every list that holds it, the lists split there). Blocks
 * the item already holds in the document (another client wrote them), or
 * held before the update, are left where they are. A flat line that could
 * no longer be stored as one (the block before it is gone, or it has fields
 * of its own) is handled as a new block, so the document never gets one.
 *
 * A join is stored in place: the bindings replace the removed block with
 * the new line break in the holder's shared type (v1:
 * CollabElementNode.$joinLinesInPlace; v2's children diff does it as is),
 * so the joined line's text is not copied. A peer's concurrent typing in it
 * is kept where it was typed, and two clients that both remove the block
 * keep the line once (with two line breaks before it).
 *
 * Unsafe under a concurrent edit of that line: the lift copies the line's
 * text (Yjs has no move), so what a peer types in it at the same moment is
 * lost in v2 (and left behind in the item as a line of its own in v1). It
 * takes an unmarked document holding text after a block in an item (a
 * shape only clients without the extension write) and a concurrent edit of
 * that line by any client; the clients always converge.
 *
 * The transform runs in the update that adds the block, before it is
 * synced, so the document never holds it; an update applied from the
 * document skips transforms, so opening a document writes nothing.
 *
 * Lifetime: creating a binding registers it with its editor's gate;
 * destroyBinding__EXPERIMENTAL (or v1's binding.root.destroy) removes it, and
 * registerBinding__EXPERIMENTAL registers it again (the collaboration
 * plugins call it when they mount). Every sync call registers it again too,
 * but only after the update that runs it.
 * The transforms stay registered on the editor, but act only while the
 * editor has a live binding.
 */

import type {AnyBinding} from './Bindings';

import {
  $copyNode,
  $createLineBreakNode,
  $getEditor,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  type ElementNode,
  getDeclaredNodeStructure,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {XmlElement} from 'yjs';

import {isBindingV1} from './Bindings';
import {CollabElementNode} from './CollabElementNode';
import {
  $isHeadTypeNode,
  $isPlainLine,
  areListItemBlocksAllowed__EXPERIMENTAL,
  getHeadRule,
  type HeadRule,
  isUnlessOnlyType,
} from './HeadHolder';

interface EditorGate {
  // The live bindings of the editor, in the order they were registered.
  readonly bindings: AnyBinding[];
  /** Whether a class of the editor declares a head (else nothing is gated). */
  hasHeads: boolean;
}

// One transform per head holder class and editor, registered with the
// editor's first binding. It acts only while the editor has a live binding:
// bindings leave the list when they are destroyed (destroyBinding__EXPERIMENTAL,
// or v1's binding.root.destroy), so an editor used without collaboration
// afterwards keeps blocks in its items.
const editorGates = new WeakMap<LexicalEditor, EditorGate>();

/**
 * Register `binding` with the gate on blocks in list items of its editor:
 * idempotent, and repeated after destroyBinding__EXPERIMENTAL if the binding
 * is synced again. The first registration for an editor registers the gate's
 * transforms; registering marks the editor's items dirty, and the gate
 * leaves alone every block an item already held, so it rewrites nothing.
 */
export function registerListItemBlocksGate(binding: AnyBinding): void {
  const editor = binding.editor;
  let gate = editorGates.get(editor);
  if (gate === undefined) {
    gate = {bindings: [], hasHeads: false};
    editorGates.set(editor, gate);
    const $gate = (holder: LexicalNode | null) => {
      if (!$isElementNode(holder)) {
        return;
      }
      const current = $getGateBinding(editor, holder);
      const rule =
        current === null ? null : getHeadRule(current, holder.getType());
      if (current !== null && rule !== null) {
        $gateBlocks(current, holder, rule);
      }
    };
    const headClasses = new Set<Klass<LexicalNode>>();
    editor._nodes.forEach(({klass}) => {
      const {head} = getDeclaredNodeStructure(klass);
      if (head === undefined) {
        return;
      }
      editor.registerNodeTransform(klass, $gate);
      gate!.hasHeads = true;
      const headInfo = editor._nodes.get(head.klass.getType());
      if (headInfo !== undefined) {
        headClasses.add(headInfo.klass);
      }
    });
    // A change to a line alone (its fields) does not run its holder's
    // transform.
    headClasses.forEach(klass =>
      editor.registerNodeTransform(klass, node => $gate(node.getParent())),
    );
  }
  // An editor without a head declaration keeps no binding alive here.
  if (gate.hasHeads && !gate.bindings.includes(binding)) {
    gate.bindings.push(binding);
  }
}

/** Remove `binding` from the gate on blocks in list items of its editor. */
export function unregisterListItemBlocksGate(binding: AnyBinding): void {
  const gate = editorGates.get(binding.editor);
  if (gate !== undefined) {
    const index = gate.bindings.indexOf(binding);
    if (index !== -1) {
      gate.bindings.splice(index, 1);
    }
  }
}

/**
 * The live binding that decides for `holder`: the one that maps it (a
 * second binding of the editor that never synced, as React's StrictMode
 * builds, maps nothing), else the last one registered. Null when the editor
 * has no live binding.
 */
function $getGateBinding(
  editor: LexicalEditor,
  holder: LexicalNode,
): AnyBinding | null {
  const gate = editorGates.get(editor);
  if (gate === undefined || gate.bindings.length === 0) {
    return null;
  }
  const key = holder.getKey();
  for (let i = gate.bindings.length - 1; i >= 0; i--) {
    const binding = gate.bindings[i];
    const maps = isBindingV1(binding)
      ? binding.collabNodeMap.has(key)
      : binding.mapping.getSharedType(holder) !== undefined;
    if (maps) {
      return binding;
    }
  }
  return gate.bindings[gate.bindings.length - 1];
}

function getRootSharedType(binding: AnyBinding) {
  return isBindingV1(binding) ? binding.root.getSharedType() : binding.root;
}

/**
 * How the document stores `child` of `holder`: as a block of its own, as a
 * flat line (inline content in the holder's shared type, see HeadHolder.ts),
 * or not at all.
 */
function getStoredAs(
  binding: AnyBinding,
  holder: ElementNode,
  child: LexicalNode,
): 'block' | 'flat' | null {
  if (isBindingV1(binding)) {
    const holderCollab = binding.collabNodeMap.get(holder.getKey());
    const childCollab = binding.collabNodeMap.get(child.getKey());
    if (
      holderCollab instanceof CollabElementNode &&
      childCollab !== undefined &&
      childCollab._parent === holderCollab &&
      holderCollab._children.includes(childCollab)
    ) {
      return childCollab instanceof CollabElementNode && childCollab._flat
        ? 'flat'
        : 'block';
    }
    return null;
  }
  const holderType = binding.mapping.getSharedType(holder);
  if (holderType === undefined) {
    return null;
  }
  const childType = binding.mapping.getSharedType(child);
  if (childType instanceof XmlElement && childType.parent === holderType) {
    return 'block';
  }
  return childType === undefined && binding.mapping.isFlat(child.getKey())
    ? 'flat'
    : null;
}

/** Whether `child` was a child of `holder` before this update. */
function $wasChildOf(holder: ElementNode, child: LexicalNode): boolean {
  const prev = $getEditor().getEditorState()._nodeMap.get(child.getKey());
  return prev !== undefined && prev.__parent === holder.getKey();
}

function $gateBlocks(
  binding: AnyBinding,
  holder: ElementNode,
  rule: HeadRule,
): void {
  if (
    holder.getChildrenSize() < 2 ||
    areListItemBlocksAllowed__EXPERIMENTAL(getRootSharedType(binding))
  ) {
    return;
  }
  const children = holder.getChildren();
  const head = $isHeadTypeNode(children[0], rule) ? children[0] : null;
  let joinTo: ElementNode | null = head;
  // Whether the last child kept is stored as a block: a flat line is stored
  // only after one (two flat lines would read back as one).
  let afterBlock =
    head === null || getStoredAs(binding, holder, head) === 'block';
  let lifted: LexicalNode | null = null;
  for (const child of children) {
    if (child === head) {
      continue;
    }
    const storedAs = getStoredAs(binding, holder, child);
    if (storedAs === 'flat') {
      if (afterBlock && $isPlainLine(child as ElementNode)) {
        // Still a line of the item's text.
        afterBlock = false;
        joinTo = null;
        continue;
      }
      // A line that can no longer be stored as one (the block before it is
      // gone, or it has fields of its own) would be stored as a block: it is
      // handled as a new one.
    } else if (
      isUnlessOnlyType(binding, rule, child.getType()) ||
      storedAs === 'block' ||
      $wasChildOf(holder, child)
    ) {
      // A nested list (an item holds it alongside its text in either
      // shape), a block the document already holds here, or one the item
      // held before this update (when the binding was created, say).
      afterBlock = true;
      joinTo = null;
      continue;
    }
    if (
      joinTo !== null &&
      $isHeadTypeNode(child, rule) &&
      $isPlainLine(child)
    ) {
      $joinLine(joinTo, child);
      continue;
    }
    joinTo = null;
    if (lifted === null) {
      $splitListsAfter(binding, holder, rule).insertAfter(child);
    } else {
      lifted.insertAfter(child);
    }
    lifted = child;
  }
}

/**
 * Split the lists and items that hold `holder` after it, up to the outermost
 * list, and return that list: what follows `holder` in each of them moves to
 * a copy of it after it, so that a node inserted after the returned list
 * stands where `holder` ends, outside every list.
 */
function $splitListsAfter(
  binding: AnyBinding,
  holder: ElementNode,
  rule: HeadRule,
): LexicalNode {
  let node: LexicalNode = holder;
  let parent = node.getParent();
  while (
    parent !== null &&
    (isUnlessOnlyType(binding, rule, parent.getType()) ||
      getHeadRule(binding, parent.getType()) !== null)
  ) {
    const following = node.getNextSiblings();
    if (following.length > 0) {
      const copy = $copyNode(parent);
      copy.append(...following);
      parent.insertAfter(copy);
    }
    node = parent;
    parent = parent.getParent();
  }
  return node;
}

/**
 * Append `line`'s content to `target` as a new line of it (after a line
 * break, unless `target` is empty), and remove `line`.
 */
function $joinLine(target: ElementNode, line: ElementNode): void {
  const content = line.getChildren();
  const offset = target.getChildrenSize();
  if (offset > 0) {
    target.append($createLineBreakNode());
  }
  target.append(...content);
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    for (const point of [selection.anchor, selection.focus]) {
      if (point.key === line.getKey()) {
        point.set(
          target.getKey(),
          offset + (offset > 0 ? 1 : 0) + point.offset,
          'element',
        );
      }
    }
  }
  line.remove();
}
