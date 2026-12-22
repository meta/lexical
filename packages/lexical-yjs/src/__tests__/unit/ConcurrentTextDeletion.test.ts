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
  $getSelection,
  $isRangeSelection,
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

test('each editor can undo its own change after the race', () => {
  const network = new Network(1);
  onTestFinished(() => network.dispose());
  const [a, b, onlooker] = ['a', 'b', 'c'].map(name =>
    network.add(name, {withoutBlockIds: true}),
  );
  a.update(() => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('before '),
        $createTextNode('drawings').toggleFormat('bold'),
        $createTextNode(' after').toggleFormat('italic'),
      ),
    );
  });
  network.sync();
  onlooker.update(() => {
    $getRoot().append($createParagraphNode().append($createTextNode('note')));
  });
  network.sync();
  a.update(() => $getRoot().getAllTextNodes()[1].spliceText(0, 4, ''));
  b.update(() => $getRoot().getAllTextNodes()[1].spliceText(4, 4, ''));
  network.sync();

  const check = (reader: string, word: string, note: boolean) => {
    network.sync();
    network.deliver(a, network.add(reader, {withoutBlockIds: true}));
    for (const peer of network.peers) {
      expect(textRuns(peer), peer.name).toEqual([
        ['before ', 0],
        ...(word ? [[word, IS_BOLD]] : []),
        [' after', IS_ITALIC],
        ...(note ? [['note', 0]] : []),
      ]);
    }
  };

  b.undo();
  check('d', 'ings', true);
  onlooker.undo();
  check('e', 'ings', false);
  b.redo();
  onlooker.redo();
  check('f', '', true);
});

test('a selection in merged text survives a remote edit without awareness', () => {
  const network = new Network(1);
  onTestFinished(() => network.dispose());
  const [a, b] = ['a', 'b'].map(name =>
    network.add(name, {withoutBlockIds: true}),
  );
  a.update(() => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('prefix'),
        $createTextNode('drawings').toggleFormat('bold'),
        $createTextNode('suffix'),
      ),
    );
  });
  network.sync();
  a.update(() => $getRoot().getAllTextNodes()[1].spliceText(0, 4, ''));
  b.update(() => $getRoot().getAllTextNodes()[1].spliceText(4, 4, ''));
  network.sync();
  a.update(() => $getRoot().getAllTextNodes()[0].select(10, 8));
  b.update(() => $getRoot().getAllTextNodes()[0].spliceText(12, 0, '!'));
  network.sync();
  a.editor.read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) throw new Error('Expected a selection');
    expect(selection.isBackward()).toBe(true);
    expect(selection.getTextContent()).toBe('ff');
  });
});

test('redo restores a format change after another peer types in merged text', () => {
  const network = new Network(1);
  onTestFinished(() => network.dispose());
  const [a, b] = ['a', 'b'].map(name =>
    network.add(name, {withoutBlockIds: true}),
  );
  a.update(() => {
    $getRoot().append(
      $createParagraphNode().append(
        $createTextNode('Bring the '),
        $createTextNode('drawings').toggleFormat('bold'),
        $createTextNode(' and the list'),
      ),
    );
  });
  network.sync();
  a.update(() => $getRoot().getAllTextNodes()[1].spliceText(0, 4, ''));
  b.update(() => $getRoot().getAllTextNodes()[1].spliceText(4, 4, ''));
  network.sync();

  a.update(() =>
    $getRoot().getAllTextNodes()[0].select(6, 8).formatText('italic'),
  );
  network.sync();
  b.update(() => $getRoot().getAllTextNodes()[2].spliceText(11, 0, 'y'));
  network.sync();
  a.undo();
  network.sync();
  a.redo();
  network.sync();

  network.deliver(a, network.add('c', {withoutBlockIds: true}));
  for (const peer of network.peers) {
    expect(textRuns(peer), peer.name).toEqual([
      ['Bring ', 0],
      ['th', IS_ITALIC],
      ['e  and the ylist', 0],
    ]);
  }
});
