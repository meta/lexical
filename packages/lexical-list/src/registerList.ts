/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $findMatchingParent,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_BEFORE_EDITOR,
  COMMAND_PRIORITY_BEFORE_LOW,
  COMMAND_PRIORITY_LOW,
  createCommand,
  DELETE_CHARACTER_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_BACKSPACE_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  mergeRegister,
  type NodeKey,
  type ParagraphNode,
  type RangeSelection,
  TextNode,
} from 'lexical';

import {
  $getListItemHead,
  $isBlockListItemNode,
  $isListItemHead,
} from './blockListItem';
import {
  $handleListInsertParagraph,
  $insertList,
  $removeList,
  updateChildrenListItemValue,
} from './formatList';
import {$isListItemNode, ListItemNode} from './LexicalListItemNode';
import {$isListNode, ListNode} from './LexicalListNode';
import {$getListDepth} from './utils';

export const UPDATE_LIST_START_COMMAND: LexicalCommand<{
  listNodeKey: NodeKey;
  newStart: number;
}> = createCommand('UPDATE_LIST_START_COMMAND');
export const INSERT_UNORDERED_LIST_COMMAND: LexicalCommand<void> =
  createCommand('INSERT_UNORDERED_LIST_COMMAND');
export const INSERT_ORDERED_LIST_COMMAND: LexicalCommand<void> = createCommand(
  'INSERT_ORDERED_LIST_COMMAND',
);
export const REMOVE_LIST_COMMAND: LexicalCommand<void> = createCommand(
  'REMOVE_LIST_COMMAND',
);

export interface RegisterListOptions {
  restoreNumbering?: boolean;
}

/**
 * The list item that a collapsed selection is at the very start of, reached
 * from the anchor through first children only, or null.
 */
function $getListItemAtCollapsedStart(
  selection: RangeSelection,
): ListItemNode | null {
  if (!selection.isCollapsed()) {
    return null;
  }
  const {anchor} = selection;
  if (anchor.offset !== 0) {
    return null;
  }
  let current: LexicalNode = anchor.getNode();
  while (!$isListItemNode(current)) {
    if (current.getPreviousSibling() !== null) {
      return null;
    }
    const parent = current.getParent();
    if (parent === null) {
      return null;
    }
    current = parent;
  }
  return current;
}

/**
 * Whether a collapsed selection is at the very start of the block that
 * follows the head of a list item that holds blocks.
 */
function $isAtStartOfBlockAfterHead(selection: RangeSelection): boolean {
  if (!selection.isCollapsed() || selection.anchor.offset !== 0) {
    return false;
  }
  let current: LexicalNode | null = selection.anchor.getNode();
  while (current !== null) {
    const parent: LexicalNode | null = current.getParent();
    if ($isBlockListItemNode(parent)) {
      return $isListItemHead(current.getPreviousSibling());
    }
    if (current.getPreviousSibling() !== null) {
      return false;
    }
    current = parent;
  }
  return false;
}

/**
 * A range can format the head without formatting its first run. Write the
 * line's derived format to both nodes together, or the head transform will
 * keep copying that range format back to the item.
 */
function $setLineFormat(
  item: ListItemNode,
  head: ParagraphNode | null,
  format: number,
  style: string,
): void {
  if (item.getTextStyle() !== style) {
    item.setTextStyle(style);
  }
  if (item.getTextFormat() !== format) {
    item.setTextFormat(format);
  }
  if (
    head &&
    (head.getTextFormat() !== format || head.getTextStyle() !== style)
  ) {
    head.setTextFormat(format).setTextStyle(style);
  }
}

