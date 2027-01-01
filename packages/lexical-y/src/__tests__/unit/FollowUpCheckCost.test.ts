/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {
  BlockIdExtension,
  blockIdState,
  buildEditorFromExtensions,
  configExtension,
  defineExtension,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  type ElementNode,
  type LexicalEditor,
  ParagraphNode,
} from 'lexical';
import {expect, onTestFinished, test, vi} from 'vitest';

import {createYDoc, YBinding, YCollabExtension} from '../..';

// The follow-up check (YBinding#$checkFollowUp) reads only the part of a
// container the follow-up changed, after walking the container up to it:
// followUpRanges finds the follow-up's unit with units.indexOf, and
// formatsAt walks the container's items from its start. So its cost grows
// with the follow-up's position, not with the rest of the document. A
// follow-up after each keystroke (BlockIdExtension's naming path) at the
// same block of a document ten times longer costs about the same, while a
// check that read the whole container would cost about ten times as much.
// The two documents are measured in turns, after a warm-up, and compared by
// their medians, so a burst of load or a cold first check lands on both.
// Comparing the same block of both cancels a cost that grows with the
// follow-up's position, so the last block of the larger document is
// measured in the same turns too, against a generous absolute ceiling: a
// check that walks every unit before the follow-up's costs tens of
// milliseconds there.

/** Median ceiling for the check at the larger document's last block. */
const END_CEILING_MS = 20;

const BLOCKS = 10000;
const SMALL = 1000;
const WARM = 10;
const KEYS = 60;

type Check = (this: YBinding, ...args: unknown[]) => void;
const proto = YBinding.prototype as unknown as {$checkFollowUp: Check};
const original = proto.$checkFollowUp;

function build(blocks: number) {
  const doc = createYDoc();
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        configExtension(YCollabExtension, {
          doc,
          onYStatus: null,
          schemaVersion: 1,
        }),
        BlockIdExtension,
      ],
      name: '@lexical/y/test/follow-up-cost',
      namespace: 'follow-up-cost',
      onError: e => {
        throw e;
      },
    }),
  );
  const {binding} = getExtensionDependencyFromEditor(
    editor,
    YCollabExtension,
  ).output;
  editor.update(
    () => {
      const root = $getRoot().clear();
      for (let i = 0; i < blocks; i++) {
        root.append(
          $createParagraphNode().append($createTextNode(`line ${i} of text`)),
        );
      }
    },
    {discrete: true},
  );
  onTestFinished(() => editor.dispose());
  binding.initialize();
  return editor;
}

/**
 * A keystroke (a character typed at the end of block `at`), then a
 * follow-up that renames that block, as BlockIdExtension's naming update
 * does: tagged as it, in an update of its own.
 */
function keystroke(editor: LexicalEditor, at: number, k: number): void {
  editor.update(
    () => {
      const line = $getRoot().getChildAtIndex(at) as ElementNode;
      line.selectEnd().insertText('x');
    },
    {discrete: true},
  );
  editor.update(
    () => {
      $setState(
        $getRoot().getChildAtIndex(at)!,
        blockIdState,
        `renamed-${at}-${k}`,
      );
    },
    {discrete: true, tag: 'block-id-repair'},
  );
}

const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[xs.length >> 1];

test('naming follow-ups cost the same at matching positions and stay bounded at the end', () => {
  const big = build(BLOCKS);
  const small = build(SMALL);
  const positions = [SMALL / 2, SMALL - 1];
  const samples = positions.map(at => ({
    at,
    bigMs: [] as number[],
    smallMs: [] as number[],
  }));
  const endMs: number[] = [];
  let into: number[] | undefined;
  let checks = 0;
  const check = vi.spyOn(proto, '$checkFollowUp').mockImplementation(function (
    this: YBinding,
    ...args: unknown[]
  ) {
    checks++;
    const t0 = performance.now();
    original.apply(this, args);
    into?.push(performance.now() - t0);
  });
  onTestFinished(() => check.mockRestore());
  for (let k = 0; k < WARM + KEYS; k++) {
    for (const {at, bigMs, smallMs} of samples) {
      into = k < WARM ? undefined : bigMs;
      keystroke(big, at, k);
      into = k < WARM ? undefined : smallMs;
      keystroke(small, at, k);
    }
    into = k < WARM ? undefined : endMs;
    keystroke(big, BLOCKS - 1, k);
  }
  expect(checks).toBe((2 * samples.length + 1) * (WARM + KEYS));
  const stored = (editor: LexicalEditor, at: number) =>
    editor.read(() => $getState($getRoot().getChildAtIndex(at)!, blockIdState));
  const last = (at: number) => `renamed-${at}-${WARM + KEYS - 1}`;
  for (const {at, bigMs, smallMs} of samples) {
    expect(stored(big, at)).toBe(last(at));
    expect(stored(small, at)).toBe(last(at));
    expect(median(bigMs)).toBeLessThan(3 * median(smallMs) + 0.1);
  }
  expect(stored(big, BLOCKS - 1)).toBe(last(BLOCKS - 1));
  expect(median(endMs)).toBeLessThan(END_CEILING_MS);

  // Count exports separately so the spy does not affect the timing samples.
  const exported = vi.spyOn(ParagraphNode.prototype, 'exportJSON');
  onTestFinished(() => exported.mockRestore());
  check.mockImplementation(function (this: YBinding, ...args: unknown[]) {
    const before = exported.mock.calls.length;
    original.apply(this, args);
    const count = exported.mock.calls.length - before;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(12);
  });
  for (const at of [BLOCKS / 2, BLOCKS - 1]) {
    check.mockClear();
    keystroke(big, at, WARM + KEYS);
    expect(check).toHaveBeenCalledTimes(1);
  }
}, 120000);
