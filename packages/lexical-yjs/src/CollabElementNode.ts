/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {Binding} from '.';

import invariant from '@lexical/internal/invariant';
import {
  $createChildrenArray,
  $getNodeByKey,
  $getNodeByKeyOrThrow,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  $removeFromParent,
  type ElementNode,
  type NodeKey,
  type NodeMap,
  TextNode,
} from 'lexical';
import {
  type AbstractType,
  Map as YMap,
  type XmlElement,
  type XmlText,
} from 'yjs';

import {CollabDecoratorNode} from './CollabDecoratorNode';
import {CollabLineBreakNode} from './CollabLineBreakNode';
import {CollabTextNode} from './CollabTextNode';
import {
  $isHeadTypeNode,
  $isPlainLine,
  $mirrorHolderTextFormat,
  areListItemBlocksAllowed__EXPERIMENTAL,
  getHeadRule,
  getSharedChildType,
  type HeadRule,
  isInlineType,
  isUnlessOnlyType,
} from './HeadHolder';
import {unregisterListItemBlocksGate} from './HeadHolderGate';
import {
  $createCollabNodeFromLexicalNode,
  $destroySlotsShared,
  $getOrInitCollabNodeFromSharedType,
  $syncPropertiesFromYjs,
  $syncSlotsFromLexicalShared,
  $syncSlotsFromYjsShared,
  createLexicalNodeFromCollabNode,
  getNodeTypeFromSharedType,
  getPositionFromElementAndOffset,
  spliceString,
  syncPropertiesFromLexical,
} from './Utils';

type IntentionallyMarkedAsDirtyElement = boolean;

/**
 * The origin of the transaction that gives dangling text in a head holder a
 * text node (see syncFlatChildrenFromYjs): not a binding, so that no undo
 * manager captures it.
 */
const DANGLING_TEXT_ORIGIN = {name: '@lexical/yjs/dangling-text'};

type AnyCollabNode =
  | CollabElementNode
  | CollabTextNode
  | CollabDecoratorNode
  | CollabLineBreakNode;

/**
 * Write a collab node's content at `offset` of `xmlText`: an embed for an
 * element, decorator or line break, an embed and its text for a text node,
 * and the children's content for a flat line (see `HeadHolder.ts`).
 */
function insertCollabContent(
  xmlText: XmlText,
  offset: number,
  collabNode: AnyCollabNode,
): void {
  if (collabNode instanceof CollabElementNode) {
    if (collabNode._flat) {
      collabNode._flatPending = false;
      let childOffset = offset;
      for (const child of collabNode._children) {
        insertCollabContent(xmlText, childOffset, child);
        childOffset += child.getSize();
      }
    } else {
      xmlText.insertEmbed(offset, collabNode._xmlText);
    }
  } else if (collabNode instanceof CollabTextNode) {
    const map = collabNode._map;

    if (map.parent === null) {
      xmlText.insertEmbed(offset, map);
    }

    xmlText.insert(offset + 1, collabNode._text);
  } else if (collabNode instanceof CollabLineBreakNode) {
    xmlText.insertEmbed(offset, collabNode._map);
  } else if (collabNode instanceof CollabDecoratorNode) {
    xmlText.insertEmbed(offset, collabNode._xmlElem);
  }
}

// Keep all siblings that were not detached during this update, then maximize
// the number of other keys that retain their relative order. Final child lists
// alone cannot distinguish which child of an adjacent pair actually moved.
// Without movement hints (e.g. setEditorState), this is an ordinary longest
// increasing subsequence. Yjs has no native move, so keys outside this set are
// deleted and/or re-created, while stable keys retain their Yjs identities.
function getStableChildKeys(
  prevChildren: readonly NodeKey[],
  prevStart: number,
  nextChildren: readonly NodeKey[],
  nextStart: number,
  movedKeys: undefined | Set<NodeKey>,
): Set<NodeKey> {
  const prevPositions = new Map<NodeKey, number>();
  for (let i = prevStart; i < prevChildren.length; i++) {
    prevPositions.set(prevChildren[i], i);
  }
  const keys: NodeKey[] = [];
  const positions: number[] = [];
  for (let i = nextStart; i < nextChildren.length; i++) {
    const position = prevPositions.get(nextChildren[i]);
    if (position !== undefined) {
      keys.push(nextChildren[i]);
      positions.push(position);
    }
  }
  // A prefix-maximum Fenwick tree finds a weighted increasing subsequence in
  // O(n log n). One untouched sibling outweighs all moved siblings combined:
  // untouched siblings retain their mutual order, so all of them can be kept.
  // A bulk splice that detaches every child still chooses a maximum-length
  // subsequence, preserving the minimum-recreation behavior for reorders.
  const tree: number[] = new Array(prevChildren.length + 1).fill(-1);
  const scores: number[] = [];
  const predecessors: number[] = new Array(positions.length);
  const untouchedWeight = positions.length + 1;
  let best = -1;
  const isBetter = (candidate: number, current: number) =>
    candidate !== -1 &&
    (current === -1 ||
      scores[candidate] > scores[current] ||
      (scores[candidate] === scores[current] &&
        positions[candidate] < positions[current]));

  for (let i = 0; i < positions.length; i++) {
    const position = positions[i];
    let predecessor = -1;
    for (let index = position; index > 0; index -= index & -index) {
      if (isBetter(tree[index], predecessor)) {
        predecessor = tree[index];
      }
    }
    predecessors[i] = predecessor;
    scores[i] =
      (predecessor === -1 ? 0 : scores[predecessor]) +
      (movedKeys !== undefined && !movedKeys.has(keys[i])
        ? untouchedWeight
        : 1);
    for (
      let index = position + 1;
      index < tree.length;
      index += index & -index
    ) {
      if (isBetter(i, tree[index])) {
        tree[index] = i;
      }
    }
    if (isBetter(i, best)) {
      best = i;
    }
  }
  const stableKeys = new Set<NodeKey>();
  for (let i = best; i >= 0; i = predecessors[i]) {
    stableKeys.add(keys[i]);
  }
  return stableKeys;
}

