/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {$toggleLink, LinkNode} from '@lexical/link';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {expect, it} from 'vitest';
import {encodeStateAsUpdate, type UndoManager} from 'yjs';

import {type Client, createTestConnection, waitForReact} from '../utils';

it.each(
  [false, true].flatMap(v2 =>
    [false, true].flatMap(reverse =>
      [false, true].flatMap(reload =>
        [false, true].map(interleave => ({interleave, reload, reverse, v2})),
      ),
    ),
  ),
)(
  'inline split retains upstream undo/redo semantics: %j',
  async ({v2, reverse, reload, interleave}) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const connection = createTestConnection(v2);
    const a = connection.createClient('1');
    const b = connection.createClient('2');
    a.getDoc().clientID = reverse ? 200 : 100;
    b.getDoc().clientID = reverse ? 100 : 200;
    let c: Client | undefined;
    a.start(container, undefined, {nodes: [LinkNode]});
    b.start(container, undefined, {nodes: [LinkNode]});
    const history = (a.getEditor() as unknown as Record<symbol, UndoManager>)[
      Symbol.for('@lexical/yjs/UndoManager')
    ];
    const text = (client: Client) =>
      client.getEditor().read('latest', () => $getRoot().getTextContent());
    try {
      await waitForReact(() => {});
      await waitForReact(() =>
        a.update(() => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append(
                $createTextNode('Check out the website!'),
              ),
            );
        }),
      );
      history.stopCapturing();
      await waitForReact(() =>
        a.update(() => {
          const node = $getRoot().getFirstDescendant();
          if (!$isTextNode(node)) throw new Error('Expected text');
          node.select(14, 21);
          $toggleLink('https://');
        }),
      );
      await waitForReact(() =>
        b.update(() => {
          const node = $getRoot().getLastDescendant();
          if (!$isTextNode(node)) throw new Error('Expected trailing text');
          node.select(0, 0).insertText(' now');
        }),
      );
      const linked = a.getContainer().innerHTML;
      b.disconnect();
      await waitForReact(() =>
        a.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
      );
      expect.soft(history.canRedo()).toBe(true);
      await waitForReact(() => b.connect());
      // Match the existing upstream browser assertions, including V2's documented loss on Undo.
      expect
        .soft(text(a))
        .toBe(v2 ? 'Check out the website!' : 'Check out the website! now');
      if (reload) {
        c = connection.createClient('3');
        c._updates.push(encodeStateAsUpdate(a.getDoc()));
        c.start(container, undefined, {nodes: [LinkNode]});
        await waitForReact(() => {});
        expect.soft(text(c)).toBe(text(a));
      }
      if (interleave) {
        await waitForReact(() =>
          b.getEditor().dispatchCommand(UNDO_COMMAND, undefined),
        );
        expect.soft(text(a)).toBe('Check out the website!');
        await waitForReact(() =>
          b.getEditor().dispatchCommand(REDO_COMMAND, undefined),
        );
      }
      await waitForReact(() =>
        a.getEditor().dispatchCommand(REDO_COMMAND, undefined),
      );
      expect.soft(a.getContainer().innerHTML).toBe(linked);
      expect.soft(text(b)).toBe('Check out the website now!');
    } finally {
      c?.stop();
      a.stop();
      b.stop();
      container.remove();
    }
  },
);
