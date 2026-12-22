/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {effect, namedSignals} from '@lexical/extension';
import {CoreImportExtension, DOMImportExtension} from '@lexical/html';
import {
  $addUpdateTag,
  $findMatchingParent,
  $getNodeByKey,
  $getSelection,
  $hasUpdateTag,
  $isElementNode,
  $isNodeSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  configExtension,
  createCommand,
  defineExtension,
  type ElementNode,
  FORMAT_ELEMENT_COMMAND,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  type LexicalCommand,
  type LexicalEditor,
  mergeRegister,
  type NodeKey,
  safeCast,
} from 'lexical';

import {
  $isBlockListItemNode,
  $isListItemHead,
  getCheckboxControl,
} from './blockListItem';
import {registerCheckList} from './checkList';
import {
  $createBlockListItemNode,
  BlockListItemNode,
} from './LexicalBlockListItemNode';
import {ListItemNode} from './LexicalListItemNode';
import {ListNode} from './LexicalListNode';
import {ListImportRules} from './ListImportExtension';
import {registerList, registerListStrictIndentTransform} from './registerList';

export interface ListConfig {
  /**
   * When `true`, enforces strict indentation rules for list items, ensuring consistent structure.
   * When `false` (default), indentation is more flexible.
   */
  hasStrictIndent: boolean;
  shouldPreserveNumbering: boolean;
}

/**
 * Configures {@link ListNode}, {@link ListItemNode} and registers
 * the strict indent transform if `hasStrictIndent` is true (default false).
 */
export const ListExtension = defineExtension({
  build(editor, config, state) {
    return namedSignals(config);
  },
  config: safeCast<ListConfig>({
    hasStrictIndent: false,
    shouldPreserveNumbering: false,
  }),
  dependencies: [
    // DOMImportExtension support for the nodes registered here. Inert
    // unless the editor routes HTML through the pipeline (e.g. via
    // ClipboardDOMImportExtension or $generateNodesFromDOMViaExtension).
    CoreImportExtension,
    configExtension(DOMImportExtension, {
      rules: ListImportRules,
    }),
  ],
  name: '@lexical/list/List',
  nodes: () => [ListNode, ListItemNode],
  register(editor, config, state) {
    const stores = state.getOutput();
    return mergeRegister(
      effect(() => {
        return registerList(editor, {
          restoreNumbering: stores.shouldPreserveNumbering.value,
        });
      }),
      effect(() =>
        stores.hasStrictIndent.value
          ? registerListStrictIndentTransform(editor)
          : undefined,
      ),
    );
  },
});

export interface CheckListConfig {
  disableTakeFocusOnClick: boolean;
}

/**
 * Registers checklist functionality for {@link ListNode} and
 * {@link ListItemNode} with a `INSERT_CHECK_LIST_COMMAND` listener and
 * the expected keyboard and mouse interactions for checkboxes.
 */
export const CheckListExtension = defineExtension({
  build: (editor, config) => namedSignals(config),
  config: safeCast<CheckListConfig>({
    disableTakeFocusOnClick: false,
  }),
  dependencies: [ListExtension],
  name: '@lexical/list/CheckList',
  register: (editor, config, state) =>
    registerCheckList(editor, state.getOutput()),
});

/**
 * Insert an empty paragraph after the current paragraph in the same list
 * item and move the caret into it. {@link ListItemBlocksExtension} handles
 * this only for a collapsed selection in a paragraph directly under the
 * item (its head or a later paragraph). The paragraph is never split.
 *
 * @experimental
 */
export const INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND: LexicalCommand<void> =
  createCommand('INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND');

/**
 * Makes every list item of the editor a {@link BlockListItemNode}, one that
 * holds blocks: its text in a paragraph, its head, then any blocks the item
 * holds (more paragraphs, a table, a code block, a quote):
 * `li > paragraph block*`. It is a node replacement of {@link ListItemNode}
 * that keeps its type: `$createListItemNode()`, the `<li>` import, the
 * Markdown list shortcuts and JSON of type `'listitem'` all build one, and
 * it serializes as `'listitem'`, its text in its head paragraph.
 *
 * Opt in per editor, for every list item of it: an editor that registers it
 * holds no item of the other shape, and JSON of an item saved without it
 * (its text as its children) loads with that text in a head paragraph.
 * JSON saved afterwards holds that paragraph; an editor without this
 * extension reads it as it reads any paragraph in a list item.
 *
 * Collaboration: `@lexical/y` stores an item without extra blocks as it stores
 * any list item, so rooms need no migration; once an item holds a block,
 * clients without this extension open the room read only. `@lexical/yjs` (collab
 * v1 and v2) stores an item's head paragraph as the item's own content, as it
 * stores the text of an item without this extension, so plain items are
 * stored alike by both kinds of client and existing documents open without a
 * write. It stores the blocks after the head only in a document marked with
 * `allowListItemBlocks__EXPERIMENTAL`: mark one once every client that opens
 * it registers this extension (a client without it flattens blocks inside an
 * item). In an unmarked document, a block added to an item is handled as in
 * an editor without this extension: a paragraph right after the item's text
 * joins it as a new line, and any other block moves out of the list, after
 * the item.
 *
 * @experimental
 */