export class CollabElementNode {
  _key: NodeKey;
  _children: (
    | CollabElementNode
    | CollabTextNode
    | CollabDecoratorNode
    | CollabLineBreakNode
  )[];
  _xmlText: XmlText;
  _type: string;
  // Normally an element's parent is another element, but a slot-value element
  // hosted by a decorator has that decorator as its parent.
  _parent: null | CollabElementNode | CollabDecoratorNode;
  /**
   * A flat line (see `HeadHolder.ts`): a paragraph of a head holder whose
   * content is stored in the holder's `_xmlText` (its own `_xmlText`), from
   * its offset there, with no shared type of its own.
   */
  _flat: boolean;
  /** A flat line built but not yet written into its holder. */
  _flatPending: boolean;
  /**
   * The children keys the next syncChildrenFromLexical diffs against, when
   * the collab children were already updated to match the editor (a line
   * joined in place, see $joinLinesInPlace), instead of the previous
   * editor state's.
   */
  _prevChildrenOverride: null | NodeKey[];

  constructor(
    xmlText: XmlText,
    parent: null | CollabElementNode | CollabDecoratorNode,
    type: string,
  ) {
    this._key = '';
    this._children = [];
    this._xmlText = xmlText;
    this._type = type;
    this._parent = parent;
    this._flat = false;
    this._flatPending = false;
    this._prevChildrenOverride = null;
  }

  getPrevNode(nodeMap: null | NodeMap): null | ElementNode {
    if (nodeMap === null) {
      return null;
    }

    const node = nodeMap.get(this._key);
    return $isElementNode(node) ? node : null;
  }

  getNode(): null | ElementNode {
    const node = $getNodeByKey(this._key);
    return $isElementNode(node) ? node : null;
  }

  getSharedType(): XmlText {
    return this._xmlText;
  }

  getType(): string {
    return this._type;
  }

  getKey(): NodeKey {
    return this._key;
  }

  isEmpty(): boolean {
    return this._children.length === 0;
  }

  getSize(): number {
    if (this._flat) {
      let size = 0;
      for (const child of this._children) {
        size += child.getSize();
      }
      return size;
    }
    return 1;
  }

  /** The head this element's class declares, if it is a head holder. */
  getHeadRule(binding: Binding): HeadRule | null {
    return this._flat ? null : getHeadRule(binding, this._type);
  }

  /** The offset in `_xmlText` where this element's own content starts. */
  getContentOffset(): number {
    return this._flat ? this.getOffset() : 0;
  }

  /** The offset in `_xmlText` of this element's `index`-th child. */
  getChildIndexOffset(index: number): number {
    let offset = this.getContentOffset();
    const children = this._children;
    for (let i = 0; i < index && i < children.length; i++) {
      offset += children[i].getSize();
    }
    return offset;
  }

  getOffset(): number {
    const collabElementNode = this._parent;
    // A slot-value element has a decorator parent, but slots live outside the
    // linked-list children channel so getOffset is never called on one — only
    // real children (whose parent is an element) reach here.
    invariant(
      collabElementNode instanceof CollabElementNode,
      'getOffset: could not find collab element node',
    );

    return collabElementNode.getChildOffset(this);
  }

  syncPropertiesFromYjs(
    binding: Binding,
    keysChanged: null | Set<string>,
  ): void {
    if (this._flat) {
      // A flat line stores no fields: its shared type is its holder's.
      return;
    }
    const lexicalNode = this.getNode();
    if (lexicalNode === null) {
      // Concurrently removed from Lexical; nothing to sync.
      return;
    }
    $syncPropertiesFromYjs(binding, this._xmlText, lexicalNode, keysChanged);
    const first = this._children[0];
    if (
      this.getHeadRule(binding) !== null &&
      first instanceof CollabElementNode &&
      first._flat
    ) {
      // A flat head takes its holder's text format and style, which are
      // stored on the holder only (a remote change runs no transform).
      $mirrorHolderTextFormat(lexicalNode, first.getNode());
    }
  }

