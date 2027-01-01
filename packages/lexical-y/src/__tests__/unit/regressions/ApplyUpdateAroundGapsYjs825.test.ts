/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// yjs/yjs#825, fixed in @y/y 14.0.0-rc.31 (BlockSet.exclude re-reads the
// last struct after a split, yjs/yjs@ee37f0a): a document with gaps in its
// struct store that received a block covering known structs on both sides
// of the gaps integrated the block over them. The update it emitted could
// not be decoded and its own encodeStateAsUpdate threw from then on, so a
// provider could no longer sync or store it. A long @lexical/y soak session
// hit it once. With 14.0.0-rc.29 the emitted update cannot be decoded
// ("readAnyLookupTable[...] is not a function") with gc off, and a delete
// set stays pending after the update with gc on.

import * as Y from '@y/y';
import {describe, expect, test} from 'vitest';

describe.each([false, true])('gc %s', gc => {
  test('a block that covers known structs around gaps only fills the gaps (yjs#825)', () => {
    const sender = new Y.Doc();
    sender.clientID = 1;
    const updates: Uint8Array[] = [];
    sender.on('update', (u: Uint8Array) => updates.push(u));
    const node = new Y.Node();
    sender.get('array').insert(0, [node]); // 1:0
    for (const key of ['a', 'b', 'c', 'd', 'e']) {
      node.setAttr(key, key); // 1:1 - 1:5
    }
    const receiver = new Y.Doc({gc});
    for (const i of [0, 1, 3, 5]) {
      Y.applyUpdate(receiver, updates[i]); // gaps at 1:2 and 1:4
    }
    // gc turns 1:1 - 1:5 into one GC block
    sender.get('array').delete(0, 1);
    const emitted: Uint8Array[] = [];
    receiver.on('update', (u: Uint8Array) => emitted.push(u));
    Y.applyUpdate(receiver, Y.encodeStateAsUpdate(sender));

    expect(emitted.length).toBe(1);
    expect(() => Y.decodeUpdate(emitted[0])).not.toThrow();
    const state = Y.encodeStateAsUpdate(receiver);
    expect(receiver.store.pendingStructs).toBe(null);
    expect(receiver.store.pendingDs).toBe(null);
    expect([...Y.decodeStateVector(Y.encodeStateVector(receiver))]).toEqual([
      [1, 6],
    ]);
    const fresh = new Y.Doc({gc});
    Y.applyUpdate(fresh, state);
    expect(fresh.get('array').length).toBe(0);
    expect(fresh.store.pendingStructs).toBe(null);
  });
});
