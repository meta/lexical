/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ListType} from './LexicalListNode';

import invariant from '@lexical/internal/invariant';
import {$getNearestNodeOfType} from '@lexical/utils';
import {
  $copyNode,
  $createParagraphNode,
  $findMatchingParent,
  $getChildCaretAtIndex,
  $getEditor,
  $getSelection,
  $getSlotHost,
  $isBlockContainer,
  $isElementNode,
  $isLeafNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $normalizeCaret,
  $setPointFromCaret,
  ElementNode,
  INTERNAL_$ensureHead,
  INTERNAL_$isBlock,
  INTERNAL_$moveNodeState,
  INTERNAL_isInlineContent,
  INTERNAL_isNodeStructureEnforced,
  type LexicalNode,
  type NodeKey,
  type ParagraphNode,
  type RangeSelection,
} from 'lexical';

import {
  $createListItemNode,
  $createListNode,
  $getTaskListItemChecked,
  $isListItemNode,
  $isListNode,
  $setTaskListItemChecked,
  ListItemNode,
  type ListNode,
} from './';
import {
  $getListItemHead,
  $insertParagraphInBlockListItem,
  $isBlockListItemNode,
  $isEmptyBlockListItem,
  $isListItemHead,
} from './blockListItem';
import {
  $getAllListItems,
  $getNewListStart,
  $getTopListNode,
  $isNestedListNode,
  $isOnlyNestedListNode,
  $removeHighestEmptyListParent,
} from './utils';

function $isSelectingEmptyListItem(
  anchorNode: ListItemNode | LexicalNode,
  nodes: LexicalNode[],
): boolean {
  // The empty head of an item that holds nothing else stands for the item.
  const item = $emptyBlockListItemOfHead(anchorNode);
  if (item !== null) {
    return (
      nodes.length === 0 || (nodes.length === 1 && anchorNode.is(nodes[0]))
    );
  }
  return (
    $isListItemNode(anchorNode) &&
    (nodes.length === 0 ||
      (nodes.length === 1 &&
        anchorNode.is(nodes[0]) &&
        anchorNode.getChildrenSize() === 0))
  );
}

/**
 * The item `node` is the head of, when it is an empty item that holds blocks
 * (its head empty, nothing after it), or null.
 */
function $emptyBlockListItemOfHead(node: LexicalNode): ListItemNode | null {
  if (!$isListItemHead(node) || !node.isEmpty()) {
    return null;
  }
  const item = node.getParentOrThrow();
  return $isBlockListItemNode(item) && item.getChildrenSize() === 1
    ? item
    : null;
}

/**
 * Build the ListNode that replaces `list` when its type is changed. The
 * replacement stands in for the same list, so it is a copy — carrying the
 * direction, format, style, indent and start the original was given — rather
 * than a default-constructed ListNode. Every other place a ListNode is
 * replaced by an equivalent one ({@link $handleIndent},
 * {@link $handleOutdent}, {@link ListItemNode.replace}, …) uses `$copyNode`
 * for the same reason.
 */
function $newListFrom(list: ElementNode, listType: ListType): ListNode {
  return $isListNode(list)
    ? $copyNode(list).setListType(listType)
    : $createListNode(listType);
}

/**
 * A list command makes the whole list one kind. In a check list every item is
 * a task (the ListItemNode transform keeps the ticks of former task items);
 * any other list makes its task items plain items.
 */
function $resetTaskItems(list: ListNode, start = 0): void {
  if (list.getListType() === 'check') {
    return;
  }
  for (const child of list.getChildren().slice(start)) {
    if (
      $isListItemNode(child) &&
      $getTaskListItemChecked(child) !== undefined
    ) {
      $setTaskListItemChecked(child, undefined);
    }
  }
}

/**
 * Whether this command has already converted the list with `key`, where
 * `converted` holds the number of items each converted list had when last
 * seen. A list merged into one of them later in the command (see
 * {@link $createListOrMerge}) appends its items, which are made the same kind
 * here.
 */
function $isConvertedList(
  list: ListNode,
  converted: Map<NodeKey, number>,
): boolean {
  const key = list.getKey();
  const size = converted.get(key);
  if (size === undefined) {
    return false;
  }
  if (list.getChildrenSize() > size) {
    $resetTaskItems(list, size);
    converted.set(key, list.getChildrenSize());
  }
  return true;
}

