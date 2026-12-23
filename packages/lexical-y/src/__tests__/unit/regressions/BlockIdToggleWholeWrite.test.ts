/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Turning BlockIdExtension off (or on again) at runtime changes what the
// writer stores for every list's group fields without changing a node, so
// nothing is noted unsettled. The whole structural write rewrites every
// list at the next structural edit anywhere in the container; a windowed one
// (Writer#$structureWindow) rewrote only the lists in its range, so the
// stored bytes differed from the whole write's and the author's self-check
// found the editor's id where the document held none. Now every container's
// next structural write after the setting changes is whole
// (State#wholeNext). Found reviewing #10109.

import {
  BlockIdExtension,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {$createListItemNode, $createListNode} from '@lexical/list';
import * as Y from '@y/y';
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type TextNode,
} from 'lexical';
import {expect, test, vi} from 'vitest';

import {STRUCTURE_WINDOW} from '../../../internal/Write';
import {$p, freshReader, type Peer, setup} from '../../utils/harness';

const LISTS = new Set([2, 10, 25]);

const $enterAt = (i: number) => {
  const block = $getRoot().getChildAtIndex(i) as ElementNode;
  (block.getFirstChild() as TextNode).select(1, 1);
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertParagraph();
  }
};

const disabledOf = (peer: Peer) =>
  getExtensionDependencyFromEditor(peer.editor, BlockIdExtension).output
    .disabled;

async function run(windowed: boolean, reenable: boolean) {
  STRUCTURE_WINDOW.enabled = windowed;
  // The same block ids in both runs.
  let s = 12345;
  const random = vi
    .spyOn(globalThis.crypto, 'getRandomValues')
    .mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      const bytes = new Uint8Array(array!.buffer);
      for (let i = 0; i < bytes.length; i++) {
        s = (s * 1103515245 + 12345) >>> 0;
        bytes[i] = s >>> 24;
      }
      return array;
    });
  try {
    const t = await setup(
      () => {
        for (let i = 0; i < 30; i++) {
          $getRoot().append(
            LISTS.has(i)
              ? $createListNode('bullet').append(
                  $createListItemNode().append($createTextNode(`l${i}a`)),
                  $createListItemNode().append($createTextNode(`l${i}b`)),
                )
              : $p(`p${i}`),
          );
        }
      },
      {withBlockIds: true},
    );
    // A structural write with ids on settles the root.
    t.a.update(() => $enterAt(5));
    await t.sync();
    disabledOf(t.a).value = true;
    if (reenable) {
      // A structural edit while off, near the first list only.
      t.a.update(() => $enterAt(1));
      await t.sync();
      disabledOf(t.a).value = false;
    }
    // An Enter far from the lists.
    t.a.update(() => $enterAt(18));
    await t.sync();
    const reader = await freshReader(t.a);
    return {
      a: t.a.describe(),
      b: t.b.describe(),
      state: Buffer.from(Y.encodeStateAsUpdate(t.a.doc)).toString('hex'),
      warnings: [...t.a.warnings, ...t.b.warnings, ...reader.warnings],
    };
  } finally {
    STRUCTURE_WINDOW.enabled = true;
    random.mockRestore();
  }
}

for (const reenable of [false, true]) {
  test(`BlockIdExtension turned off${reenable ? ' and on again' : ''} at runtime: the next structural write stores what the whole write stores`, async () => {
    const whole = await run(false, reenable);
    const windowed = await run(true, reenable);
    expect(windowed.warnings).toEqual(whole.warnings);
    expect(windowed.b).toBe(whole.b);
    expect(windowed.state).toBe(whole.state);
  }, 60_000);
}
