/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {type Client, createTestConnection, waitForReact} from '../utils';

const $text = () => $getRoot().getAllTextNodes()[0];

const read = (client: Client) =>
  client.getEditor().read(() => $getRoot().getTextContent());

describe.each([[false], [true]])(
  'Collaboration emoji (useCollabV2: %s)',
  useCollabV2 => {
    // 😀 and 😁 share their first UTF-16 half, 🤔 and 🔔 their second.
    test.each([
      ['typed before another', 'hi 😀', 3, 3, '😁', 'hi 😁😀'],
      ['replaced, first half shared', 'hi 😀 all', 3, 5, '😁', 'hi 😁 all'],
      ['replaced, second half shared', 'hi 🤔 all', 3, 5, '🔔', 'hi 🔔 all'],
      ['given another skin tone', 'ok 👍🏻', 3, 7, '👍🏿', 'ok 👍🏿'],
    ])(
      'an emoji %s stays whole for every client',
      async (_name, initial, anchor, focus, typed, expected) => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const connection = createTestConnection(useCollabV2);
        const author = connection.createClient('1');
        const peer = connection.createClient('2');
        const late = connection.createClient('3');
        onTestFinished(() => {
          author.stop();
          peer.stop();
          late.stop();
          container.remove();
        });
        author.start(container);
        peer.start(container);
        await waitForReact(() => {
          author.update(() => {
            $getRoot()
              .clear()
              .append($createParagraphNode().append($createTextNode(initial)));
          });
        });
        expect(read(peer)).toBe(initial);

        await waitForReact(() => {
          author.update(() => {
            $text().select(anchor, focus).insertText(typed);
          });
        });
        // Opens the document after the edit, from the stored updates.
        await waitForReact(() => {
          late.start(container, undefined, {shouldBootstrapEditor: false});
        });

        expect(read(author)).toBe(expected);
        expect(read(peer)).toBe(expected);
        expect(read(late)).toBe(expected);
      },
    );
  },
);