/**
 * Inserts a new ListNode. If the selection's anchor node is an empty ListItemNode and is a child of
 * a block container (the root, a shadow root, or a declared container, see {@link lexical!$isBlockContainer}),
 * it will replace the ListItemNode with a ListNode and the old ListItemNode.
 * Otherwise it will replace its parent with a new ListNode and re-insert the ListItemNode and any previous children.
 * If the selection's anchor node is not an empty ListItemNode, it will add a new ListNode or merge an existing ListNode,
 * unless the node is a leaf node, in which case it will attempt to find a ListNode up the branch and replace it with
 * a new ListNode, or create a new ListNode at the nearest block container.
 * @param listType - The type of list, "number" | "bullet" | "check".
 */
export function $insertList(listType: ListType): void {
  const selection = $getSelection();

  if (selection !== null) {
    let nodes = selection.getNodes();
    if ($isRangeSelection(selection)) {
      const [anchor] = selection.getStartEndPoints();
      const anchorNode = anchor.getNode();
      const anchorNodeParent = anchorNode.getParent();

      if ($isBlockContainer(anchorNode)) {
        const firstChild = anchorNode.getFirstChild();
        if (firstChild) {
          nodes = firstChild.selectStart().getNodes();
        } else {
          const paragraph = $createParagraphNode();
          anchorNode.append(paragraph);
          nodes = paragraph.select().getNodes();
        }
      } else if ($isSelectingEmptyListItem(anchorNode, nodes)) {
        const emptyItem = $emptyBlockListItemOfHead(anchorNode);
        if (emptyItem !== null) {
          // As for an empty item below: its list changes type.
          const parent = emptyItem.getParentOrThrow();
          if ($getSlotHost(parent) === null) {
            const list = $newListFrom(parent, listType);
            append(list, parent.getChildren());
            $resetTaskItems(list);
            parent.replace(list);
          }
          return;
        }
        if ($isBlockContainer(anchorNodeParent)) {
          const list = $createListNode(listType);
          anchorNode.replace(list);
          const listItem = $createListItemNode();
          if ($isElementNode(anchorNode)) {
            listItem.setFormat(anchorNode.getFormatType());
            listItem.setIndent(anchorNode.getIndent());
          }
          list.append(listItem);
        } else if ($isListItemNode(anchorNode)) {
          const parent = anchorNode.getParentOrThrow();
          // A named-slot value has no __parent (its up-link is __slotHost);
          // its slot assignment is managed by the node or extension that
          // owns the slot, so converting it is a no-op rather than a
          // replace (which would throw).
          if ($getSlotHost(parent) === null) {
            const list = $newListFrom(parent, listType);
            append(list, parent.getChildren());
            $resetTaskItems(list);
            parent.replace(list);
          }
        }

        return;
      }
    }

    const handled = new Set();
    // The lists this command created, with their number of items.
    const converted = new Map<NodeKey, number>();
    const kept = $keptTops(nodes);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];

      if ($isBlockOfListItem(node)) {
        // A block of an item that holds blocks (its head or a block after
        // it) stands for the item: its list changes type (an empty block
        // included, which the branch below would make a list of its own).
        const list = node.getParentOrThrow().getParentOrThrow();
        const listKey = list.getKey();
        if (
          $isListNode(list) &&
          !$isConvertedList(list, converted) &&
          !handled.has(listKey) &&
          $getSlotHost(list) === null
        ) {
          const newListNode = $newListFrom(list, listType);
          append(newListNode, list.getChildren());
          $resetTaskItems(newListNode);
          list.replace(newListNode);
          handled.add(listKey);
          // The selected nodes that follow are now in the new list.
          converted.set(newListNode.getKey(), newListNode.getChildrenSize());
        }
        continue;
      }

      if (
        $isElementNode(node) &&
        node.isEmpty() &&
        !$isListItemNode(node) &&
        // An empty container the selection passes over stays a container.
        !$isBlockContainer(node) &&
        // A named-slot value's slot assignment is managed by the node or
        // extension that owns the slot, so it is not eligible for list
        // conversion (see $setBlocksType).
        $getSlotHost(node) === null &&
        !handled.has(node.getKey())
      ) {
        $createListOrMerge(node, listType);
        continue;
      }

      let parent = $isLeafNode(node)
        ? node.getParent()
        : $isListItemNode(node) && node.isEmpty()
          ? node
          : null;

      while (parent != null) {
        if ($isBlockContainer(parent)) {
          // A block in a container (a decorator selected in a callout) is
          // not converted, and neither is its container.
          break;
        }
        const parentKey = parent.getKey();

        if ($isListNode(parent)) {
          // A list occupying a named slot is left as-is — its slot
          // assignment is managed by the node or extension that owns the
          // slot.
          if (
            !$isConvertedList(parent, converted) &&
            !handled.has(parentKey) &&
            $getSlotHost(parent) === null
          ) {
            const newListNode = $newListFrom(parent, listType);
            append(newListNode, parent.getChildren());
            $resetTaskItems(newListNode);
            parent.replace(newListNode);
            handled.add(parentKey);
            // The selected nodes that follow are now in the new list.
            converted.set(newListNode.getKey(), newListNode.getChildrenSize());
          }

          break;
        } else {
          const nextParent = parent.getParent();

          if ($isBlockOfListItem(parent) && nextParent !== null) {
            // A block of an item stands for the item: its list is the one
            // to change.
            parent = nextParent.getParent();
            continue;
          }

          if ($isBlockContainer(nextParent)) {
            const target = $listTarget(parent, node, kept);
            if (target !== null && !handled.has(target.getKey())) {
              handled.add(target.getKey());
              $createListOrMerge(target, listType);
            }
            break;
          }

          parent = nextParent;
        }
      }
    }
  }
}