  applyChildrenYjsDelta(
    binding: Binding,
    deltas: {
      insert?: string | object | AbstractType<unknown>;
      delete?: number;
      retain?: number;
      attributes?: {
        [x: string]: unknown;
      };
    }[],
  ): void {
    if (this.getHeadRule(binding) !== null) {
      this.syncFlatChildrenFromYjs(binding);
      return;
    }
    const children = this._children;
    let currIndex = 0;
    let pendingSplitText = null;

    for (let i = 0; i < deltas.length; i++) {
      const delta = deltas[i];
      const insertDelta = delta.insert;
      const deleteDelta = delta.delete;

      if (delta.retain != null) {
        currIndex += delta.retain;
      } else if (typeof deleteDelta === 'number') {
        let deletionSize = deleteDelta;

        while (deletionSize > 0) {
          const {node, nodeIndex, offset, length} =
            getPositionFromElementAndOffset(this, currIndex, false);

          if (
            node instanceof CollabElementNode ||
            node instanceof CollabLineBreakNode ||
            node instanceof CollabDecoratorNode
          ) {
            children.splice(nodeIndex, 1);
            deletionSize -= 1;
          } else if (node instanceof CollabTextNode) {
            const delCount = Math.min(deletionSize, length);
            const prevCollabNode =
              nodeIndex !== 0 ? children[nodeIndex - 1] : null;
            const nodeSize = node.getSize();

            if (offset === 0 && length === nodeSize) {
              // Text node has been deleted.
              children.splice(nodeIndex, 1);
              // If this was caused by an undo from YJS, there could be dangling text.
              const danglingText = spliceString(
                node._text,
                offset,
                delCount - 1,
                '',
              );
              if (danglingText.length > 0) {
                if (prevCollabNode instanceof CollabTextNode) {
                  // Merge the text node with previous.
                  prevCollabNode._text += danglingText;
                } else {
                  // No previous text node to merge into, just delete the text.
                  this._xmlText.delete(offset, danglingText.length);
                }
              }
            } else {
              node._text = spliceString(node._text, offset, delCount, '');
            }

            deletionSize -= delCount;
          } else {
            // Can occur due to the deletion from the dangling text heuristic below.
            break;
          }
        }
      } else if (insertDelta != null) {
        if (typeof insertDelta === 'string') {
          const {node, offset} = getPositionFromElementAndOffset(
            this,
            currIndex,
            true,
          );

          if (node instanceof CollabTextNode) {
            node._text = spliceString(node._text, offset, 0, insertDelta);
          } else {
            // TODO: maybe we can improve this by keeping around a redundant
            // text node map, rather than removing all the text nodes, so there
            // never can be dangling text.

            // We have a conflict where there was likely a CollabTextNode and
            // an Lexical TextNode too, but they were removed in a merge. So
            // let's just ignore the text and trigger a removal for it from our
            // shared type.
            this._xmlText.delete(offset, insertDelta.length);
          }

          currIndex += insertDelta.length;
        } else {
          const sharedType = insertDelta as
            XmlText | YMap<unknown> | XmlElement;
          // A delta can reference a shared type that has already been deleted
          // (e.g. while reconciling an undo against concurrent remote edits). A
          // deleted type has no `__type` and must not be materialized into the
          // collab tree; it carries no live content, so skip it entirely.
          if (getNodeTypeFromSharedType(sharedType) === undefined) {
            continue;
          }
          const {node, nodeIndex, length} = getPositionFromElementAndOffset(
            this,
            currIndex,
            false,
          );
          const collabNode = $getOrInitCollabNodeFromSharedType(
            binding,
            sharedType,
            this,
          );
          if (
            node instanceof CollabTextNode &&
            length > 0 &&
            length < node._text.length
          ) {
            // Trying to insert in the middle of a text node; split the text.
            const text = node._text;
            const splitIdx = text.length - length;
            node._text = spliceString(text, splitIdx, length, '');
            children.splice(nodeIndex + 1, 0, collabNode);
            // The insert that triggers the text split might not be a text node. Need to keep a
            // reference to the remaining text so that it can be added when we do create one.
            pendingSplitText = spliceString(text, 0, splitIdx, '');
          } else {
            children.splice(nodeIndex, 0, collabNode);
          }
          if (
            pendingSplitText !== null &&
            collabNode instanceof CollabTextNode
          ) {
            // Found a text node to insert the pending text into.
            collabNode._text = pendingSplitText + collabNode._text;
            pendingSplitText = null;
          }
          currIndex += 1;
        }
      } else {
        throw new Error('Unexpected delta format');
      }
    }
  }

