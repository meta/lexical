/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D142) next to #10109's windowed structural write (D141):
// the root's `s:` attributes are written by their own step of the write
// (Writer#$writeRootState), from the keys the update changed, whatever part
// of the root's children the structural write writes. Each case runs with
// the window off (the whole write) and on, and the two store the same
// bytes, with the same values on the author, a peer and a fresh reader:
// root NodeState set in the update of a far Enter, a seeded value next to
// one, a structural write after BlockIdExtension is turned off (a whole-write
// fallback), and root NodeState set by a commit the binding does not write
// (SKIP_COLLAB_TAG, the other fallback): that value, like any change such a
// commit makes, stays on its author, and a later write changes no key it
// did not change, so it is never written.

import {
  BlockIdExtension,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import * as Y from '@y/y';
import {
  $getRoot,
  $getSelection,
  $getState,
  $isRangeSelection,
  $setState,
  createState,
  type ElementNode,
  SKIP_COLLAB_TAG,
  type TextNode,
} from 'lexical';
import {expect, test, vi} from 'vitest';

import {STRUCTURE_WINDOW} from '../../../internal/Write';
import {$p, freshReader, type Peer, setup} from '../../utils/harness';

const title = createState('window_root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const tone = createState('window_block_tone', {
  parse: v => (typeof v === 'string' ? v : ''),
});

const $enterAt = (i: number) => {
  const block = $getRoot().getChildAtIndex(i) as ElementNode;
  (block.getFirstChild() as TextNode).select(1, 1);
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertParagraph();
  }
};
const $typeAt = (i: number) => {
  ($getRoot().getChildAtIndex(i) as ElementNode).selectEnd();
  $getSelection()?.insertText('!');
};

const disabledOf = (peer: Peer) =>
  getExtensionDependencyFromEditor(peer.editor, BlockIdExtension).output
    .disabled;

type Scenario = (t: Awaited<ReturnType<typeof setup>>) => Promise<void>;
/** [title on the root, tone on block 20] on the author, B and a reader. */
type Values = [string, string];

async function run(
  windowed: boolean,
  scenario: Scenario,
  opts: {seedRoot?: boolean; withBlockIds?: boolean} = {},
) {
  STRUCTURE_WINDOW.enabled = windowed;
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
          $getRoot().append($p(`p${i}`));
        }
        if (opts.seedRoot === true) {
          $setState($getRoot(), title, 'seeded');
        }
      },
      {withBlockIds: opts.withBlockIds},
    );
    // Settle the root with a structural write.
    t.a.update(() => $enterAt(5));
    await t.sync();
    await scenario(t);
    await t.sync();
    const reader = await freshReader(t.a);
    const rs = (p: Peer) =>
      p.read(() => [
        $getState($getRoot(), title),
        $getState($getRoot().getChildAtIndex(20)!, tone),
      ]);
    return {
      a: t.a.describe(),
      b: t.b.describe(),
      errors: [...t.a.errors, ...t.b.errors, ...reader.errors],
      fresh: reader.describe(),
      rootA: rs(t.a),
      rootB: rs(t.b),
      rootFresh: rs(reader),
      state: Buffer.from(Y.encodeStateAsUpdate(t.a.doc)).toString('hex'),
      warnings: [...t.a.warnings, ...t.b.warnings, ...reader.warnings],
    };
  } finally {
    STRUCTURE_WINDOW.enabled = true;
    random.mockRestore();
  }
}

const SCENARIOS: Record<
  string,
  [
    Scenario,
    {a: Values; b: Values},
    {seedRoot?: boolean; withBlockIds?: boolean}?,
  ]
> = {
  'BlockIdExtension turned off, then root NodeState with an Enter': [
    async t => {
      disabledOf(t.a).value = true;
      t.a.update(() => {
        $setState($getRoot(), title, 'toggle');
        $enterAt(18);
      });
    },
    {a: ['toggle', ''], b: ['toggle', '']},
    {withBlockIds: true},
  ],
  "a block's NodeState set by a skipped commit, then typing and an Enter (control)":
    [
      async t => {
        t.a.editor.update(
          () => $setState($getRoot().getChildAtIndex(20)!, tone, 'skipped'),
          {discrete: true, tag: SKIP_COLLAB_TAG},
        );
        t.a.update(() => $typeAt(3));
        t.a.update(() => $enterAt(25));
      },
      {a: ['', 'skipped'], b: ['', '']},
    ],
  'root NodeState seeded, a far Enter alone': [
    async t => {
      t.a.update(() => $enterAt(25));
    },
    {a: ['seeded', ''], b: ['seeded', '']},
    {seedRoot: true},
  ],
  'root NodeState seeded, changed with a far Enter': [
    async t => {
      t.a.update(() => {
        $setState($getRoot(), title, 'changed');
        $enterAt(25);
      });
    },
    {a: ['changed', ''], b: ['changed', '']},
    {seedRoot: true},
  ],
  'root NodeState set by a skipped commit, then typing and an Enter': [
    async t => {
      t.a.editor.update(() => $setState($getRoot(), title, 'skipped'), {
        discrete: true,
        tag: SKIP_COLLAB_TAG,
      });
      t.a.update(() => $typeAt(3));
      t.a.update(() => $enterAt(25));
    },
    {a: ['skipped', ''], b: ['', '']},
  ],
  'root NodeState set with a far Enter': [
    async t => {
      t.a.update(() => {
        $setState($getRoot(), title, 'set-with-enter');
        $enterAt(25);
      });
    },
    {a: ['set-with-enter', ''], b: ['set-with-enter', '']},
  ],
};

for (const [name, [scenario, expected, opts]] of Object.entries(SCENARIOS)) {
  test(`${name}: the windowed write stores what the whole write stores`, async () => {
    const whole = await run(false, scenario, opts);
    const windowed = await run(true, scenario, opts);
    for (const r of [whole, windowed]) {
      expect(r.errors).toEqual([]);
      expect(r.rootA).toEqual(expected.a);
      expect(r.rootB).toEqual(expected.b);
      expect(r.rootFresh).toEqual(expected.b);
    }
    expect(windowed.state).toBe(whole.state);
    expect(windowed.b).toBe(whole.b);
    expect(windowed.fresh).toBe(whole.fresh);
    expect(windowed.warnings).toEqual(whole.warnings);
  }, 60_000);
}
