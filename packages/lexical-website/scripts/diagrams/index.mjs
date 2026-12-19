/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Every diagram of the docs, by name: its files in static/img/diagrams/ are
// named after it, and a page embeds it with <Diagram name="…" alt="…" />.

import yRebuildFromJson from './y-rebuild-from-json.mjs';
import yRoomStorage from './y-room-storage.mjs';
import yRootNodeState from './y-root-nodestate.mjs';

/** @type {Record<string, import('./draw.mjs').Diagram>} */
export const DIAGRAMS = {
  'y-rebuild-from-json': yRebuildFromJson,
  'y-room-storage': yRoomStorage,
  'y-root-nodestate': yRootNodeState,
};