export const ListItemBlocksExtension = defineExtension({
  dependencies: [ListExtension],
  name: '@lexical/list/ListItemBlocks',
  nodes: () => [
    {
      replace: ListItemNode,
      with: (node: ListItemNode) => $createBlockListItemNode(node),
      withKlass: BlockListItemNode,
    },
  ],
  register: editor =>
    mergeRegister(
      registerCheckboxLabels(editor),
      registerHeadAlignment(editor),
      editor.registerCommand(
        INSERT_PARAGRAPH_IN_LIST_ITEM_COMMAND,
        (_, fromEditor) =>
          fromEditor === editor && $insertParagraphInListItem(),
        COMMAND_PRIORITY_LOW,
      ),
    ),
});

function $insertParagraphInListItem(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return false;
  }
  // Stop at the nearest shadow root: a paragraph in a table cell belongs
  // to the cell, not to the item containing the table.
  const paragraph = selection.anchor.getNode().getTopLevelElement();
  if (
    !$isParagraphNode(paragraph) ||
    !$isBlockListItemNode(paragraph.getParent())
  ) {
    return false;
  }
  // As for other blocks inserted after a head, an unchanged dirty text
  // node must not merge this insertion into the preceding typing.
  if (!$hasUpdateTag(HISTORY_MERGE_TAG)) {
    $addUpdateTag(HISTORY_PUSH_TAG);
  }
  paragraph.insertNewAfter(selection, false).selectStart();
  return true;
}

/**
 * Names the checkbox control of each check item that holds blocks by its
 * head paragraph (`aria-labelledby`), as a `<li role="checkbox">` is named by
 * its text: the control is otherwise a checkbox without a name. The head gets
 * an id of its own for it, made of the editor's key and the head's.
 */
export function registerCheckboxLabels(editor: LexicalEditor): () => void {
  return editor.registerMutationListener(
    ListItemNode,
    mutations => {
      const heads = editor.read('latest', () => {
        const keys = new Map<NodeKey, NodeKey>();
        for (const [key, mutation] of mutations) {
          const item = mutation === 'destroyed' ? null : $getNodeByKey(key);
          const head = $isElementNode(item) ? item.getFirstChild() : null;
          if (head !== null) {
            keys.set(key, head.getKey());
          }
        }
        return keys;
      });
      for (const [key, headKey] of heads) {
        const li = editor.getElementByKey(key);
        const control = li === null ? null : getCheckboxControl(li);
        const head = control === null ? null : control.nextElementSibling;
        if (control === null || head === null) {
          continue;
        }
        const id = `lexical-list-item-head-${editor.getKey()}-${headKey}`;
        if (head.id !== id) {
          head.id = id;
        }
        if (control.getAttribute('aria-labelledby') !== id) {
          control.setAttribute('aria-labelledby', id);
        }
      }
    },
    {skipInitialization: false},
  );
}

/**
 * The alignment of an item that holds blocks is the item's: alignment set on
 * its head moves to the item (its transform), and `FORMAT_ELEMENT_COMMAND`
 * with the selection in a head also sets it on the item, so that clearing it
 * (`''`, which leaves the head as it is) clears the item's. The command goes
 * on to the handler that sets it on the blocks, as without blocks.
 */
function registerHeadAlignment(editor: LexicalEditor): () => void {
  return editor.registerCommand(
    FORMAT_ELEMENT_COMMAND,
    format => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) && !$isNodeSelection(selection)) {
        return false;
      }
      for (const node of selection.getNodes()) {
        const block = $findMatchingParent(
          node,
          (parent): parent is ElementNode =>
            $isElementNode(parent) && !parent.isInline(),
        );
        if ($isListItemHead(block)) {
          (block.getParentOrThrow() as ElementNode).setFormat(format);
        }
      }
      return false;
    },
    COMMAND_PRIORITY_LOW,
  );
}
