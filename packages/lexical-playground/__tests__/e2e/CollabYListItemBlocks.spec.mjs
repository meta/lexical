/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {test} from '../utils/index.mjs';
import {describeListItemBlocks} from './shared/listItemBlocks.mjs';

// The list items that hold blocks specs (see ListItemBlocks.spec.mjs), run in
// collab Y, which runs only Collaboration and CollabY* specs.
test.skip(({isCollab}) => isCollab !== 'y', 'Requires collab Y (@lexical/y)');

describeListItemBlocks();
