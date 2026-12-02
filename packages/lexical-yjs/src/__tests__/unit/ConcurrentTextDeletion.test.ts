/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {
  $getAnchorAndFocusForUserState,
  type Binding,
  type UserState,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  IS_BOLD,
  IS_ITALIC,
  type ParagraphNode,
} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';
import {
  applyUpdate,
  createRelativePositionFromTypeIndex,
  encodeStateAsUpdate,
  mergeUpdates,
  type XmlText,
} from 'yjs';

import {Network, type Peer} from './utils/blockIdPeers';

function textRuns(peer: Peer) {
  return peer.editor.read(() =>
    $getRoot()
      .getAllTextNodes()
      .map(node => [node.getTextContent(), node.getFormat()]),
  );
}

test.each(['plain', 'italic'])(
  'concurrent deletions before %s text',
  format => {
    const network = new Network(1);
    onTestFinished(() => network.dispose());
    const a = network.add('a', {withoutBlockIds: true});
    const b = network.add('b', {withoutBlockIds: true});
    a.update(() => {
      const suffix = $createTextNode(' and the list');
      if (format === 'italic') {
        suffix.toggleFormat('italic');
      }
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('Bring the '),
          $createTextNode('drawings').toggleFormat('bold'),
          suffix,
        ),
      );
    });
    network.deliver(a, b);
    const paragraph = (
      a.binding as Binding
    ).root._children[0].getSharedType() as XmlText;
    // A collaborator's cursor five characters from the end of the suffix.
    const position = createRelativePositionFromTypeIndex(
      paragraph,
      paragraph.length - 5,
    );
    const cursor: UserState = {
      anchorPos: position,
      awarenessData: {},
      color: 'red',
      focusPos: position,
      focusing: true,
      name: 'peer',
    };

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
    const expected =
      format === 'italic'
        ? [
            ['Bring the ', 0],
            [' and the list', IS_ITALIC],
          ]
        : [['Bring the  and the list', 0]];
    for (const peer of network.peers) {
      expect(textRuns(peer), peer.name).toEqual(expected);
      expect(
        peer.editor.read(() => {
          const {anchorKey, anchorOffset} = $getAnchorAndFocusForUserState(
            peer.binding as Binding,
            cursor,
          );
          return (
            anchorKey &&
            $getNodeByKey(anchorKey)?.getTextContent().slice(anchorOffset)
          );
        }),
        peer.name,
      ).toBe(' list');
    }

    a.undo();
    network.sync();
    for (const peer of network.peers) {
      expect(textRuns(peer), peer.name).toEqual([
        ['Bring the ', 0],
        ['draw', IS_BOLD],
        [' and the list', format === 'italic' ? IS_ITALIC : 0],
      ]);
    }
    a.redo();
    network.sync();
    for (const peer of network.peers) {
      expect(textRuns(peer), peer.name).toEqual(expected);
    }

    for (const writer of [a, offlineReader]) {
      writer.update(() => {
        const suffix = $getRoot().getAllTextNodes().at(-1)!;
        suffix.spliceText(suffix.getTextContentSize(), 0, '!');
      });
      const fresh = network.add(writer === a ? 'f' : 'g', {
        withoutBlockIds: true,
      });
      network.deliver(writer, fresh);
      expect(fresh.editor.read(() => $getRoot().getTextContent())).toBe(
        'Bring the  and the list!',
      );
    }
  },
);

test('a one-word paragraph keeps its format for undo and an offline insertion', () => {
  const network = new Network(1);
  onTestFinished(() => network.dispose());
  const [a, b, offline] = ['a', 'b', 'c'].map(name =>
    network.add(name, {withoutBlockIds: true}),
  );
  a.update(() => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('drawings').toggleFormat('bold'),
      ),
    );
  });
  network.sync();
  offline.online = false;
  offline.update(() => $getRoot().getAllTextNodes()[0].spliceText(2, 0, 'x'));
  a.update(() => $getRoot().getAllTextNodes()[0].spliceText(0, 4, ''));
  b.update(() => $getRoot().getAllTextNodes()[0].spliceText(4, 4, ''));
  network.sync();
  b.update(() => {
    const paragraph = $getRoot().getFirstChildOrThrow() as ParagraphNode;
    paragraph.append($createTextNode('!'));
  });
  network.sync();

  a.undo();
  network.sync();
  for (const peer of [a, b]) {
    expect(textRuns(peer)).toEqual([
      ['draw', IS_BOLD],
      ['!', 0],
    ]);
  }
  a.redo();
  network.sync();
  offline.online = true;
  network.sync();
  for (const peer of network.peers) {
    expect(textRuns(peer)).toEqual([
      ['x', IS_BOLD],
      ['!', 0],
    ]);
  }
});
