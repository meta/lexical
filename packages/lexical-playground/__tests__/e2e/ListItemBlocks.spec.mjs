/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {describeListItemBlocks} from './shared/listItemBlocks.mjs';

// List items that hold blocks (`ListItemBlocksExtension`, the playground's
// `listItemBlocks` setting) in rich text and collab v1/v2; collab Y runs the
// same specs from CollabYListItemBlocks.spec.mjs.
describeListItemBlocks();