/**
 * Whether `node` is a block of a list item that holds blocks (its head or a
 * block after it, not a nested list).
 */
function $isBlockOfListItem(node: LexicalNode): node is ElementNode {
  return (
    $isElementNode(node) &&
    !$isListNode(node) &&
    $isBlockListItemNode(node.getParent())
  );
}

/**
 * Whether a list item can hold `node` where NodeStructureExtension enforces
 * declared structure: inline content as the normalization counts it, a
 * list, or a plain paragraph (which becomes a line of the item). Anything
 * else is lifted out of the item.
 */
function $isListItemContent(node: LexicalNode): boolean {
  return (
    INTERNAL_isInlineContent(node) ||
    $isListNode(node) ||
    ($isParagraphNode(node) && !node.isShadowRoot())
  );
}

/**
 * Where NodeStructureExtension enforces declared structure: for the node in
 * the nearest block container that holds each selected node, whether it
 * stays and only the blocks holding the selected text inside it become lists
 * (see {@link $listTarget}). Decided for the whole command before anything
 * is converted, so that every selected block of one node is treated alike,
 * whichever is converted first.
 */
function $keptTops(nodes: LexicalNode[]): Map<NodeKey, boolean> {
  const kept = new Map<NodeKey, boolean>();
  if (!INTERNAL_isNodeStructureEnforced($getEditor())) {
    return kept;
  }
  for (const node of nodes) {
    let top: LexicalNode | null = node;
    while (top !== null && !$isBlockContainer(top.getParent())) {
      top = top.getParent();
    }
    if (
      $isElementNode(top) &&
      !$isBlockContainer(top) &&
      !kept.has(top.getKey())
    ) {
      kept.set(top.getKey(), !top.getChildren().every($isListItemContent));
    }
  }
  return kept;
}

/**
 * The node `$insertList` turns into a list item for the selected `leaf`,
 * where `top` is its ancestor in the nearest block container, or null for
 * none.
 *
 * Usually `top` itself. But where NodeStructureExtension enforces declared
 * structure and `top` also holds a block a list item cannot hold (a quote, a
 * box), as decided in `kept` (see {@link $keptTops}), turning `top` into a
 * list item would not work: the normalization lifts that block back out of
 * the item, with the selected text, and drops the empty list. So `top` stays
 * where it is, and the block holding the selected text (a paragraph, a
 * heading, a quote) becomes the list instead, in place, inside `top`.
 */
function $listTarget(
  top: ElementNode,
  leaf: LexicalNode,
  kept: Map<NodeKey, boolean>,
): ElementNode | null {
  if (!INTERNAL_isNodeStructureEnforced($getEditor())) {
    return top;
  }
  let keep = kept.get(top.getKey());
  if (keep === undefined) {
    keep = !top.getChildren().every($isListItemContent);
    kept.set(top.getKey(), keep);
  }
  if (!keep) {
    return top;
  }
  // The block that holds the selected text, never inline content (the
  // character limit's OverflowNode is a block to INTERNAL_$isBlock).
  const block = $findMatchingParent(
    leaf,
    n => INTERNAL_$isBlock(n) && !INTERNAL_isInlineContent(n),
  );
  return $isElementNode(block) ? block : null;
}

function append(node: ElementNode, nodesToAppend: LexicalNode[]) {
  node.splice(node.getChildrenSize(), 0, nodesToAppend);
}

