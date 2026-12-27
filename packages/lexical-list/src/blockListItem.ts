/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {BlockListItemNode} from './LexicalBlockListItemNode';
import type {ListItemNode} from './LexicalListItemNode';

import {
  $copyNode,
  $createParagraphNode,
  $getEditor,
  $isElementNode,
  $isParagraphNode,
  $isTextNode,
  type ElementNode,
  INTERNAL_$ensureHead,
  INTERNAL_$moveNodeState,
  INTERNAL_$removeTextAndSplitBlock,
  isHTMLElement,
  type LexicalNode,
  type ParagraphNode,
  type RangeSelection,
} from 'lexical';

import {$copyListItemElementState, $handleOutdent} from './formatList';
import {
  $getTaskListItemChecked,
  $isListItemNode,
  $setTaskListItemChecked,
} from './LexicalListItemNode';
import {$isListNode, type ListNode} from './LexicalListNode';
import {$isNestedListNode} from './utils';

/**
 * Whether `node` is a {@link BlockListItemNode}: a list item that holds
 * blocks, its text in its head paragraph.
 *
 * @experimental
 */
export function $isBlockListItemNode(
  node: LexicalNode | null | undefined,
): node is BlockListItemNode {
  // The class is not imported here: the list item module imports this one.
  return $isListItemNode(node) && node.isShadowRoot();
}

/** The attribute that marks the checkbox control of a block list item. */
export const CHECKBOX_CONTROL_ATTRIBUTE = 'data-lexical-checkbox';

/** The checkbox control of a block list item's `<li>`, or null. */
export function getCheckboxControl(li: Element): HTMLElement | null {
  const first = li.firstElementChild;
  return first !== null &&
    first.hasAttribute(CHECKBOX_CONTROL_ATTRIBUTE) &&
    isHTMLElement(first)
    ? first
    : null;
}

/**
 * The head of a list item that holds blocks (a {@link BlockListItemNode}):
 * its first child, the paragraph that holds its text. `null` for an item
 * that only nests a list, and for a {@link ListItemNode} that holds its
 * text directly.
 *
 * @experimental
 */
export function $getListItemHead(listItem: ListItemNode): ParagraphNode | null {
  if (!$isBlockListItemNode(listItem)) {
    return null;
  }
  const first = listItem.getFirstChild();
  return $isParagraphNode(first) ? first : null;
}

/**
 * Whether `node` is the head of a list item that holds blocks: the paragraph
 * that holds the item's text (see {@link $getListItemHead}).
 *
 * @experimental
 */
export function $isListItemHead(
  node: LexicalNode | null | undefined,
): node is ParagraphNode {
  if (!$isParagraphNode(node)) {
    return false;
  }
  const parent = node.getParent();
  return $isBlockListItemNode(parent) && node.is(parent.getFirstChild());
}

/**
 * The list item `node` is the line of: the item itself for a
 * {@link ListItemNode} that holds its text directly, the item a head
 * paragraph leads, and null for anything else.
 *
 * @internal
 */
export function $getListItemOfLine(
  node: LexicalNode | null,
): ListItemNode | null {
  if ($isListItemHead(node)) {
    return node.getParent() as ListItemNode;
  }
  return $isListItemNode(node) && !$isBlockListItemNode(node) ? node : null;
}

/**
 * The fields of a head that the item owns (see `BlockListItemNode`): set on
 * the head, they are moved to the item; the head itself keeps the defaults.
 *
 * Normalized, a head holds no alignment, direction or NodeState of its own,
 * so any it holds was set on it since: it replaces the item's. Its text
 * format and style are the item's: one that differs from what the head held
 * in the last committed state was set on the head, and the item takes it;
 * otherwise the head takes the item's. (The dirty nodes of the transform
 * pass cannot tell: the item's transform runs in a pass after the head's.)
 */