export function registerList(
  editor: LexicalEditor,
  options?: RegisterListOptions,
): () => void {
  const removeListener = mergeRegister(
    editor.registerCommand(
      INSERT_ORDERED_LIST_COMMAND,
      () => {
        $insertList('number');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      UPDATE_LIST_START_COMMAND,
      payload => {
        const {listNodeKey, newStart} = payload;
        const listNode = $getNodeByKey(listNodeKey);
        if (!$isListNode(listNode)) {
          return false;
        }
        if (listNode.getListType() === 'number') {
          listNode.setStart(newStart);
          updateChildrenListItemValue(listNode);
        }
        return true;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      INSERT_UNORDERED_LIST_COMMAND,
      () => {
        $insertList('bullet');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      REMOVE_LIST_COMMAND,
      () => {
        $removeList();
        return true;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      INSERT_PARAGRAPH_COMMAND,
      () => {
        const shouldRestore = options && options.restoreNumbering;
        return $handleListInsertParagraph(!!shouldRestore);
      },
      COMMAND_PRIORITY_LOW,
    ),
    // Kept beside the DELETE_CHARACTER_COMMAND handler below: on iOS, rich
    // text's Backspace handler returns false without preventing the keydown,
    // and the beforeinput that follows removes the range across the items
    // without dispatching DELETE_CHARACTER_COMMAND, so this handler is what
    // collapses the item there.
    editor.registerCommand(
      KEY_BACKSPACE_COMMAND,
      event => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          return false;
        }
        const listItem = $getListItemAtCollapsedStart(selection);
        if (listItem !== null && listItem.collapseAtStart(selection)) {
          event.preventDefault();
          return true;
        }
        // The start of the block after an item's head: joined to the head, or
        // the caret moved (see RangeSelection.deleteCharacter), rather than
        // by the native deletion that follows the key on iOS.
        if ($isAtStartOfBlockAfterHead(selection)) {
          selection.deleteCharacter(true);
          event.preventDefault();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_BEFORE_EDITOR,
    ),
    // Deleting backward without a Backspace keydown (mac Ctrl+H, a
    // beforeinput deleteContentBackward that Lexical dispatches, or app code)
    // reaches this command directly, and RangeSelection.deleteCharacter would
    // delete across the start of the item instead (merging it into the
    // previous block, for example). Collapse it the way the Backspace handler
    // above does. BEFORE_LOW rather than BEFORE_EDITOR because a LOW
    // handler such as the one in useCharacterLimit performs the deletion
    // itself and stops propagation; the key path already runs ahead of it.
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      (isBackward, fromEditor) => {
        // A nested editor's deletion propagates here before that editor's own
        // EDITOR-priority handler runs; it is not about this editor's list.
        if (!isBackward || fromEditor !== editor) {
          return false;
        }
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          return false;
        }
        const listItem = $getListItemAtCollapsedStart(selection);
        return listItem !== null && listItem.collapseAtStart(selection);
      },
      COMMAND_PRIORITY_BEFORE_LOW,
    ),
    editor.registerNodeTransform(ListItemNode, node => {
      // An item that holds blocks keeps its text in its head.
      const head = $getListItemHead(node);
      const firstChild = (head || node).getFirstChild();
      if ($isTextNode(firstChild)) {
        $setLineFormat(
          node,
          head,
          firstChild.getFormat(),
          firstChild.getStyle(),
        );
      } else if (firstChild === null) {
        const selection = $getSelection();
        if (
          $isRangeSelection(selection) &&
          selection.isCollapsed() &&
          (node.is(selection.anchor.getNode()) ||
            selection.anchor.getNode().is(head))
        ) {
          $setLineFormat(node, head, selection.format, selection.style);
        }
      }
    }),
    editor.registerNodeTransform(TextNode, node => {
      const parent = node.getParent();
      // The text of an item that holds blocks is in its head.
      const listItemParentNode = $isListItemHead(parent)
        ? parent.getParent()
        : parent;
      if (
        parent !== null &&
        !parent.is(listItemParentNode) &&
        $isListItemNode(listItemParentNode) &&
        node.is(parent.getFirstChild())
      ) {
        const style = node.getStyle();
        const format = node.getFormat();
        if (
          style !== listItemParentNode.getTextStyle() ||
          format !== listItemParentNode.getTextFormat()
        ) {
          listItemParentNode.setTextStyle(style).setTextFormat(format);
        }
      } else if (
        $isListItemNode(listItemParentNode) &&
        node.is(listItemParentNode.getFirstChild())
      ) {
        const style = node.getStyle();
        const format = node.getFormat();
        if (
          style !== listItemParentNode.getTextStyle() ||
          format !== listItemParentNode.getTextFormat()
        ) {
          listItemParentNode.setTextStyle(style).setTextFormat(format);
        }
      }
    }),
  );
  return removeListener;
}

export function registerListStrictIndentTransform(
  editor: LexicalEditor,
): () => void {
  const $formatListIndentStrict = (listItemNode: ListItemNode): void => {
    const listNode = listItemNode.getParent();
    if ($isListNode(listItemNode.getFirstChild()) || !$isListNode(listNode)) {
      return;
    }

    const startingListItemNode = $findMatchingParent(
      listItemNode,
      node =>
        $isListItemNode(node) &&
        $isListNode(node.getParent()) &&
        $isListItemNode(node.getPreviousSibling()),
    );

    if (startingListItemNode === null && listItemNode.getIndent() > 0) {
      listItemNode.setIndent(0);
    } else if ($isListItemNode(startingListItemNode)) {
      const prevListItemNode = startingListItemNode.getPreviousSibling();

      if ($isListItemNode(prevListItemNode)) {
        const endListItemNode = $findChildrenEndListItemNode(prevListItemNode);
        const endListNode = endListItemNode.getParent();

        if ($isListNode(endListNode)) {
          const prevDepth = $getListDepth(endListNode);
          const depth = $getListDepth(listNode);

          if (prevDepth + 1 < depth) {
            listItemNode.setIndent(prevDepth);
          }
        }
      }
    }
  };

  const $processListWithStrictIndent = (listNode: ListNode): void => {
    const queue: ListNode[] = [listNode];

    while (queue.length > 0) {
      const node = queue.shift();
      if (!$isListNode(node)) {
        continue;
      }

      for (const child of node.getChildren()) {
        if ($isListItemNode(child)) {
          $formatListIndentStrict(child);

          const firstChild = child.getFirstChild();
          if ($isListNode(firstChild)) {
            queue.push(firstChild);
          }
        }
      }
    }
  };

  return editor.registerNodeTransform(ListNode, $processListWithStrictIndent);
}

function $findChildrenEndListItemNode(
  listItemNode: ListItemNode,
): ListItemNode {
  let current = listItemNode;
  let firstChild = current.getFirstChild();

  while ($isListNode(firstChild)) {
    const lastChild = firstChild.getLastChild();

    if ($isListItemNode(lastChild)) {
      current = lastChild;
      firstChild = current.getFirstChild();
    } else {
      break;
    }
  }

  return current;
}