function $createListOrMerge(node: ElementNode, listType: ListType): ListNode {
  if ($isListNode(node)) {
    return node;
  }

  const previousSibling = node.getPreviousSibling();
  const nextSibling = node.getNextSibling();
  const listItem = $createListItemNode();
  // An item that holds blocks takes a paragraph itself as its head, so the
  // paragraph keeps its key (a collaborative binding stores the change as a
  // new list item line, with no text copied).
  const keepsNode =
    $isBlockListItemNode(listItem) &&
    $isParagraphNode(node) &&
    !node.isShadowRoot();
  if (!keepsNode) {
    append(listItem, node.getChildren());
  }

  let targetList;
  if (
    $isListNode(previousSibling) &&
    listType === previousSibling.getListType()
  ) {
    previousSibling.append(listItem);
    // if the same type of list is on both sides, merge them.
    if ($isListNode(nextSibling) && listType === nextSibling.getListType()) {
      append(previousSibling, nextSibling.getChildren());
      nextSibling.remove();
    }
    targetList = previousSibling;
  } else if (
    $isListNode(nextSibling) &&
    listType === nextSibling.getListType()
  ) {
    nextSibling.getFirstChildOrThrow().insertBefore(listItem);
    targetList = nextSibling;
  } else {
    const list = $createListNode(listType);
    list.append(listItem);
    if (keepsNode) {
      node.insertBefore(list);
    } else {
      node.replace(list);
    }
    targetList = list;
  }
  // listItem needs to be attached to root prior to setting indent
  listItem.setFormat(node.getFormatType());
  listItem.setIndent(node.getIndent());

  // Preserve element-anchored selections by updating them to anchor to the listItem instead of the listNode.
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    if (targetList.getKey() === selection.anchor.key) {
      selection.anchor.set(
        listItem.getKey(),
        selection.anchor.offset,
        'element',
      );
    }
    if (targetList.getKey() === selection.focus.key) {
      selection.focus.set(listItem.getKey(), selection.focus.offset, 'element');
    }
  }

  if (keepsNode) {
    listItem.append(node);
  } else {
    node.remove();
  }

  return targetList;
}

/**
 * A recursive function that goes through each list and their children, including nested lists,
 * appending list2 children after list1 children and updating ListItemNode values.
 * @param list1 - The first list to be merged.
 * @param list2 - The second list to be merged.
 */
export function mergeLists(list1: ListNode, list2: ListNode): void {
  joinLists(list1, list2, false);
}

function joinLists(
  list1: ListNode,
  list2: ListNode,
  normalizing: boolean,
): void {
  mergeNestedListsAtSeam(
    list1.getLastChild(),
    list2.getFirstChild(),
    normalizing,
  );

  const toMerge = list2.getChildren();
  if (toMerge.length > 0) {
    list1.append(...toMerge);
  }

  list2.remove();
}

/**
 * Where two lists meet (`listItem1` the last item of the first, `listItem2`
 * the first item of the second), join two items that only wrap nested lists
 * of the same type into one. An item that holds anything else is left as it
 * is: joined, what follows the nested list would be removed with the second
 * item, or come after the second list's items.
 *
 * `normalizing` is for the node structure normalization
 * (`NodeStructureExtension`).
 *
 * @internal
 */
export function mergeNestedListsAtSeam(
  listItem1: LexicalNode | null,
  listItem2: LexicalNode | null,
  normalizing = false,
): void {
  if (
    listItem1 &&
    listItem2 &&
    $isOnlyNestedListNode(listItem1) &&
    $isOnlyNestedListNode(listItem2) &&
    // A nested <ul> must not swallow a nested <ol>, same rule as
    // mergeNextSiblingListIfSameType applies at the top level.
    listItem1.getFirstChild().getListType() ===
      listItem2.getFirstChild().getListType()
  ) {
    joinLists(
      listItem1.getFirstChild(),
      listItem2.getFirstChild(),
      normalizing,
    );
    if (!normalizing) {
      listItem2.remove();
      return;
    }
    // ElementNode's own remove. The normalization calls this once the second
    // list's items are already in the first, so ListItemNode.remove would
    // also join the item after this one, which mergeLists (joining at the
    // seam before it moves them) never does.
    ElementNode.prototype.remove.call(listItem2);
  }
}

/**
 * Searches for the nearest ancestral ListNode and removes it. If selection is an empty ListItemNode
 * it will remove the whole list, including the ListItemNode. For each ListItemNode in the ListNode,
 * removeList will also generate new ParagraphNodes in the removed ListNode's place. Any child node
 * inside a ListItemNode will be appended to the new ParagraphNodes.
 */