  /**
   * Rebuild the children of a head holder from its `_xmlText` (see
   * `HeadHolder.ts`): its blocks, and a flat line for its head and for each
   * run of inline content after a block. Collab nodes are kept through the
   * shared types they are cached on, and flat lines in order, so the Lexical
   * nodes they map to are kept too.
   */
  syncFlatChildrenFromYjs(binding: Binding): void {
    const rule = this.getHeadRule(binding);
    invariant(rule !== null, 'syncFlatChildrenFromYjs: expected a head holder');
    const xmlText = this._xmlText;
    const delta = xmlText.toDelta() as {
      insert?: string | XmlText | YMap<unknown> | XmlElement;
    }[];
    const entries: {inline: boolean; node: AnyCollabNode; type: string}[] = [];
    const dangling: [number, number][] = [];
    let offset = 0;
    for (const op of delta) {
      const insert = op.insert;
      if (typeof insert === 'string') {
        const last = entries[entries.length - 1];
        if (last !== undefined && last.node instanceof CollabTextNode) {
          last.node._text += insert;
        } else {
          // Text without a text node before it, as applyChildrenYjsDelta
          // finds after a merge removed that node: removed, as it is there.
          dangling.push([offset, insert.length]);
        }
        offset += insert.length;
      } else if (insert != null) {
        offset += 1;
        const type = getSharedChildType(insert);
        if (type === undefined) {
          continue;
        }
        const node = $getOrInitCollabNodeFromSharedType(binding, insert, this);
        if (node instanceof CollabTextNode) {
          node._text = '';
        }
        entries.push({inline: isInlineType(binding, type), node, type});
      }
    }
    if (dangling.length > 0 && xmlText.doc !== null) {
      // Text with no text node before it: in a head holder, text typed at
      // the end of a line that a peer's new block was ordered before
      // concurrently. It is kept: a text node is inserted before it (it then
      // reads as a line after the block), in a transaction no undo manager
      // tracks. Every reader may do it; a second text node left empty is
      // removed by the normalization of empty text nodes.
      xmlText.doc.transact(() => {
        for (let i = dangling.length - 1; i >= 0; i--) {
          const map = new YMap();
          map.set('__type', TextNode.getType());
          xmlText.insertEmbed(dangling[i][0], map);
        }
      }, DANGLING_TEXT_ORIGIN);
      this.syncFlatChildrenFromYjs(binding);
      return;
    }

    const prevFlats = this._children.filter(
      (child): child is CollabElementNode =>
        child instanceof CollabElementNode && child._flat,
    );
    let usedFlats = 0;
    const takeFlat = (): CollabElementNode => {
      const flat =
        usedFlats < prevFlats.length
          ? prevFlats[usedFlats]
          : $createFlatCollabElementNode(this, rule.headType);
      usedFlats++;
      flat._children = [];
      flat._parent = this;
      return flat;
    };
    const children: AnyCollabNode[] = [];
    let i = 0;
    const takeRun = () => {
      const flat = takeFlat();
      while (i < entries.length && entries[i].inline) {
        const node = entries[i++].node;
        node._parent = flat;
        flat._children.push(node);
      }
      children.push(flat);
    };
    const first = entries[0];
    const hasHead =
      first !== undefined &&
      !first.inline &&
      (first.type === rule.headType ||
        (entries.length === 1 && isUnlessOnlyType(binding, rule, first.type)));
    if (!hasHead) {
      // The inline content before the first block (possibly none) is the
      // head.
      takeRun();
    }
    while (i < entries.length) {
      if (entries[i].inline) {
        takeRun();
      } else {
        const node = entries[i++].node;
        node._parent = this;
        children.push(node);
      }
    }
    for (let f = usedFlats; f < prevFlats.length; f++) {
      // A dropped line's children went to other lines: destroying it later
      // (when its paragraph is removed) must not destroy them.
      prevFlats[f]._children = [];
    }
    this._children = children;
  }

  syncChildrenFromYjs(binding: Binding): void {
    // Now diff the children of the collab node with that of our existing Lexical node.
    const lexicalNode = this.getNode();
    if (lexicalNode === null) {
      // The Lexical node was concurrently removed (e.g. by a remote edit or undo)
      // while we still have a pending change for it. There is nothing to reconcile
      // into Lexical; this collab node will be cleaned up when its parent syncs.
      return;
    }

    const key = lexicalNode.__key;
    const prevLexicalChildrenKeys = $createChildrenArray(lexicalNode, null);
    const nextLexicalChildrenKeys: NodeKey[] = [];
    const lexicalChildrenKeysLength = prevLexicalChildrenKeys.length;
    const collabChildren = this._children;
    const collabChildrenLength = collabChildren.length;
    const collabNodeMap = binding.collabNodeMap;
    const visitedKeys = new Set();
    let collabKeys;
    let writableLexicalNode;
    let prevIndex = 0;
    let prevChildNode = null;

    if (collabChildrenLength !== lexicalChildrenKeysLength) {
      writableLexicalNode = lexicalNode.getWritable();
    }

    for (let i = 0; i < collabChildrenLength; i++) {
      const lexicalChildKey = prevLexicalChildrenKeys[prevIndex];
      const childCollabNode = collabChildren[i];
      const collabLexicalChildNode = childCollabNode.getNode();
      const collabKey = childCollabNode._key;

      if (collabLexicalChildNode !== null && lexicalChildKey === collabKey) {
        const childNeedsUpdating = $isTextNode(collabLexicalChildNode);
        // Update
        visitedKeys.add(lexicalChildKey);

        if (childNeedsUpdating) {
          childCollabNode._key = lexicalChildKey;

          if (childCollabNode instanceof CollabElementNode) {
            const xmlText = childCollabNode._xmlText;
            childCollabNode.syncPropertiesFromYjs(binding, null);
            childCollabNode.applyChildrenYjsDelta(binding, xmlText.toDelta());
            childCollabNode.syncChildrenFromYjs(binding);
          } else if (childCollabNode instanceof CollabTextNode) {
            childCollabNode.syncPropertiesAndTextFromYjs(binding, null);
          } else if (childCollabNode instanceof CollabDecoratorNode) {
            childCollabNode.syncPropertiesFromYjs(binding, null);
          } else if (!(childCollabNode instanceof CollabLineBreakNode)) {
            invariant(
              false,
              'syncChildrenFromYjs: expected text, element, decorator, or linebreak collab node',
            );
          }
        }

        if (
          childCollabNode instanceof CollabElementNode &&
          childCollabNode._flat
        ) {
          // A flat line's content changes with its holder's `_xmlText`, and
          // no event targets the line itself.
          childCollabNode.syncChildrenFromYjs(binding);
        }

        nextLexicalChildrenKeys[i] = lexicalChildKey;
        prevChildNode = collabLexicalChildNode;
        prevIndex++;
      } else {
        if (collabKeys === undefined) {
          collabKeys = new Set();

          for (let s = 0; s < collabChildrenLength; s++) {
            const child = collabChildren[s];
            const childKey = child._key;

            if (childKey !== '') {
              collabKeys.add(childKey);
            }
          }
        }

        if (
          collabLexicalChildNode !== null &&
          lexicalChildKey !== undefined &&
          !collabKeys.has(lexicalChildKey)
        ) {
          const nodeToRemove = $getNodeByKeyOrThrow(lexicalChildKey);
          $removeFromParent(nodeToRemove);
          i--;
          prevIndex++;
          continue;
        }

        writableLexicalNode = lexicalNode.getWritable();
        // Create/Replace
        const lexicalChildNode = createLexicalNodeFromCollabNode(
          binding,
          childCollabNode,
          key,
        );
        const childKey = lexicalChildNode.__key;
        collabNodeMap.set(childKey, childCollabNode);
        nextLexicalChildrenKeys[i] = childKey;
        if (prevChildNode === null) {
          const nextSibling = writableLexicalNode.getFirstChild();
          writableLexicalNode.__first = childKey;
          if (nextSibling !== null) {
            const writableNextSibling = nextSibling.getWritable();
            writableNextSibling.__prev = childKey;
            lexicalChildNode.__next = writableNextSibling.__key;
          }
        } else {
          const writablePrevChildNode = prevChildNode.getWritable();
          const nextSibling = prevChildNode.getNextSibling();
          writablePrevChildNode.__next = childKey;
          lexicalChildNode.__prev = prevChildNode.__key;
          if (nextSibling !== null) {
            const writableNextSibling = nextSibling.getWritable();
            writableNextSibling.__prev = childKey;
            lexicalChildNode.__next = writableNextSibling.__key;
          }
        }
        if (i === collabChildrenLength - 1) {
          writableLexicalNode.__last = childKey;
        }
        writableLexicalNode.__size++;
        prevChildNode = lexicalChildNode;
      }
    }

    for (let i = 0; i < lexicalChildrenKeysLength; i++) {
      const lexicalChildKey = prevLexicalChildrenKeys[i];

      if (!visitedKeys.has(lexicalChildKey)) {
        // Remove
        const lexicalChildNode = $getNodeByKeyOrThrow(lexicalChildKey);
        const collabNode = binding.collabNodeMap.get(lexicalChildKey);

        if (collabNode !== undefined) {
          collabNode.destroy(binding);
        }
        $removeFromParent(lexicalChildNode);
      }
    }

    this.syncSlotsFromYjs(binding, lexicalNode);
  }

