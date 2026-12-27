/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/*
 * Holders with a declared head, stored flat.
 *
 * A class that holds blocks and declares a head (`$config` `head`, such as
 * `BlockListItemNode`: `li > paragraph block*`) is a "head holder". Both
 * bindings store its head paragraph's inline content directly in the
 * holder's own shared type, as a holder of inline content (`ListItemNode`:
 * `li > inline*`) stores its text, and the blocks after the head after that
 * content. So an item without blocks has the same shared structure whichever
 * of the two classes a client registers, and neither client rewrites what
 * the other wrote.
 *
 * Reading a head holder's shared children:
 * - its only child is a class the head's `unlessOnly` names (a nested list):
 *   no head;
 * - its first child is a stored paragraph of the head's class: that
 *   paragraph is the head (a client of either kind may have written one);
 * - otherwise the inline content before the first block (possibly none) is
 *   the head, a paragraph that has no shared type of its own (a "flat line");
 * - inline content after a block (an inline-item client may write it) is
 *   another flat line, so that it is read without a rewrite;
 * - in v1, text with no text node before it (typed at the end of a line
 *   while a peer's new block was ordered before it) is given one, and is
 *   then read as a line after that block.
 *
 * Writing: the head is a flat line unless it is already stored as a
 * paragraph of its own, or it is empty and a paragraph of its type follows
 * it (that paragraph would read back as the head); a paragraph after the
 * head is stored as one, except a flat line read from the document, which
 * stays flat while a stored block precedes it and it has nothing a flat line
 * cannot store. Two flat lines are never adjacent: they would read back as
 * one. In a document not marked for blocks in items, the gate
 * (HeadHolderGate.ts) keeps a line from being stored as a block.
 *
 * Unsafe under concurrent edits (Yjs has no move): turning an item that
 * holds blocks into other blocks ($removeList, $setBlocksType on its head)
 * re-creates its head and blocks outside the list, so what a peer types in
 * them at the same moment is lost. Typing in a block a peer removes (Enter
 * or Backspace in an empty last block) is lost too (delete wins). A holder
 * is never removed because its blocks are, so blocks a peer adds to it
 * concurrently are kept.
 */

import type {BaseBinding} from './Bindings';

import {
  $isElementNode,
  type ElementNode,
  getDeclaredNodeStructure,
  type Klass,
  type LexicalNode,
  type NodeHeadConfig,
} from 'lexical';
import {Map as YMap, XmlElement, type XmlText} from 'yjs';

export interface HeadRule {
  /** The type of the head's class (`'paragraph'`). */
  readonly headType: string;
  readonly head: NodeHeadConfig;
}

interface TypeInfo {
  readonly headRules: Map<string, HeadRule | null>;
  readonly inlineTypes: Set<string>;
}

// Keyed by the binding's `nodeProperties`, which the binding objects built
// from one base binding share (createYjsBinding spreads the base binding).
const typeInfos = new WeakMap<object, TypeInfo>();

function getTypeInfo(binding: BaseBinding): TypeInfo {
  let info = typeInfos.get(binding.nodeProperties);
  if (info === undefined) {
    info = {headRules: new Map(), inlineTypes: new Set()};
    typeInfos.set(binding.nodeProperties, info);
  }
  return info;
}

/**
 * Record what the bindings need to know of a registered type, from a fresh
 * instance of it (built while the binding initializes its node properties).
 */
export function recordNodeTypeInfo(
  binding: BaseBinding,
  node: LexicalNode,
): void {
  if (node.isInline()) {
    getTypeInfo(binding).inlineTypes.add(node.__type);
  }
}

/** Whether nodes of `type` are inline (text, a link, an inline decorator). */
export function isInlineType(binding: BaseBinding, type: string): boolean {
  return getTypeInfo(binding).inlineTypes.has(type);
}

/**
 * The head the class registered for `type` declares, or null when the class
 * is not a head holder.
 */
export function getHeadRule(
  binding: BaseBinding,
  type: string,
): HeadRule | null {
  const {headRules} = getTypeInfo(binding);
  let rule = headRules.get(type);
  if (rule === undefined) {
    rule = null;
    const nodeInfo = binding.editor._nodes.get(type);
    if (nodeInfo !== undefined) {
      const declared = getDeclaredNodeStructure(nodeInfo.klass);
      if (declared.head !== undefined && declared.children === 'block') {
        rule = {head: declared.head, headType: declared.head.klass.getType()};
      }
    }
    headRules.set(type, rule);
  }
  return rule;
}

