/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ListExtension} from './LexicalListExtension';

import {getPeerDependencyFromEditor} from '@lexical/extension';
import invariant from '@lexical/internal/invariant';
import {
  $findMatchingParent,
  $getEditor,
  $isDecoratorNode,
  $isElementNode,
  $isParagraphNode,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type Spread,
} from 'lexical';

import {
  $isListItemNode,
  $isListNode,
  type ListItemNode,
  type ListNode,
} from './';

/**
 * Checks the depth of listNode from the root node.
 * @param listNode - The ListNode to be checked.
 * @returns The depth of the ListNode.
 */
export function $getListDepth(listNode: ListNode): number {
  let depth = 1;
  let parent = listNode.getParent();

  while (parent != null) {
    if ($isListItemNode(parent)) {
      const parentList = parent.getParent();

      if ($isListNode(parentList)) {
        depth++;
        parent = parentList.getParent();
        continue;
      }
      invariant(false, 'A ListItemNode must have a ListNode for a parent.');
    }

    return depth;
  }

  return depth;
}

/**
 * Finds the nearest ancestral ListNode and returns it, throws an invariant if listItem is not a ListItemNode.
 * @param listItem - The node to be checked.
 * @returns The ListNode found.
 */
export function $getTopListNode(listItem: LexicalNode): ListNode {
  const parentList = listItem.getParent();

  if (!$isListNode(parentList)) {
    invariant(false, 'A ListItemNode must have a ListNode for a parent.');
  }

  let list: ListNode = parentList;
  let parent: ElementNode | null = parentList;

  while (parent !== null) {
    parent = parent.getParent();

    if ($isListNode(parent)) {
      list = parent;
    }
  }

  return list;
}

/**
 * Checks if listItem has no child ListNodes and has no ListItemNode ancestors with siblings.
 * @param listItem - the ListItemNode to be checked.
 * @returns true if listItem has no child ListNode and no ListItemNode ancestors with siblings, false otherwise.
 */
export function $isLastItemInList(listItem: ListItemNode): boolean {
  let isLast = true;
  if ($isWrapperListItemNode(listItem)) {
    return false;
  }
  let parent: ElementNode | null = listItem;

  while (parent !== null) {
    if ($isListItemNode(parent)) {
      if (parent.getNextSiblings().length > 0) {
        isLast = false;
      }
    }

    parent = parent.getParent();
  }

  return isLast;
}

/**
 * A recursive Depth-First Search (Postorder Traversal) that finds all of a node's children
 * that are of type ListItemNode and returns them in an array.
 * @param node - The ListNode to start the search.
 * @returns An array containing all nodes of type ListItemNode found.
 */
// This should probably be $getAllChildrenOfType
export function $getAllListItems(node: ListNode): ListItemNode[] {
  let listItemNodes: ListItemNode[] = [];
  const listChildren: ListItemNode[] = node
    .getChildren()
    .filter($isListItemNode);

  for (let i = 0; i < listChildren.length; i++) {
    const listItemNode = listChildren[i];
    const firstChild = listItemNode.getFirstChild();

    if ($isListNode(firstChild)) {
      listItemNodes = listItemNodes.concat($getAllListItems(firstChild));
    } else {
      listItemNodes.push(listItemNode);
    }
  }

  return listItemNodes;
}

const NestedListNodeBrand: unique symbol = Symbol.for(
  '@lexical/NestedListNodeBrand',
);

/**
 * Checks to see if the passed node is a ListItemNode and has a ListNode as a child.
 * @param node - The node to be checked.
 * @returns true if the node is a ListItemNode and has a ListNode child, false otherwise.
 */
export function $isNestedListNode(
  node: LexicalNode | null | undefined,
): node is Spread<
  {getFirstChild(): ListNode; [NestedListNodeBrand]: never},
  ListItemNode
> {
  return $isListItemNode(node) && $isListNode(node.getFirstChild());
}

/**
 * Traverses up the tree and returns the first ListItemNode found.
 * @param node - Node to start the search.
 * @returns The first ListItemNode found, or null if none exist.
 */
export function $findNearestListItemNode(
  node: LexicalNode,
): ListItemNode | null {
  const matchingParent = $findMatchingParent(node, parent =>
    $isListItemNode(parent),
  );
  return matchingParent as ListItemNode | null;
}

/**
 * Takes a deeply nested ListNode or ListItemNode and traverses up the branch to delete the first
 * ancestral ListNode (which could be the root ListNode) or ListItemNode with siblings, essentially
 * bringing the deeply nested node up the branch once. Would remove sublist if it has siblings.
 * Should not break ListItem -> List -> ListItem chain as empty List/ItemNodes should be removed on .remove().
 * @param sublist - The nested ListNode or ListItemNode to be brought up the branch.
 */
export function $removeHighestEmptyListParent(
  sublist: ListItemNode | ListNode,
) {
  // Nodes may be repeatedly indented, to create deeply nested lists that each
  // contain just one bullet.
  // Our goal is to remove these (empty) deeply nested lists. The easiest
  // way to do that is crawl back up the tree until we find a node that has siblings
  // (e.g. is actually part of the list contents) and delete that, or delete
  // the root of the list (if no list nodes have siblings.)
  let emptyListPtr = sublist;

  while (
    emptyListPtr.getNextSibling() == null &&
    emptyListPtr.getPreviousSibling() == null
  ) {
    const parent = emptyListPtr.getParent();

    if (parent == null || !($isListItemNode(parent) || $isListNode(parent))) {
      break;
    }

    emptyListPtr = parent;
  }

  emptyListPtr.remove();
}

