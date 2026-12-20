/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The two shapes of a list item that holds blocks, as editors of the tests
// register them:
//
// - A′ (`BlockListItemNode`, registered by ListItemBlocksExtension): the
//   item's text in a head paragraph, its blocks after it,
//   `li > paragraph block*`.
// - A (meta/lexical#10141's `ListItemBodyNode`, which this repository does
//   not ship): the item's text inline, its blocks in a body node after it,
//   `li > inline* listitem-body(block*)`. A test-only stand-in of it, so that
//   a room both shapes write can be tested in one process: `@lexical/y`
//   stores both the same way (an `i:listitem-body` node holding blocks in the
//   item's line), and a client of each shape reads what the other wrote.

import {type NodeEntry, NODES} from './harness';
import {
  A_ITEM_REPLACEMENT,
  BLOCK_ITEM_REPLACEMENT,
  TestListItemBodyNode,
} from './listItemBlockNodes';

export {
  $createTestListItemBodyNode,
  $isTestListItemBodyNode,
  TestBodyListItemNode,
  TestListItemBodyNode,
} from './listItemBlockNodes';

/**
 * A test-only stand-in for meta/lexical#10141's `ListItemBodyNode`: a shadow
 * root that holds blocks, stored inside its list item's line.
 */
/** The nodes of an editor whose list items are A (#10141's) items. */
export const A_NODES: readonly NodeEntry[] = [
  ...NODES,
  TestListItemBodyNode,
  A_ITEM_REPLACEMENT,
];

/**
 * The nodes of an editor whose list items are A′ items (`BlockListItemNode`),
 * as ListItemBlocksExtension registers them.
 */
export const BLOCK_ITEM_NODES: readonly NodeEntry[] = [
  ...NODES,
  BLOCK_ITEM_REPLACEMENT,
];