export function $removeList(): void {
  const selection = $getSelection();

  if ($isRangeSelection(selection)) {
    const listNodes = new Set<ListNode>();
    const nodes = selection.getNodes();
    const anchorNode = selection.anchor.getNode();

    if ($isSelectingEmptyListItem(anchorNode, nodes)) {
      listNodes.add(
        $getTopListNode($emptyBlockListItemOfHead(anchorNode) || anchorNode),
      );
    } else {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];

        if ($isLeafNode(node)) {
          const listItemNode = $getNearestNodeOfType(node, ListItemNode);

          if (listItemNode != null) {
            listNodes.add($getTopListNode(listItemNode));
          }
        }
      }
    }

    for (const listNode of listNodes) {
      // A list occupying a named slot is left as-is: unwinding it would
      // insert siblings through the tree API (which would throw) and vacate
      // a slot whose assignment is managed by the node or extension that
      // owns it.
      if ($getSlotHost(listNode) !== null) {
        continue;
      }
      let insertionPoint: LexicalNode = listNode;

      $splitAfterNestedLists(listNode);
      const listItems = $getAllListItems(listNode);

      for (const listItemNode of listItems) {
        if ($isBlockListItemNode(listItemNode)) {
          // The head becomes the paragraph (it keeps its key, so the text in
          // it stays where it is), and the item's other blocks follow it.
          insertionPoint = $unwrapBlockListItem(
            listItemNode,
            insertionPoint,
            selection,
          );
          continue;
        }
        const paragraph = $createParagraphNode()
          .setTextStyle(selection.style)
          .setTextFormat(selection.format);

        // The paragraph stands in for the list item, so it keeps the item's own
        // element state. $createListOrMerge does the mirror image of this on the
        // way in — it copies the block's format and indent onto the list item it
        // creates — and the importers and ListItemNode.exportDOM round-trip the
        // direction and style, so dropping them here loses state the user set.
        paragraph
          .setFormat(listItemNode.getFormatType())
          .setIndent(listItemNode.getIndent())
          .setDirection(listItemNode.getDirection())
          .setStyle(listItemNode.getStyle());

        append(paragraph, listItemNode.getChildren());

        insertionPoint.insertAfter(paragraph);
        insertionPoint = paragraph;

        // Points in the item's children move with them. A point on the item
        // itself (an empty item, or a caret beside an inline decorator) moves
        // to the same offset in the paragraph, which holds the same children
        // in the same order.
        if (listItemNode.__key === selection.anchor.key) {
          $setPointFromCaret(
            selection.anchor,
            $normalizeCaret(
              $getChildCaretAtIndex(paragraph, selection.anchor.offset, 'next'),
            ),
          );
        }
        if (listItemNode.__key === selection.focus.key) {
          $setPointFromCaret(
            selection.focus,
            $normalizeCaret(
              $getChildCaretAtIndex(paragraph, selection.focus.offset, 'next'),
            ),
          );
        }

        listItemNode.remove();
      }
      listNode.remove();
    }
  }
}

/**
 * Gives what an item of `list` (or of a list in it) holds after a nested list
 * an item of its own, in the same order: each further list one, and what is
 * between them one. `$getAllListItems` reads an item whose first child is a
 * list as that list alone.
 */
function $splitAfterNestedLists(list: ListNode): void {
  for (const item of list.getChildren()) {
    if (!$isNestedListNode(item)) {
      continue;
    }
    $splitAfterNestedLists(item.getFirstChild());
    const rest = item.getChildren().slice(1);
    $keepPointsBeside(item, () => {
      let last: ListItemNode = item;
      let inList = true;
      for (const child of rest) {
        const isList = $isListNode(child);
        if (isList || inList) {
          const next = $copyNode(last);
          last.insertAfter(next);
          last = next;
        }
        last.append(child);
        if (isList) {
          $splitAfterNestedLists(child);
        }
        inList = isList;
      }
    });
  }
}

/**
 * Keeps the selection's points on `item` itself (a caret beside an inline
 * decorator) next to the same child when `$move` moves children out of it: the
 * one before the point or, if that is a list, the one after it.
 */
function $keepPointsBeside(item: ListItemNode, $move: () => void): void {
  const selection = $getSelection();
  const saved = $isRangeSelection(selection)
    ? [selection.anchor, selection.focus]
        .filter(point => point.key === item.getKey())
        .map(point => {
          const previous = item.getChildAtIndex(point.offset - 1);
          const next = item.getChildAtIndex(point.offset);
          const after = previous !== null && !(next && $isListNode(previous));
          return {after, child: after ? previous : next, point};
        })
    : [];
  $move();
  for (const {after, child, point} of saved) {
    const parent = child && child.getParent();
    if (child && parent) {
      const index = child.getIndexWithinParent() + (after ? 1 : 0);
      point.set(parent.getKey(), index, 'element');
    }
  }
}

