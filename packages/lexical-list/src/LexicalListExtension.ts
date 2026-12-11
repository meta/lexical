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
import {setListBlockItemTypes} from './utils';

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
   * list, as before. Content after the block in the same item (a paragraph
   * indented under it in Markdown) starts a new item, numbered after it.
   * Every editor that reads or writes such content needs the same value (a
   * server-side HTML export included: without it, a block item is exported
   * as a numbered item of its own), and every client of a collaborative
   * document: a client without it lifts every block item of a list out when
   * it writes that list. Set it when the editor is built: changing it later does not
   * restructure or renumber lists already in the editor. `@lexical/mdast`
   * writes a block item back inside the item before it; `@lexical/markdown`
   * does not (it writes one as a numbered item of its own). A block item
   * with no item before it (its item deleted at the top of a list) is
   * written as an item of its own, which reads back as an empty item before
   * it, one number more. Default: none.
   * Requires `NodeStructureExtension` for the normalization to keep them.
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
      // A config written whole, without this key (an older override of
      // `config`), has no signal for it.
      effect(() =>
        setListBlockItemTypes(
          editor,
          stores.blockItemTypes === undefined
            ? []
            : (stores.blockItemTypes.value ?? []),
        ),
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
