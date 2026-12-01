/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';
import {applyUpdate, encodeStateAsUpdate, mergeUpdates} from 'yjs';

import {Network} from './utils/blockIdPeers';

test('concurrent deletions of a formatted word preserve the following text on reload', () => {
  const network = new Network(1);
  onTestFinished(() => network.dispose());
  const a = network.add('a', {withoutBlockIds: true});
  const b = network.add('b', {withoutBlockIds: true});
  a.update(() => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('Bring the '),
        $createTextNode('drawings').toggleFormat('bold'),
        $createTextNode(' and the list'),
      ),
    );
  });
  network.deliver(a, b);

  a.update(() => $getRoot().getAllTextNodes()[1].spliceText(0, 4, ''));
  b.update(() => $getRoot().getAllTextNodes()[1].spliceText(4, 4, ''));
  // A server can merge both edits before either editor normalizes the result.
  const offlineSnapshot = mergeUpdates([
    encodeStateAsUpdate(a.doc),
    encodeStateAsUpdate(b.doc),
  ]);
  network.sync();

  const reader = network.add('c', {withoutBlockIds: true});
  network.deliver(a, reader);
  const offlineReader = network.add('d', {withoutBlockIds: true});
  applyUpdate(offlineReader.doc, offlineSnapshot);
  offlineReader.flush();
  const reopened = network.add('e', {withoutBlockIds: true});
  network.deliver(offlineReader, reopened);
  for (const peer of [a, b, reader, offlineReader, reopened]) {
    expect(
      peer.editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(node => [node.getTextContent(), node.getFormat()]),
      ),
      peer.name,
    ).toEqual([['Bring the  and the list', 0]]);
  }
});
