/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The v2 counterpart of CollaborationLargeTransaction.RemoteUpdate: a
// remote update that changes every paragraph in one Yjs transaction
// delivers one event per paragraph to the `observeDeep` callback that
// calls `syncYjsChangesToLexicalV2__EXPERIMENTAL`. That callback runs
// outside any Yjs transaction, so reading each event's `delta` there
// opened one transaction per event, and Yjs cleans those up recursively,
// one stack frame each: thousands of events overflowed the stack and left
// the `Y.Doc` with queued cleanups that are never reset, so it stopped
// emitting `update` events.
//
// This lives in the `unit-size` project because the overflow depends on
// the stack of a Node main thread: a worker thread's is larger and hides
// it.

import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {describe, expect, it} from 'vitest';

import {
  appendParagraphs,
  applyDiff,
  countUpdateEvents,
  makePeerV2,
  N,
  setEveryParagraphText,
  textContent,
  update,
} from '../utils/largeTransactionPeers';

describe('Collaboration v2 with a transaction that changes many paragraphs', () => {
  it('applies a remote update that changes every paragraph', () => {
    const a = makePeerV2('A', 1);
    const b = makePeerV2('B', 2);

    appendParagraphs(b, N);
    applyDiff(b, a);
    expect(textContent(a)).toBe(textContent(b));

    setEveryParagraphText(b, () => '');
    expect(() => applyDiff(b, a)).not.toThrow();
    expect(textContent(a)).toBe(textContent(b));

    // The doc still emits updates, so local edits keep syncing.
    expect(
      countUpdateEvents(a, () =>
        update(a, () => {
          $getRoot().append(
            $createParagraphNode().append($createTextNode('after')),
          );
        }),
      ),
    ).toBe(1);
  });
});
