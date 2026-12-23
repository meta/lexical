/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {$createListItemNode, $createListNode} from '@lexical/list';
import {$createQuoteNode} from '@lexical/rich-text';
import {
  $getAnchorAndFocusForUserState,
  type Provider,
  type UserState,
} from '@lexical/yjs';
import {
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {selectionAwarenessUpdate} from '../../SyncCursors';
import {Network, type Peer} from './utils/listItemBlocksPeers';

let network: Network | null = null;
afterEach(() => {
  if (network !== null) {
    network.dispose();
    network = null;
  }
});

function createAwarenessProvider(): Provider & {state: UserState | null} {
  const provider = {
    awareness: {
      getLocalState: () => provider.state,
      getStates: () => new Map(),
      off: () => {},
      on: () => {},
      setLocalState: (state: UserState | null) => {
        provider.state = state;
      },
      setLocalStateField: () => {},
    },
    connect: () => {},
    disconnect: () => {},
    off: () => {},
    on: () => {},
    state: {
      anchorPos: null,
      awarenessData: {},
      color: 'red',
      focusPos: null,
      focusing: true,
      name: 'peer',
    } as UserState | null,
  };
  return provider as unknown as Provider & {state: UserState | null};
}

function $text(text: string): TextNode {
  const node = $getRoot()
    .getAllTextNodes()
    .find(t => t.getTextContent() === text);
  if (node === undefined) {
    throw new Error(`No text node is ${JSON.stringify(text)}`);
  }
  return node;
}

/** `from`'s caret at `offset` of the text `text`, as `to` reads it. */
function shareCaret(
  from: Peer,
  to: Peer,
  text: string,
  offset: number,
): string {
  return shareSelection(from, to, () => {
    $text(text).select(offset, offset);
  });
}

/** `from`'s selection `$select` makes, as `to` reads its anchor. */
function shareSelection(from: Peer, to: Peer, $select: () => void): string {
  const provider = createAwarenessProvider();
  from.update($select);
  const apply = from.editor.read(() =>
    selectionAwarenessUpdate(
      from.binding as never,
      provider,
      null,
      $getSelection(),
    ),
  );
  if (apply !== null) {
    apply();
  }
  const state = provider.state;
  if (state === null) {
    throw new Error('No awareness state');
  }
  return to.editor.read(() => {
    const {anchorKey, anchorOffset} = $getAnchorAndFocusForUserState(
      to.binding as never,
      state,
    );
    const node = anchorKey === null ? null : $getNodeByKey(anchorKey);
    if (node === null) {
      return 'none';
    }
    return $isElementNode(node)
      ? `${node.getType()}@${anchorOffset}`
      : `${JSON.stringify(node.getTextContent())}@${anchorOffset}`;
  });
}

for (const version of [1, 2] as const) {
  describe(`collab v${version}: carets in list items across client kinds`, () => {
    test("a caret in an item's text means the same place on both kinds of client", () => {
      network = new Network(version);
      const old = network.add('o');
      old.update(() => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('one')),
              $createListItemNode().append(
                $createTextNode('two'),
                $createQuoteNode().append($createTextNode('quote')),
                $createTextNode('after'),
              ),
            ),
          );
      });
      const b = network.add('b', {blocks: true});
      network.sync();
      expect(b.describe()).toBe(
        'list(listitem(paragraph("one")) listitem(paragraph("two") quote("quote") paragraph("after")))',
      );
      expect(shareCaret(b, old, 'two', 2)).toBe('"two"@2');
      expect(shareCaret(old, b, 'two', 2)).toBe('"two"@2');
      expect(shareCaret(b, old, 'quote', 3)).toBe('"quote"@3');
      expect(shareCaret(b, old, 'after', 1)).toBe('"after"@1');
      expect(shareCaret(old, b, 'after', 4)).toBe('"after"@4');
      expect(shareCaret(old, b, 'one', 0)).toBe('"one"@0');
    });

    test('a caret in an empty item', () => {
      network = new Network(version);
      const old = network.add('o');
      old.update(() => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('one')),
              $createListItemNode(),
            ),
          );
      });
      const b = network.add('b', {blocks: true});
      network.sync();
      expect(b.describe()).toBe(
        'list(listitem(paragraph("one")) listitem(paragraph()))',
      );
      const fromOld = shareSelection(old, b, () => {
        $getRoot().getLastDescendant()!.selectStart();
      });
      const fromB = shareSelection(b, old, () => {
        $getRoot().getLastDescendant()!.selectStart();
      });
      expect(fromOld).toBe('paragraph@0');
      expect(fromB).toBe('listitem@0');
    });
  });
}