/**
 * Calculates the start value for a new list created by splitting an existing list.
 */
export function $getNewListStart(
  list: ListNode,
  listItem: ListItemNode,
): number {
  // The split-off list continues from the number the split point was rendered
  // with. That is the item's value, not its index: `updateChildrenListItemValue`
  // deliberately does not advance the counter for items that only wrap a nested
  // list, so index and value diverge as soon as the list has a sublist.
  return listItem.getValue();
}

const NO_BLOCK_ITEM_TYPES: ReadonlySet<string> = new Set();

// One reader per editor: the extension set is fixed after build, so the
// dependency lookup happens once and every later check is a WeakMap get and
// a signal peek.
const blockItemTypeReaders = new WeakMap<
  LexicalEditor,
  () => ReadonlySet<string>
>();

/**
 * The block types `editor`'s list items may hold as a block item (see
 * {@link $isBlockListItem}): `ListConfig.blockItemTypes`, read from
 * `ListExtension`'s output. Empty for an editor built without the extension.
 */
function getBlockItemTypes(editor: LexicalEditor): ReadonlySet<string> {
  let reader = blockItemTypeReaders.get(editor);
  if (reader === undefined) {
    const dep = getPeerDependencyFromEditor<typeof ListExtension>(
      editor,
      '@lexical/list/List',
    );
    if (dep === undefined) {
      reader = () => NO_BLOCK_ITEM_TYPES;
    } else {
      let last: readonly string[] | undefined;
      let types = NO_BLOCK_ITEM_TYPES;
      reader = () => {
        // A config written whole without this key has no signal for it.
        const signal = dep.output.blockItemTypes;
        const value = signal === undefined ? undefined : signal.peek();
        if (value !== last) {
          last = value;
          types =
            value === undefined || value.length === 0
              ? NO_BLOCK_ITEM_TYPES
              : new Set(value);
        }
        return types;
      };
    }
    blockItemTypeReaders.set(editor, reader);
  }
  return reader();
}

/**
 * Whether `editor`'s list items may hold any block item (its
 * `ListConfig.blockItemTypes` names a type). Without one, nothing about
 * lists changes. Default: the active editor.
 */
export function $hasBlockListItemTypes(
  editor: LexicalEditor = $getEditor(),
): boolean {
  return getBlockItemTypes(editor).size > 0;
}

/**
 * Whether `editor`'s list items may hold `node` as a block item: a block
 * (not inline, not a paragraph, not a list) whose type the editor's
 * `ListConfig.blockItemTypes` names. Default: the active editor.
 */
export function $canBeBlockListItemChild(
  node: LexicalNode,
  editor?: LexicalEditor,
): boolean {
  if ($isListNode(node) || $isParagraphNode(node)) {
    return false;
  }
  if (!$isElementNode(node) && !$isDecoratorNode(node)) {
    return false;
  }
  if (node.isInline()) {
    return false;
  }
  // Resolved only for a block that could be one, so text and paragraphs (every
  // ordinary item) never ask for an editor.
  const target = editor || $activeEditorOrNull();
  return target !== null && getBlockItemTypes(target).has(node.getType());
}

/**
 * The active editor, or null in a read of a state with no editor
 * (`editorState.read(fn)` without `{editor}`), where Lexical has no
 * non-throwing way to ask.
 */
function $activeEditorOrNull(): LexicalEditor | null {
  try {
    return $getEditor();
  } catch (_e) {
    return null;
  }
}

/**
 * Checks whether the node is a block item: a ListItemNode whose only child
 * is a block it may hold (a table, a code block; see
 * `ListConfig.blockItemTypes`). Like a nested list's wrapper item, a block
 * item belongs to the item before it: it has no marker of its own and takes
 * no number. Reads `editor`'s configuration, by default the active editor's;
 * in a read of a state with no editor (`editorState.read(fn)` without
 * `{editor}`) it is false, as no list there keeps a block.
 */
export function $isBlockListItem(
  node: LexicalNode | null | undefined,
  editor?: LexicalEditor,
): boolean {
  if (!$isListItemNode(node) || node.getChildrenSize() !== 1) {
    return false;
  }
  const child = node.getFirstChild();
  return child !== null && $canBeBlockListItemChild(child, editor);
}

const WrapperListItemNodeBrand: unique symbol = Symbol.for(
  '@lexical/WrapperListItemNodeBrand',
);

/**
 * Checks whether the node is a list item that draws no row of its own: a
 * nested list's wrapper item (see {@link $isNestedListNode}) or a block item
 * (see {@link $isBlockListItem}). Such an item belongs to the item before
 * it: it has no marker, checkbox or number of its own.
 */
export function $isWrapperListItemNode(
  node: LexicalNode | null | undefined,
): node is Spread<{[WrapperListItemNodeBrand]: never}, ListItemNode> {
  return $isNestedListNode(node) || $isBlockListItem(node);
}