  // Reconcile named slots from the `__slots` Y.Map attribute on this element's
  // `_xmlText` into the lexical node. Slots live outside the linked-list
  // children channel, so they are not reached by the delta-driven children
  // reconcile above. This diff serves both initial fresh-restore and the
  // observer path: a name present in the Y.Map but missing on the lexical node
  // is added, a name present on the lexical node but gone from the Y.Map is
  // removed, and a name present on both is left untouched (its own
  // text/children edits flow through the slot's CollabElementNode YTextEvent).
  syncSlotsFromYjs(binding: Binding, lexicalNode: ElementNode): void {
    if (this._flat) {
      return;
    }
    $syncSlotsFromYjsShared(binding, this._xmlText, lexicalNode, this);
  }

  syncPropertiesFromLexical(
    binding: Binding,
    nextLexicalNode: ElementNode,
    prevNodeMap: null | NodeMap,
  ): void {
    if (this._flat) {
      // A flat line stores no fields (see HeadHolder.ts).
      return;
    }
    syncPropertiesFromLexical(
      binding,
      this._xmlText,
      this.getPrevNode(prevNodeMap),
      nextLexicalNode,
    );
  }

  _syncChildFromLexical(
    binding: Binding,
    index: number,
    key: NodeKey,
    prevNodeMap: null | NodeMap,
    dirtyElements: null | Map<NodeKey, IntentionallyMarkedAsDirtyElement>,
    dirtyLeaves: null | Set<NodeKey>,
  ): void {
    const childCollabNode = this._children[index];
    // Update
    const nextChildNode = $getNodeByKeyOrThrow(key);

    // With marks that name every change, a child the update did not mark is
    // the same instance over the same subtree as before, so nothing below it
    // changed: skip it, as the reconciler does. Without marks (null), sync it.
    if (
      dirtyElements !== null &&
      dirtyLeaves !== null &&
      !dirtyElements.has(key) &&
      !dirtyLeaves.has(key) &&
      prevNodeMap !== null &&
      prevNodeMap.get(key) === nextChildNode
    ) {
      return;
    }

    if (
      childCollabNode instanceof CollabElementNode &&
      $isElementNode(nextChildNode)
    ) {
      childCollabNode.syncPropertiesFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
      );
      childCollabNode.syncChildrenFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
        dirtyElements,
        dirtyLeaves,
      );
      childCollabNode.syncSlotsFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
        dirtyElements,
        dirtyLeaves,
      );
    } else if (
      childCollabNode instanceof CollabTextNode &&
      $isTextNode(nextChildNode)
    ) {
      childCollabNode.syncPropertiesAndTextFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
      );
    } else if (
      childCollabNode instanceof CollabDecoratorNode &&
      $isDecoratorNode(nextChildNode)
    ) {
      childCollabNode.syncPropertiesFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
      );
      childCollabNode.syncSlotsFromLexical(
        binding,
        nextChildNode,
        prevNodeMap,
        dirtyElements,
        dirtyLeaves,
      );
    }
  }

  // Mirror of the lexical slot map into the `__slots` Y.Map attribute on this
  // element's `_xmlText`. Slots live outside the linked-list children channel,
  // so syncChildrenFromLexical never reaches them; this diff is the local
  // (lexical -> yjs) counterpart of syncSlotsFromYjs. A name gone from lexical
  // is deleted from the Y.Map; a name whose slot node is already serialized at
  // that name is recursed in place (so in-slot content edits propagate); a new
  // or replaced (different node key) name is (re)created and set. The
  // creation-time block in $createCollabNodeFromLexicalNode still seeds slots
  // for a brand-new host (appended via the children diff, which has no matched
  // key to recurse through here).
  syncSlotsFromLexical(
    binding: Binding,
    nextLexicalNode: ElementNode,
    prevNodeMap: null | NodeMap,
    dirtyElements: null | Map<NodeKey, IntentionallyMarkedAsDirtyElement>,
    dirtyLeaves: null | Set<NodeKey>,
  ): void {
    if (this._flat) {
      return;
    }
    $syncSlotsFromLexicalShared(
      binding,
      this._xmlText,
      nextLexicalNode,
      prevNodeMap,
      dirtyElements,
      dirtyLeaves,
      this,
    );
  }

  syncChildrenFromLexical(
    binding: Binding,
    nextLexicalNode: ElementNode,
    prevNodeMap: null | NodeMap,
    dirtyElements: null | Map<NodeKey, IntentionallyMarkedAsDirtyElement>,
    dirtyLeaves: null | Set<NodeKey>,
  ): void {
    const prevLexicalNode = this.getPrevNode(prevNodeMap);
    let prevChildren =
      this._prevChildrenOverride !== null
        ? this._prevChildrenOverride
        : prevLexicalNode === null
          ? []
          : $createChildrenArray(prevLexicalNode, prevNodeMap);
    this._prevChildrenOverride = null;
    const nextChildren = $createChildrenArray(nextLexicalNode, null);
    prevChildren = this.$joinLinesInPlace(
      binding,
      prevChildren,
      nextChildren,
      prevNodeMap,
    );
    const prevEndIndex = prevChildren.length - 1;
    const nextEndIndex = nextChildren.length - 1;
    const collabNodeMap = binding.collabNodeMap;
    const flatKeys = this.getFlatChildKeys(binding, nextChildren);
    // Children stored as a flat line that must now be stored as a paragraph
    // of their own, or the reverse: re-created.
    const restoredKeys = new Set<NodeKey>();
    if (this.getHeadRule(binding) !== null) {
      const nextKeys = new Set(nextChildren);
      for (const child of this._children) {
        if (
          child instanceof CollabElementNode &&
          child._flat !== flatKeys.has(child._key) &&
          nextKeys.has(child._key)
        ) {
          restoredKeys.add(child._key);
        }
      }
    }
    let stableKeys: Set<NodeKey> | undefined;
    let prevIndex = 0;
    let nextIndex = 0;

    while (prevIndex <= prevEndIndex && nextIndex <= nextEndIndex) {
      const prevKey = prevChildren[prevIndex];
      const nextKey = nextChildren[nextIndex];

      if (stableKeys === undefined) {
        if (prevKey === nextKey && !restoredKeys.has(nextKey)) {
          this._syncChildFromLexical(
            binding,
            nextIndex,
            nextKey,
            prevNodeMap,
            dirtyElements,
            dirtyLeaves,
          );

          prevIndex++;
          nextIndex++;
          continue;
        }
        stableKeys = getStableChildKeys(
          prevChildren,
          prevIndex,
          nextChildren,
          nextIndex,
          binding._movedNodeKeys,
        );
        for (const key of restoredKeys) {
          stableKeys.delete(key);
        }
      }

      if (!stableKeys.has(prevKey)) {
        if (
          this._flat &&
          !stableKeys.has(nextKey) &&
          !prevChildren.includes(nextKey)
        ) {
          // In a flat line, a text node that replaces another in place (as
          // a split that moves the text before the caret to a new item
          // does) takes over its shared content, so that typing a peer did
          // in it concurrently is kept.
          const child = this._children[nextIndex];
          const nextChildNode = $getNodeByKeyOrThrow(nextKey);
          const prevChildNode =
            prevNodeMap === null ? undefined : prevNodeMap.get(prevKey);
          if (
            child instanceof CollabTextNode &&
            $isTextNode(nextChildNode) &&
            $isTextNode(prevChildNode) &&
            child._key === prevKey &&
            child._type === nextChildNode.__type
          ) {
            if (collabNodeMap.get(prevKey) === child) {
              collabNodeMap.delete(prevKey);
            }
            child.retarget(binding, nextChildNode, prevChildNode);
            collabNodeMap.set(nextKey, child);
            prevIndex++;
            nextIndex++;
            continue;
          }
        }
        // Removed, or moved elsewhere (re-created at its new position)
        this.splice(binding, nextIndex, 1);
        prevIndex++;
      } else if (!stableKeys.has(nextKey)) {
        // Created, or moved here (its old collab node is deleted when
        // prevIndex reaches it)
        const nextChildNode = $getNodeByKeyOrThrow(nextKey);
        const collabNode = $createCollabNodeFromLexicalNode(
          binding,
          nextChildNode,
          this,
          flatKeys.has(nextKey),
        );
        collabNodeMap.set(nextKey, collabNode);
        this.splice(binding, nextIndex, 0, collabNode);
        nextIndex++;
      } else {
        // Both stable, so prevKey === nextKey
        this._syncChildFromLexical(
          binding,
          nextIndex,
          nextKey,
          prevNodeMap,
          dirtyElements,
          dirtyLeaves,
        );

        prevIndex++;
        nextIndex++;
      }
    }

    const appendNewChildren = prevIndex > prevEndIndex;
    const removeOldChildren = nextIndex > nextEndIndex;

    if (appendNewChildren && !removeOldChildren) {
      for (; nextIndex <= nextEndIndex; ++nextIndex) {
        const key = nextChildren[nextIndex];
        const nextChildNode = $getNodeByKeyOrThrow(key);
        const collabNode = $createCollabNodeFromLexicalNode(
          binding,
          nextChildNode,
          this,
          flatKeys.has(key),
        );
        this.append(collabNode);
        collabNodeMap.set(key, collabNode);
      }
    } else if (removeOldChildren && !appendNewChildren) {
      for (let i = this._children.length - 1; i >= nextIndex; i--) {
        this.splice(binding, i, 1);
      }
    }
  }

  /**
   * In a head holder of a document not marked for blocks in items, a block
   * between two flat lines that the gate removed, joining the line after it
   * to the line before it after a new line break (HeadHolderGate.ts), is
   * replaced in the holder's shared type by that line break, in place: the
   * joined line's text is not copied, so a peer's concurrent typing in it is
   * kept where it was typed, and two clients that both join it keep it once.
   * Returns `prevChildren` without the keys of the block and line it removed;
   * the line before takes the line break and the joined line's children (its
   * next diff runs against them).
   */
  $joinLinesInPlace(
    binding: Binding,
    prevChildren: NodeKey[],
    nextChildren: NodeKey[],
    prevNodeMap: null | NodeMap,
  ): NodeKey[] {
    if (
      prevNodeMap === null ||
      this.getHeadRule(binding) === null ||
      this._children.length < 3 ||
      areListItemBlocksAllowed__EXPERIMENTAL(binding.root.getSharedType())
    ) {
      return prevChildren;
    }
    const nextKeys = new Set(nextChildren);
    let result = prevChildren;
    for (let i = 0; i + 2 < this._children.length; i++) {
      const line = this._children[i];
      const block = this._children[i + 1];
      const joined = this._children[i + 2];
      if (
        !(line instanceof CollabElementNode && line._flat) ||
        !(joined instanceof CollabElementNode && joined._flat) ||
        (block instanceof CollabElementNode && block._flat) ||
        block instanceof CollabTextNode ||
        block instanceof CollabLineBreakNode ||
        !nextKeys.has(line._key) ||
        nextKeys.has(block._key) ||
        nextKeys.has(joined._key)
      ) {
        continue;
      }
      const at = result.indexOf(line._key);
      if (
        at === -1 ||
        result[at + 1] !== block._key ||
        result[at + 2] !== joined._key
      ) {
        continue;
      }
      const lineNode = $getNodeByKey(line._key);
      const prevLine = prevNodeMap.get(line._key);
      const prevJoined = prevNodeMap.get(joined._key);
      if (
        !$isElementNode(lineNode) ||
        !$isElementNode(prevLine) ||
        !$isElementNode(prevJoined)
      ) {
        continue;
      }
      const linePrev = $createChildrenArray(prevLine, prevNodeMap);
      const joinedPrev = $createChildrenArray(prevJoined, prevNodeMap);
      const lineNext = $createChildrenArray(lineNode, null);
      const breakKey = lineNext[linePrev.length];
      const breakNode = breakKey === undefined ? null : $getNodeByKey(breakKey);
      if (
        lineNext.length !== linePrev.length + 1 + joinedPrev.length ||
        !linePrev.every((key, k) => lineNext[k] === key) ||
        !joinedPrev.every(
          (key, k) => lineNext[linePrev.length + 1 + k] === key,
        ) ||
        !$isLineBreakNode(breakNode) ||
        prevNodeMap.has(breakKey) ||
        !line._children.every((child, k) => child._key === linePrev[k]) ||
        line._children.length !== linePrev.length ||
        !joined._children.every((child, k) => child._key === joinedPrev[k]) ||
        joined._children.length !== joinedPrev.length
      ) {
        continue;
      }
      // The block's embed becomes the line break, at the same offset.
      const offset = block.getOffset();
      block.destroy(binding);
      this._xmlText.delete(offset, block.getSize());
      const lineBreak = $createCollabNodeFromLexicalNode(
        binding,
        breakNode,
        line,
      );
      invariant(
        lineBreak instanceof CollabLineBreakNode,
        '$joinLinesInPlace: expected a line break collab node',
      );
      this._xmlText.insertEmbed(offset, lineBreak._map);
      binding.collabNodeMap.set(breakKey, lineBreak);
      for (const child of joined._children) {
        child._parent = line;
      }
      line._children.push(lineBreak, ...joined._children);
      joined._children = [];
      if (binding.collabNodeMap.get(joined._key) === joined) {
        binding.collabNodeMap.delete(joined._key);
      }
      this._children.splice(i + 1, 2);
      line._prevChildrenOverride = lineNext;
      result = result.filter(key => key !== block._key && key !== joined._key);
    }
    return result;
  }

  /**
   * The children of a head holder (keys of `nextChildren`, its next
   * children) to store as flat lines (see `HeadHolder.ts`): the head, unless
   * it is stored as a paragraph of its own, and a flat line read from the
   * document that a stored block still precedes.
   */
  getFlatChildKeys(binding: Binding, nextChildren: NodeKey[]): Set<NodeKey> {
    const flatKeys = new Set<NodeKey>();
    const rule = this.getHeadRule(binding);
    if (rule === null) {
      return flatKeys;
    }
    let prevFlat = false;
    for (let i = 0; i < nextChildren.length; i++) {
      const key = nextChildren[i];
      const node = $getNodeByKeyOrThrow(key);
      const stored = binding.collabNodeMap.get(key);
      const storedHere =
        stored instanceof CollabElementNode &&
        stored._parent === this &&
        this._children.includes(stored);
      let flat = false;
      if ($isHeadTypeNode(node, rule)) {
        if (i === 0) {
          // An empty flat head adds nothing to the shared type: before a
          // paragraph of the head's type, that paragraph would read back as
          // the head. Such a head is stored as a paragraph of its own.
          flat =
            !(storedHere && !stored._flat) &&
            !(
              node.getChildrenSize() === 0 &&
              i + 1 < nextChildren.length &&
              $isHeadTypeNode($getNodeByKeyOrThrow(nextChildren[i + 1]), rule)
            );
        } else {
          flat = !prevFlat && storedHere && stored._flat && $isPlainLine(node);
        }
      }
      if (flat) {
        flatKeys.add(key);
      }
      prevFlat = flat;
    }
    return flatKeys;
  }

  append(
    collabNode:
      | CollabElementNode
      | CollabDecoratorNode
      | CollabTextNode
      | CollabLineBreakNode,
  ): void {
    const xmlText = this._xmlText;
    const children = this._children;
    if (this._flatPending) {
      // Written with the line, once its holder places it.
      children.push(collabNode);
      return;
    }
    const lastChild = children[children.length - 1];
    const offset =
      lastChild !== undefined
        ? lastChild.getOffset() + lastChild.getSize()
        : this.getContentOffset();

    insertCollabContent(xmlText, offset, collabNode);

    this._children.push(collabNode);
  }

  splice(
    binding: Binding,
    index: number,
    delCount: number,
    collabNode?:
      | CollabElementNode
      | CollabDecoratorNode
      | CollabTextNode
      | CollabLineBreakNode,
  ): void {
    const children = this._children;
    const child = children[index];

    if (child === undefined) {
      if (collabNode !== undefined) {
        this.append(collabNode);
      }
      return;
    }

    const offset = child.getOffset();
    invariant(offset !== -1, 'splice: expected offset to be greater than zero');

    const xmlText = this._xmlText;

    if (delCount !== 0) {
      // Destroy the departing children before the embed is deleted below: a
      // child's slots live on its (about-to-be-detached) `_xmlText`, which
      // reads back empty once the embed is gone, so destroy() can only reach
      // them while the child is still attached.
      const childrenToDelete = children.slice(index, index + delCount);

      for (let i = 0; i < childrenToDelete.length; i++) {
        childrenToDelete[i].destroy(binding);
      }

      // What if we delete many nodes, don't we need to get all their
      // sizes?
      const size = child.getSize();
      if (size > 0) {
        xmlText.delete(offset, size);
      }
    }

    if (collabNode !== undefined) {
      insertCollabContent(xmlText, offset, collabNode);
    }

    if (collabNode !== undefined) {
      children.splice(index, delCount, collabNode);
    } else {
      children.splice(index, delCount);
    }
  }

  getChildOffset(
    collabNode:
      | CollabElementNode
      | CollabTextNode
      | CollabDecoratorNode
      | CollabLineBreakNode,
  ): number {
    const children = this._children;
    const index = children.indexOf(collabNode);
    return index === -1 ? -1 : this.getChildIndexOffset(index);
  }

  destroy(binding: Binding): void {
    const collabNodeMap = binding.collabNodeMap;
    const children = this._children;

    for (let i = 0; i < children.length; i++) {
      children[i].destroy(binding);
    }

    // Slots live outside the linked-list children channel, so destroying the
    // children above never reaches them. Destroy each slot's collab node too;
    // otherwise it dangles in binding.collabNodeMap after the host is removed.
    // The host's `_xmlText` must still be attached here for SLOTS_ATTR_KEY to read
    // back (its caller — splice — destroys before detaching the embed).
    if (!this._flat) {
      $destroySlotsShared(binding, this._xmlText);
    }

    if (binding.root === this) {
      // Destroying the root tears the binding down.
      unregisterListItemBlocksGate(binding);
    }

    if (collabNodeMap.get(this._key) === this) {
      collabNodeMap.delete(this._key);
    }
  }
}

/**
 * A flat line of `holder` (see `HeadHolder.ts`): its content is stored in
 * the holder's `_xmlText`, so it claims no shared type.
 */
export function $createFlatCollabElementNode(
  holder: CollabElementNode,
  type: string,
): CollabElementNode {
  const collabNode = new CollabElementNode(holder._xmlText, holder, type);
  collabNode._flat = true;
  return collabNode;
}

export function $createCollabElementNode(
  xmlText: XmlText,
  parent: null | CollabElementNode | CollabDecoratorNode,
  type: string,
): CollabElementNode {
  const collabNode = new CollabElementNode(xmlText, parent, type);
  xmlText._collabNode = collabNode;
  return collabNode;
}
