/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The v2 counterpart of CollaborationLargeTransaction.Undo: undoing a
// change to every paragraph reverts them all in one Yjs transaction, which
// delivers one event per paragraph to the `observeDeep` callback that calls
// `syncYjsChangesToLexicalV2__EXPERIMENTAL`. Reading each event's `delta`
// there, outside any transaction, opened one transaction per text event,
// and Yjs cleans those up recursively: thousands of events overflowed the
// stack and left the `Y.Doc` unable to emit `update` events.
//
// This lives in the `unit-size` project because the overflow depends on the
// stack of a Node main thread: a worker thread's is larger and hides it.

import {createUndoManager} from '@lexical/yjs';
import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {describe, expect, it} from 'vitest';

import {
  appendParagraphs,
  countUpdateEvents,
  makePeerV2,
  N,
  setEveryParagraphText,
  textContent,
  update,
} from '../utils/largeTransactionPeers';

describe('Collaboration v2 with a transaction that changes many paragraphs', () => {
  it('undoes a change to every paragraph', () => {
    const a = makePeerV2('A', 1);
    const undoManager = createUndoManager(a.binding, a.binding.root);

    appendParagraphs(a, N);
    const original = textContent(a);
    // Keep the change below in its own undo step.
    undoManager.stopCapturing();

    setEveryParagraphText(a, i => `changed${i}`);
    expect(textContent(a)).not.toBe(original);

    expect(() => undoManager.undo()).not.toThrow();
    expect(textContent(a)).toBe(original);

    // The doc still emits updates, so local edits keep syncing.
    expect(
      countUpdateEvents(a, () =>
        update(a, () => {
          $getRoot().append(
            $createParagraphNode().append($createTextNode('after')),
          );
        }),
      ),
    ).toBeGreaterThan(0);
  });
});