function $syncHeadFields(item: ListItemNode, head: ParagraphNode): void {
  const h = head.getLatest();
  const i = item.getLatest();
  if (h.__format !== 0) {
    item.setFormat(head.getFormatType());
    head.setFormat('');
  }
  if (h.__dir !== null) {
    item.setDirection(head.getDirection());
    head.setDirection(null);
  }
  if (h.__indent !== 0) {
    head.setIndent(0);
  }
  // NodeState set on the head is the item's (a collaborative binding stores
  // the head as the item's line, which has no state of its own).
  INTERNAL_$moveNodeState(head, item, true);
  if (h.__textFormat !== i.__textFormat || h.__textStyle !== i.__textStyle) {
    const committed = $getEditor()
      .getEditorState()
      ._nodeMap.get(head.getKey()) as ParagraphNode | undefined;
    const headChanged =
      committed !== undefined &&
      (committed.__textFormat !== h.__textFormat ||
        committed.__textStyle !== h.__textStyle);
    if (headChanged) {
      item.setTextFormat(h.__textFormat).setTextStyle(h.__textStyle);
    } else {
      head.setTextFormat(i.__textFormat).setTextStyle(i.__textStyle);
    }
  }
}

/**
 * The transform of a `BlockListItemNode` (the head itself is core's, from
 * the class's `head` declaration):
 * - the item owns the fields of its line: alignment and direction set on the
 *   head move to the item, its indent is the list's, and its text format and
 *   style are the item's;
 * - a nested list next to other content is lifted into an item of its own
 *   after the item (D31: a nested list is all an item holds), with the
 *   blocks after it in an item of their own after that.
 */
export function $normalizeBlockListItem(node: ListItemNode): void {
  if (!$isListNode(node.getParent())) {
    return;
  }
  const first = node.getFirstChild();
  if ($isParagraphNode(first)) {
    $syncHeadFields(node, first);
  }
  if (node.getChildrenSize() > 1) {
    $liftNestedLists(node);
  }
}

function $liftNestedLists(node: ListItemNode): void {
  const children = node.getChildren();
  const lists = children.filter($isListNode);
  if (lists.length === 0) {
    return;
  }
  let at: ListItemNode = node;
  let tail: ListItemNode | null = null;
  // Content moved to a new item starts unchecked, but without content before
  // the first list, `node` goes away, and its check goes with its content.
  let keepsCheck = $isListNode(children[0]);
  for (const child of children) {
    if (child.is(children[0]) && !$isListNode(child)) {
      continue;
    }
    if ($isListNode(child)) {
      const wrapper = $copyNode(node);
      wrapper.setChecked(undefined);
      at.insertAfter(wrapper);
      wrapper.append(child);
      at = wrapper;
      tail = null;
    } else if (at !== node) {
      if (tail === null) {
        tail = $copyNode(node);
        at.insertAfter(tail);
        if (keepsCheck) {
          $setTaskListItemChecked(tail, $getTaskListItemChecked(node));
          keepsCheck = false;
        }
        at = tail;
      }
      tail.append(child);
    }
  }
  if (node.isEmpty()) {
    node.remove();
  }
}

/** The item's child that holds `node` (or is it). */
function $childOfItem(
  item: ListItemNode,
  node: LexicalNode,
): LexicalNode | null {
  let n: LexicalNode | null = node;
  while (n !== null) {
    const parent: ElementNode | null = n.getParent();
    if (parent !== null && parent.is(item)) {
      return n;
    }
    n = parent;
  }
  return null;
}

/** Whether an item holds nothing but an empty (or blank) head. */
export function $isEmptyBlockListItem(item: ListItemNode): boolean {
  const first = item.getFirstChild();
  if (first === null) {
    return true;
  }
  return (
    $isParagraphNode(first) &&
    first.getNextSibling() === null &&
    first
      .getChildren()
      .every(c => $isTextNode(c) && c.getTextContent().trim() === '')
  );
}

/**
 * Backspace at the start of an item's head. Nested, the item is outdented.
 * An item that holds only its head turns out of its list: the head becomes
 * a paragraph where the item was, and the items after it go into a list of
 * their own. An item that holds blocks after its head moves none of them
 * out of an item (a collaborative binding would copy them, losing what a
 * collaborator types in them, and duplicate them when two collaborators
 * press Backspace at once):
 * - after an item that holds blocks, it joins that item: its head and
 *   blocks become blocks of it;
 * - otherwise its head alone turns out of the list, and the item keeps its
 *   blocks under a new empty head;
 * - with an empty head there, the caret moves to the end of what comes
 *   before the item (into a new empty paragraph before the list, where
 *   nothing can take it).
 */
