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
  configExtension,
  defineExtension,
  mergeRegister,
  safeCast,
} from 'lexical';

import {registerCheckList} from './checkList';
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
  /**
   * The node types (`getType()`) a list item may hold as a block item: a
   * block that is all an item holds stays in the list, drawn under the item
   * before it with no marker or number of its own, like a nested list (for
   * example `['table', 'code']` for a table or code block written inside a
   * Markdown list item). Any other block in a list item is lifted out of the
   * list, as before.
   *
   * - A block item always has an item before it. When its item goes (deleted,
   *   or turned into a paragraph by Enter or Backspace), a block item left
   *   first in its list leaves the list with it; one that follows something
   *   else in the list (a nested list) stays in place, owned by a new empty
   *   item, so the order is kept.
   * - Content after the block in the same item (a paragraph indented under
   *   it in Markdown) starts a new item, numbered after it.
   * - `@lexical/mdast` writes a block item indented under the item before it
   *   and reads it back there; `@lexical/markdown` does so for a code block
   *   (the one kept block it reads back) and writes any other block item (a
   *   table) at the margin between the items. HTML export writes it inside
   *   the previous `<li>`.
   * - Exports read the option from the editor, so run them in `editor.read()`
   *   or `editorState.read(fn, {editor})`: in a bare `editorState.read(fn)`
   *   no block item is recognized, and each is written as an item of its own
   *   (an `onChange` handler gets the editor as an argument).
   * - Every editor that reads or writes such content needs the same value (a
   *   server-side HTML export included: without it, a block item is exported
   *   as a numbered item of its own), and every client of a collaborative
   *   document: a client without it lifts every block item of a list out
   *   when it writes that list.
   * - Set it when the editor is built: changing it later does not
   *   restructure or renumber lists already in the editor.
   *
   * Default: none. Requires `NodeStructureExtension` for the normalization to
   * keep them.
   */
  blockItemTypes?: readonly string[];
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
    blockItemTypes: [],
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
