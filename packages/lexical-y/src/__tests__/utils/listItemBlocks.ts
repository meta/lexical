/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {type NodeEntry, NODES} from './harness';
import {BLOCK_ITEM_REPLACEMENT} from './listItemBlockNodes';

/**
 * The nodes of an editor whose list items can hold blocks
 * (`BlockListItemNode`), as ListItemBlocksExtension registers them.
 */
export const BLOCK_ITEM_NODES: readonly NodeEntry[] = [
  ...NODES,
  BLOCK_ITEM_REPLACEMENT,
];