export function $collapseBlockListItemAtStart(
  item: BlockListItemNode,
  _selection: RangeSelection,
): boolean {
  if ($isNestedListNode(item)) {
    return false;
  }
  const list = item.getParentOrThrow();
  if ($isListItemNode(list.getParent())) {
    $handleOutdent(item);
    return true;
  }
  // An item made in this update has its head only once its transform ran.
  INTERNAL_$ensureHead(item);
  const children = item.getChildren();
  if (children.length > 1) {
    const head = children[0];
    const previous = item.getPreviousSibling();
    if (
      $isBlockListItemNode(previous) &&
      previous.getChildrenSize() > 1 &&
      !$isListNode(previous.getFirstChild())
    ) {
      previous.append(...children);
      item.remove();
      head.selectStart();
      return true;
    }
    if (!$isElementNode(head) || head.isEmpty()) {
      const before = previous !== null ? previous : list.getPreviousSibling();
      if ($isElementNode(before)) {
        before.selectEnd();
      } else {
        // Nothing to move the caret into (the start of the document, or a
        // block decorator before the list): an empty paragraph before the
        // list takes it.
        const paragraph = $createParagraphNode();
        list.insertBefore(paragraph);
        paragraph.select();
      }
      return true;
    }
    const previousSiblings = item.getPreviousSiblings();
    if (previousSiblings.length > 0) {
      const newList = $copyNode(list as ListNode);
      newList.append(...previousSiblings);
      list.insertBefore(newList);
    }
    if ($isParagraphNode(head)) {
      $copyListItemElementState(item, head);
    }
    list.insertBefore(head);
    // A new empty head: the block that is now first stays a block (made the
    // head, its text would move into the item's line, a copy for a
    // collaborative binding).
    item.splice(0, 0, [$createParagraphNode()]);
    head.selectStart();
    return true;
  }
  const blocks = children;
  const head = blocks[0];
  if ($isParagraphNode(head)) {
    $copyListItemElementState(item, head);
  }
  const nextSiblings = item.getNextSiblings();
  if (nextSiblings.length > 0) {
    const newList = $copyNode(list as ListNode);
    newList.append(...nextSiblings);
    list.insertAfter(newList);
  }
  let at: LexicalNode = list;
  for (const block of blocks) {
    at.insertAfter(block, false);
    at = block;
  }
  if (blocks.length > 0) {
    // The head becomes the block the item was: what the item carried for
    // its line (NodeState, such as a block id) goes with it.
    INTERNAL_$moveNodeState(item, blocks[0]);
  }
  item.remove();
  if (list.getChildrenSize() === 0) {
    list.remove();
  }
  if ($isElementNode(head)) {
    head.selectStart();
  }
  return true;
}

/**
 * Enter in a list item that holds blocks, the selection collapsed in its
 * head (or on the item):
 * - at the end of the head, a new item after the item, which keeps its
 *   blocks;
 * - at the start of a head that holds text, a new empty item before it;
 * - in the middle of the head, a new item before the item takes the text
 *   before the caret, and the item keeps the rest and its blocks (so that a
 *   collaborative binding stores the split as one new item, with no text or
 *   block copied).
 * Returns the item the caret is in afterwards.
 */
