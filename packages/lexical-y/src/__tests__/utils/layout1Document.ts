/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import * as Y from '@y/y';
import * as delta from 'lib0/delta';

/**
 * A layout 1 document of `lines` top-level paragraphs, each holding `text`:
 * the root container holds each line's text then its line marker, so it
 * has `lines * (text.length + 1)` live countable units.
 */
export function layout1Document(lines: number, text: string): Uint8Array {
  const doc = new Y.Doc({gc: false});
  doc.cleanupFormatting = false;
  doc.clientID = 4243;
  const root = doc.get('lexical-y');
  doc.transact(() => {
    root.setAttr('lexical-y:1', true);
    root.setAttr('lexical-y-schema:1', true);
    root.setAttr('k:paragraph', 'line');
    // Applying one delta keeps the insertion cursor at the end. A separate
    // insert(index, ...) walks all preceding items for every new line.
    const content = delta.create();
    for (let i = 0; i < lines; i++) {
      content.insert(text).insert([new Y.Node('¶')]);
    }
    root.applyDelta(content.done());
  });
  return Y.encodeStateAsUpdate(doc);
}