/** Whether a node of `type` alone stands in for the head of `rule`. */
export function isUnlessOnlyType(
  binding: BaseBinding,
  rule: HeadRule,
  type: string,
): boolean {
  const {unlessOnly} = rule.head;
  if (unlessOnly === undefined) {
    return false;
  }
  const nodeInfo = binding.editor._nodes.get(type);
  if (nodeInfo === undefined) {
    return false;
  }
  const klass: Klass<LexicalNode> = nodeInfo.klass;
  return unlessOnly.some(k => klass === k || klass.prototype instanceof k);
}

/** The type of a shared child (v1 or v2), or undefined. */
export function getSharedChildType(
  type: XmlText | XmlElement | YMap<unknown>,
): string | undefined {
  if (type instanceof XmlElement && type.getAttribute('__type') === undefined) {
    // v2 stores the type as the node name.
    return type.nodeName;
  }
  const value =
    type instanceof YMap ? type.get('__type') : type.getAttribute('__type');
  return typeof value === 'string' ? value : undefined;
}

/**
 * Whether a paragraph has nothing a flat line cannot store: a flat line has
 * no shared type for its own fields (alignment, indent, direction) or
 * NodeState. Its text format and style are only what typing starts with,
 * and are not stored for any paragraph's text.
 */
export function $isPlainLine(node: ElementNode): boolean {
  const latest = node.getLatest();
  if (latest.__format !== 0 || latest.__indent !== 0 || latest.__dir !== null) {
    return false;
  }
  const state = latest.__state;
  if (state === undefined) {
    return true;
  }
  const [unknown, known] = state.getInternalState();
  return (
    (unknown === undefined || Object.keys(unknown).length === 0) &&
    known.size === 0
  );
}

/**
 * Give `head`, a flat head of `holder`, the holder's text format and style,
 * which a holder of a head owns (see HeadHolder.ts).
 */
export function $mirrorHolderTextFormat(
  holder: ElementNode,
  head: ElementNode | null,
): void {
  if (head === null) {
    return;
  }
  const {__textFormat, __textStyle} = holder.getLatest();
  const latest = head.getLatest();
  if (
    latest.__textFormat !== __textFormat ||
    latest.__textStyle !== __textStyle
  ) {
    const writable = head.getWritable();
    writable.__textFormat = __textFormat;
    writable.__textStyle = __textStyle;
  }
}

/** Whether `node` is an element of the head's type. */
export function $isHeadTypeNode(
  node: LexicalNode | null | undefined,
  rule: HeadRule,
): node is ElementNode {
  return $isElementNode(node) && node.getType() === rule.headType;
}

/**
 * The attribute on the root shared type (v1 `XmlText`, v2 `XmlElement`) that
 * marks a document whose list items may hold blocks: see
 * {@link allowListItemBlocks__EXPERIMENTAL}.
 */
export const LIST_ITEM_BLOCKS_ATTR = '__listItemBlocks';

/**
 * Mark the document whose root shared type is `root` (the `XmlText` of a v1
 * binding, the `XmlElement` of a v2 binding) as one whose list items may hold
 * blocks, so that clients with `ListItemBlocksExtension` store the blocks
 * after an item's text in the shared document.
 *
 * Mark a document only once every client that opens it registers
 * `ListItemBlocksExtension`: a client without it reads an item's blocks as
 * blocks inside its text, and its own normalization (`NodeStructureExtension`,
 * or the v2 binding's `ListItemNode.append`) flattens them. Until the mark is
 * set, a client with the extension stores no new block in an item: a block
 * added to an item is handled there as an item without blocks handles it (a
 * paragraph right after the item's text joins it as a new line, any other
 * block moves out of the list, after the item). Plain items need no mark:
 * both kinds of client store them alike.
 *
 * The mark is a Yjs write; it is never removed by a client of this version. In
 * collab v2 a client of an earlier version removes it on its next edit, after
 * which blocks added to items are again handled as above, so mark the document
 * only once no such client can open it.
 *
 * @experimental
 */
export function allowListItemBlocks__EXPERIMENTAL(
  root: XmlText | XmlElement,
): void {
  // yjs types an attribute value as a string by default.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  root.setAttribute(LIST_ITEM_BLOCKS_ATTR, true as any);
}

/**
 * Whether the document whose root shared type is `root` is marked as one
 * whose list items may hold blocks (see
 * {@link allowListItemBlocks__EXPERIMENTAL}).
 *
 * @experimental
 */
export function areListItemBlocksAllowed__EXPERIMENTAL(
  root: XmlText | XmlElement,
): boolean {
  return (root.getAttribute(LIST_ITEM_BLOCKS_ATTR) as unknown) === true;
}