/**
 * `$removeList` for an item that holds blocks: its head goes after
 * `insertionPoint` as a paragraph with the item's own element state, and its
 * other blocks after it. Returns the last node moved.
 */
function $unwrapBlockListItem(
  item: ListItemNode,
  insertionPoint: LexicalNode,
  selection: RangeSelection,
): LexicalNode {
  INTERNAL_$ensureHead(item);
  const children = item.getChildren();
  const head = $getListItemHead(item);
  const parent = insertionPoint.getParentOrThrow();
  if (head !== null) {
    head
      .setFormat(item.getFormatType())
      .setIndent(item.getIndent())
      .setDirection(item.getDirection())
      .setStyle(item.getStyle());
    if (head.isEmpty()) {
      head.setTextStyle(selection.style).setTextFormat(selection.format);
    }
  }
  let at = insertionPoint;
  for (const child of children) {
    at.insertAfter(child, false);
    at = child;
  }
  // A point on the item itself goes between the same blocks where they are
  // now (at the start, into the head).
  for (const point of [selection.anchor, selection.focus]) {
    if (point.key === item.getKey()) {
      const before = point.offset > 0 ? children[point.offset - 1] : null;
      if (before === null || before === undefined) {
        if (head !== null) {
          point.set(head.getKey(), 0, 'element');
        }
      } else {
        const index = before.getIndexWithinParent() + 1;
        point.set(parent.getKey(), index, 'element');
      }
    }
  }
  if (head !== null) {
    // The head becomes the block the item was: what the item carried for its
    // line (NodeState, such as a block id) goes with it.
    INTERNAL_$moveNodeState(item, head);
  }
  item.remove();
  return at;
}

/**
 * Takes the value of a child ListItemNode and makes it the value the ListItemNode
 * should be if it isn't already. Also ensures that checked is undefined if the
 * parent does not have a list type of 'check'.
 * @param list - The list whose children are updated.
 */
export function updateChildrenListItemValue(list: ListNode): void {
  const isNotChecklist = list.getListType() !== 'check';
  let value = list.getStart();
  for (const child of list.getChildren()) {
    if ($isListItemNode(child)) {
      if (child.getValue() !== value) {
        child.setValue(value);
      }
      if (isNotChecklist && child.getLatest().__checked != null) {
        child.setChecked(undefined);
      }
      if (!$isListNode(child.getFirstChild())) {
        value++;
      }
    }
  }
}

/**
 * Merge the next sibling list if same type.
 * <ul> will merge with <ul>, but NOT <ul> with <ol>.
 * @param list - The list whose next sibling should be potentially merged
 */
export function mergeNextSiblingListIfSameType(list: ListNode): void {
  const nextSibling = list.getNextSibling();
  if (
    $isListNode(nextSibling) &&
    list.getListType() === nextSibling.getListType()
  ) {
    mergeLists(list, nextSibling);
  }
}

/**
 * Adds an empty ListNode/ListItemNode chain at listItemNode, so as to
 * create an indent effect. Won't indent ListItemNodes that have a ListNode as
 * a child, but does merge sibling ListItemNodes if one has a nested ListNode.
 * @param listItemNode - The ListItemNode to be indented.
 */
export function $handleIndent(listItemNode: ListItemNode): void {
  // go through each node and decide where to move it.
  const removed = new Set<NodeKey>();

  if ($isNestedListNode(listItemNode) || removed.has(listItemNode.getKey())) {
    return;
  }

  const parent = listItemNode.getParent();

  const nextSibling = listItemNode.getNextSibling();
  const previousSibling = listItemNode.getPreviousSibling();
  // if there are nested lists on either side, merge them all together.

  if ($isNestedListNode(nextSibling) && $isNestedListNode(previousSibling)) {
    const innerList = previousSibling.getFirstChild();

    if ($isListNode(innerList)) {
      innerList.append(listItemNode);
      const nextInnerList = nextSibling.getFirstChild();

      if (
        $isOnlyNestedListNode(nextSibling) &&
        $isListNode(nextInnerList) &&
        // Only pull in the following sublist when it is the same kind of
        // list, otherwise it loses its listType.
        innerList.getListType() === nextInnerList.getListType()
      ) {
        const children = nextInnerList.getChildren();
        append(innerList, children);
        nextSibling.remove();
        removed.add(nextSibling.getKey());
      }
    }
  } else if ($isNestedListNode(nextSibling)) {
    // if the ListItemNode is next to a nested ListNode, merge them
    const innerList = nextSibling.getFirstChild();

    if ($isListNode(innerList)) {
      const firstChild = innerList.getFirstChild();

      if (firstChild !== null) {
        firstChild.insertBefore(listItemNode);
      }
    }
  } else if ($isNestedListNode(previousSibling)) {
    const innerList = previousSibling.getFirstChild();

    if ($isListNode(innerList)) {
      innerList.append(listItemNode);
    }
  } else {
    // otherwise, we need to create a new nested ListNode

    if ($isListNode(parent)) {
      const newListItem = $copyNode(listItemNode);
      const newList = $copyNode(parent);
      newListItem.append(newList);
      newList.append(listItemNode);

      if (previousSibling) {
        previousSibling.insertAfter(newListItem);
      } else if (nextSibling) {
        nextSibling.insertBefore(newListItem);
      } else {
        parent.append(newListItem);
      }
    }
  }
}

