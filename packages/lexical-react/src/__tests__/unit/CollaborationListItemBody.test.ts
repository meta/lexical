/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A list item's body (`ListItemBodyNode`) syncs through @lexical/yjs (v1 and
// v2) like any other element: the peer gets the item with its body, and an
// edit in the body reaches it.

import {
  $createListItemBodyNode,
  $createListItemNode,
  $createListNode,
  $isListItemBodyNode,
  ListItemBodyNode,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalNode,
} from 'lexical';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

import {createTestConnection, waitForReact} from '../utils';

function shape(node: LexicalNode): unknown {
  if ($isElementNode(node)) {
    return [node.getType(), ...node.getChildren().map(shape)];
  }
  return $isTextNode(node) ? node.getTextContent() : node.getType();
}

describe.each([[false], [true]])(
  'Collaboration list item body (useCollabV2: %s)',
  (useCollabV2: boolean) => {
    let container: HTMLDivElement | null = null;

    beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
    });

    afterEach(() => {
      document.body.removeChild(container!);
      container = null;
    });

    it('syncs an item with a body, and an edit in the body', async () => {
      const connector = createTestConnection(useCollabV2);
      const client1 = connector.createClient('1');
      const client2 = connector.createClient('2');
      const nodes = [ListNode, ListItemNode, ListItemBodyNode];
      client1.start(container!, undefined, {nodes});
      client2.start(container!, undefined, {nodes});
      await Promise.resolve().then();

      await waitForReact(() => {
        client1.update(() => {
          $getRoot()
            .clear()
            .append(
              $createListNode('bullet').append(
                $createListItemNode().append(
                  $createTextNode('install'),
                  $createListItemBodyNode().append(
                    $createParagraphNode().append($createTextNode('note')),
                  ),
                ),
                $createListItemNode().append($createTextNode('run')),
              ),
            );
        });
      });
      const expected = [
        [
          'list',
          ['listitem', 'install', ['listitem-body', ['paragraph', 'note']]],
          ['listitem', 'run'],
        ],
      ];
      const read = (client: typeof client1) =>
        client
          .getEditor()
          .getEditorState()
          .read(() => $getRoot().getChildren().map(shape));
      expect(read(client1)).toEqual(expected);
      expect(read(client2)).toEqual(expected);

      await waitForReact(() => {
        client2.update(() => {
          const body = $getRoot()
            .getAllTextNodes()
            .find(n => n.getTextContent() === 'note')!
            .getParentOrThrow()
            .getParentOrThrow();
          expect($isListItemBodyNode(body)).toBe(true);
          body.append($createParagraphNode().append($createTextNode('more')));
        });
      });
      const edited = [
        [
          'list',
          [
            'listitem',
            'install',
            ['listitem-body', ['paragraph', 'note'], ['paragraph', 'more']],
          ],
          ['listitem', 'run'],
        ],
      ];
      expect(read(client2)).toEqual(edited);
      expect(read(client1)).toEqual(edited);
      expect(client1.getHTML()).toEqual(client2.getHTML());

      client1.stop();
      client2.stop();
    });
  },
);