export function $splitBlockListItem(
  item: BlockListItemNode,
  selection: RangeSelection,
  restoreSelection = true,
): ListItemNode {
  const head = item.getFirstChild();
  const anchor = selection.anchor;
  const inHead =
    $isParagraphNode(head) &&
    (anchor.getNode().is(head) || head.isParentOf(anchor.getNode()));
  if (!inHead || !$isParagraphNode(head)) {
    const newItem = $copyNode(item);
    item.insertAfter(newItem, restoreSelection);
    newItem.selectStart();
    return newItem;
  }
  if (!selection.isCollapsed()) {
    selection.removeText();
  }
  const atEnd =
    head.isEmpty() ||
    (selection.anchor.type === 'element'
      ? selection.anchor.offset >= head.getChildrenSize()
      : isAtEndOfHead(head, selection));
  const atStart = !atEnd && isAtStartOfHead(head, selection);
  if (atEnd) {
    const newItem = $copyNode(item);
    item.insertAfter(newItem, restoreSelection);
    newItem
      .append(
        $createParagraphNode()
          .setTextFormat(selection.format)
          .setTextStyle(selection.style),
      )
      .selectStart();
    return newItem;
  }
  const before = $copyNode(item);
  // The item before keeps what the item showed: its checked state.
  before.setChecked(item.getChecked());
  if (item.getChecked()) {
    item.setChecked(false);
  }
  item.insertBefore(before);
  if (atStart) {
    before.append($createParagraphNode());
  } else {
    const [block, index] = INTERNAL_$removeTextAndSplitBlock(selection);
    const moved = head.is(block) ? head.getChildren().slice(0, index) : [];
    before.append($createParagraphNode().append(...moved));
  }
  head.selectStart();
  return item;
}

function isAtEndOfHead(head: ParagraphNode, selection: RangeSelection) {
  const node = selection.anchor.getNode();
  const last = head.getLastDescendant();
  if (last === null) {
    return true;
  }
  return (
    node.is(last) &&
    (!$isTextNode(node) ||
      selection.anchor.offset === node.getTextContentSize())
  );
}

function isAtStartOfHead(head: ParagraphNode, selection: RangeSelection) {
  const node = selection.anchor.getNode();
  const first = head.getFirstDescendant();
  return (
    selection.anchor.offset === 0 &&
    (first === null || node.is(first) || node.is(head))
  );
}

/**
 * Enter in a list item that holds blocks and is not empty (see
 * `$handleListInsertParagraph`):
 * - in its head, see {@link $splitBlockListItem};
 * - in an empty paragraph that is the item's last block, the paragraph is
 *   removed and a new item follows the item;
 * - anywhere else among its blocks, nothing here: the block is split as in
 *   any shadow root.
 */
export function $insertParagraphInBlockListItem(
  item: BlockListItemNode,
  selection: RangeSelection,
): boolean {
  const child = $childOfItem(item, selection.anchor.getNode());
  if (child === null || child.is(item.getFirstChild())) {
    if (child === null && !selection.anchor.getNode().is(item)) {
      return false;
    }
    $splitBlockListItem(item, selection);
    return true;
  }
  if (
    $isParagraphNode(child) &&
    child.isEmpty() &&
    child.getNextSibling() === null
  ) {
    const newItem = $copyNode(item);
    item.insertAfter(newItem);
    child.remove();
    newItem
      .append(
        $createParagraphNode()
          .setTextFormat(selection.format)
          .setTextStyle(selection.style),
      )
      .selectStart();
    return true;
  }
  return false;
}

/**
 * Replaces a list item that holds blocks with `replaceWithNode`. Another
 * list item replaces it as before; any other node (a heading, from
 * `$setBlocksType`) splits the list as before, and with `includeChildren`
 * takes the head's content, the other blocks following it.
 */
export function $replaceBlockListItem<N extends LexicalNode>(
  item: BlockListItemNode,
  replaceWithNode: N,
  includeChildren: boolean | undefined,
  superReplace: (node: LexicalNode, withChildren?: boolean) => LexicalNode,
): N {
  if ($isListItemNode(replaceWithNode) || !includeChildren) {
    return superReplace(replaceWithNode, includeChildren) as N;
  }
  const children = item.getChildren();
  const head = children[0];
  const rest = $isParagraphNode(head) ? children.slice(1) : children;
  superReplace(replaceWithNode, false);
  if ($isElementNode(replaceWithNode) && $isParagraphNode(head)) {
    replaceWithNode.append(...head.getChildren());
  }
  let at: LexicalNode = replaceWithNode;
  for (const block of rest) {
    at.insertAfter(block, false);
    at = block;
  }
  return replaceWithNode;
}