/**
 * Removes an indent by removing an empty ListNode/ListItemNode chain. An indented ListItemNode
 * has a great grandparent node of type ListNode, which is where the ListItemNode will reside
 * within as a child.
 * @param listItemNode - The ListItemNode to remove the indent (outdent).
 */
export function $handleOutdent(listItemNode: ListItemNode): void {
  // go through each node and decide where to move it.

  if ($isNestedListNode(listItemNode)) {
    return;
  }
  const parentList = listItemNode.getParent();
  const grandparentListItem = parentList ? parentList.getParent() : undefined;
  const greatGrandparentList = grandparentListItem
    ? grandparentListItem.getParent()
    : undefined;
  // If it doesn't have these ancestors, it's not indented.

  if (
    $isListNode(greatGrandparentList) &&
    $isListItemNode(grandparentListItem) &&
    $isListNode(parentList)
  ) {
    // The general outdent below assumes the wrapper item holds only the
    // nested list: it removes or replaces the wrapper when the item is the
    // list's only item or a middle one, which would delete what else the
    // wrapper holds. Only those cases take the outdent that keeps it.
    if (
      grandparentListItem.getChildrenSize() > 1 &&
      (parentList.getChildrenSize() === 1 ||
        (!listItemNode.is(parentList.getFirstChild()) &&
          !listItemNode.is(parentList.getLastChild())))
    ) {
      $outdentFromItemWithContent(
        listItemNode,
        parentList,
        grandparentListItem,
      );
      return;
    }
    // if it's the first child in it's parent list, insert it into the
    // great grandparent list before the grandparent
    const firstChild = parentList ? parentList.getFirstChild() : undefined;
    const lastChild = parentList ? parentList.getLastChild() : undefined;

    if (listItemNode.is(firstChild)) {
      grandparentListItem.insertBefore(listItemNode);

      if (parentList.isEmpty()) {
        grandparentListItem.remove();
      }
      // if it's the last child in it's parent list, insert it into the
      // great grandparent list after the grandparent.
    } else if (listItemNode.is(lastChild)) {
      grandparentListItem.insertAfter(listItemNode);

      if (parentList.isEmpty()) {
        grandparentListItem.remove();
      }
    } else {
      // otherwise, we need to split the siblings into two new nested lists
      const previousSiblingsListItem = $copyNode(listItemNode);
      const previousSiblingsList = $copyNode(parentList);
      previousSiblingsListItem.append(previousSiblingsList);
      listItemNode
        .getPreviousSiblings()
        .forEach(sibling => previousSiblingsList.append(sibling));
      const nextSiblingsListItem = $copyNode(listItemNode);
      const nextSiblingsList = $copyNode(parentList);
      nextSiblingsListItem.append(nextSiblingsList);
      append(nextSiblingsList, listItemNode.getNextSiblings());
      // put the sibling nested lists on either side of the grandparent list item in the great grandparent.
      grandparentListItem.insertBefore(previousSiblingsListItem);
      grandparentListItem.insertAfter(nextSiblingsListItem);
      // replace the grandparent list item (now between the siblings) with the outdented list item.
      grandparentListItem.replace(listItemNode);
    }
  }
}

/**
 * Outdents `listItemNode` out of `parentList` when the item that wraps that
 * list (`wrapper`) also holds other content (text beside the nested list, as a
 * paste into a nested list item can leave, or another nested list). The
 * general outdent assumes the wrapper holds only the nested list and
 * replaces or removes it, which would delete that content; here the wrapper
 * keeps what comes before the item, and the rest follows it in reading
 * order: the item, then its next siblings in a new nested list, then the
 * wrapper's content after `parentList` in a new item.
 */
