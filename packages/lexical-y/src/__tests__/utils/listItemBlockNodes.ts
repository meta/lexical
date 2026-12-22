/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The replacement that registers list items that hold blocks. No harness
// import: browser tests import it through the catalog.
import {BlockListItemNode, ListItemNode} from '@lexical/list';
import {type LexicalNodeReplacement} from 'lexical';

/**
 * The replacement that makes an editor's list items `BlockListItemNode`s, as ListItemBlocksExtension registers it.
 */
export const BLOCK_ITEM_REPLACEMENT: LexicalNodeReplacement = {
  replace: ListItemNode,
  with: (node: ListItemNode) =>
    new BlockListItemNode(node.__value, node.__checked),
  withKlass: BlockListItemNode,
};