function $outdentFromItemWithContent(
  listItemNode: ListItemNode,
  parentList: ListNode,
  wrapper: ListItemNode,
): void {
  const nextSiblings = listItemNode.getNextSiblings();
  const after = parentList.getNextSiblings();
  wrapper.insertAfter(listItemNode);
  let last: ListItemNode = listItemNode;
  if (nextSiblings.length > 0) {
    const nextSiblingsListItem = $copyNode(listItemNode);
    const nextSiblingsList = $copyNode(parentList);
    nextSiblingsListItem.append(nextSiblingsList);
    append(nextSiblingsList, nextSiblings);
    last.insertAfter(nextSiblingsListItem);
    last = nextSiblingsListItem;
  }
  if (after.length > 0) {
    const afterListItem = $copyNode(wrapper);
    last.insertAfter(afterListItem);
    append(afterListItem, after);
  }
  if (parentList.isEmpty()) {
    parentList.remove();
  }
  if (wrapper.isEmpty()) {
    wrapper.remove();
  }
}

/**
 * Attempts to insert a ParagraphNode at selection and selects the new node. The selection must contain a ListItemNode
 * or a node that does not already contain text. If its grandparent is the root/shadow root, it will get the ListNode
 * (which should be the parent node) and insert the ParagraphNode as a sibling to the ListNode. If the ListNode is
 * nested in a ListItemNode instead, it will add the ParagraphNode after the grandparent ListItemNode.
 * Throws an invariant if the selection is not a child of a ListNode.
 * @returns true if a ParagraphNode was inserted successfully, false if there is no selection
 * or the selection does not contain a ListItemNode or the node already holds text.
 */
export function $handleListInsertParagraph(
  restoreNumbering: boolean = false,
): boolean {
  const selection = $getSelection();

  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return false;
  }
  // Only run this code on empty list items (including whitespace-only)
  const anchor = selection.anchor.getNode();

  let listItem: ListItemNode | null = null;

  const blockItem = $findMatchingParent(anchor, $isBlockListItemNode);
  if (blockItem !== null) {
    // An item that holds blocks: Enter in its head is the item's (see
    // $insertParagraphInBlockListItem); in an empty one it leaves the list
    // as below.
    if (!$isEmptyBlockListItem(blockItem)) {
      return $insertParagraphInBlockListItem(blockItem, selection);
    }
    listItem = blockItem;
  } else if ($isListItemNode(anchor) && anchor.getChildrenSize() === 0) {
    // Truly empty list item (element selection)
    listItem = anchor;
  } else if ($isTextNode(anchor)) {
    // Check if the entire list item contains only whitespace text nodes
    const parentListItem = anchor.getParent();
    if (
      $isListItemNode(parentListItem) &&
      parentListItem
        .getChildren()
        .every(node => $isTextNode(node) && node.getTextContent().trim() === '')
    ) {
      listItem = parentListItem;
    }
  }

  if (listItem === null) {
    return false;
  }

  const topListNode = $getTopListNode(listItem);
  const parent = listItem.getParent();

  invariant(
    $isListNode(parent),
    'A ListItemNode must have a ListNode for a parent.',
  );

  const grandparent = parent.getParent();

  let replacementNode: ParagraphNode | ListItemNode;

  // A list item first: one that holds blocks is a shadow root too.
  if ($isListItemNode(grandparent)) {
    replacementNode = $copyNode(grandparent);
    grandparent.insertAfter(replacementNode);
  } else if ($isBlockContainer(grandparent)) {
    replacementNode = $createParagraphNode();
    topListNode.insertAfter(replacementNode);
  } else {
    return false;
  }
  replacementNode.setTextStyle(selection.style).setTextFormat(selection.format);
  const replacementHead = $isBlockListItemNode(replacementNode)
    ? replacementNode
        .append(
          $createParagraphNode()
            .setTextStyle(selection.style)
            .setTextFormat(selection.format),
        )
        .getFirstChild()
    : null;
  (replacementHead || replacementNode).selectStart();

  const nextSiblings = listItem.getNextSiblings();

  if (nextSiblings.length > 0) {
    const newStart = restoreNumbering ? $getNewListStart(parent, listItem) : 1;
    const newList = $copyNode(parent).setStart(newStart);

    if ($isListItemNode(replacementNode)) {
      const newListItem = $copyNode(replacementNode);
      newListItem.append(newList);
      replacementNode.insertAfter(newListItem);
    } else {
      replacementNode.insertAfter(newList);
    }
    newList.append(...nextSiblings);
  }

  // Don't leave hanging nested empty lists
  $removeHighestEmptyListParent(listItem);

  return true;
}
