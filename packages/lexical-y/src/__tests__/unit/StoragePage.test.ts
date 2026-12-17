/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The claims of the "Storing rooms" documentation page
// (packages/lexical-website/docs/collaboration/y-storage.md): a room loaded
// from its stored Yjs state merges an offline client's edits; a room rebuilt
// from its Lexical JSON is a new document, with no item the stored room
// holds, into which the same client's copy merges as a second copy of the
// content; the rebuilt room keeps the document's root NodeState when its
// seed applies the root's JSON; and a new incarnation answers that client
// `stale` instead of syncing it. Keep the two in sync.

import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $parseSerializedNode,
  $setState,
  createState,
  defineExtension,
  type ElementNode,
  type LexicalWarning,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {
  createYWriter,
  editYState,
  readYState,
  seedYState,
} from '../../headless';
import {
  checkYSession,
  createYDoc,
  createYServerLayoutUpgrade,
  describeYRoom,
  getYGeneration,
  SEED_LAYOUT,
} from '../../server';

const warnings: LexicalWarning[] = [];
const config = {
  extensions: [
    defineExtension({dependencies: [RichTextExtension], name: 'storage-page'}),
  ],
  onWarn: (warning: LexicalWarning) => warnings.push(warning),
  schemaVersion: 1,
};

const titleState = createState('title', {
  parse: value => (typeof value === 'string' ? value : ''),
});

const text = (state: Uint8Array) =>
  readYState(state, config, () => $getRoot().getTextContent());
const title = (state: Uint8Array) =>
  readYState(state, config, () => $getState($getRoot(), titleState));

/**
 * A room seeded with one paragraph and a title, that a collaborator then
 * edited, and a client's offline edit of its stored state.
 */
function room() {
  const seed = seedYState(config, () => {
    $setState($getRoot(), titleState, 'Q3 plan');
    $getRoot().append(
      $createParagraphNode().append($createTextNode('Ship the beta')),
    );
  });
  const append = (state: Uint8Array, value: string, writer: string) =>
    editYState(
      state,
      config,
      () => {
        ($getRoot().getFirstChildOrThrow() as ElementNode).append(
          $createTextNode(value),
        );
      },
      {writer: createYWriter(writer)},
    ).state;
  const stored = append(seed, ' to everyone', 'Ana');
  // The client loaded the stored state, then edited it while offline.
  const offline = append(stored, ' on Friday', 'offline tab');
  return {offline, stored};
}

/** The room rebuilt from its JSON, as "Reseeding a room" in y.md does it. */
function rebuild(stored: Uint8Array) {
  const json = readYState(stored, config, () =>
    $getEditor().getEditorState().toJSON(),
  );
  return seedYState(config, () => {
    // The root's own JSON first: its NodeState, the document's metadata.
    $getRoot().updateFromJSON(json.root);
    for (const child of json.root.children) {
      $getRoot().append($parseSerializedNode(child));
    }
  });
}

/** What a client with unsent edits sends on reconnect: all the room lacks. */
function reconnect(roomState: Uint8Array, clientState: Uint8Array) {
  const doc = createYDoc(roomState);
  Y.applyUpdate(
    doc,
    Y.encodeStateAsUpdate(createYDoc(clientState), Y.encodeStateVector(doc)),
  );
  return Y.encodeStateAsUpdate(doc);
}

describe('Storing rooms', () => {
  test("a room loaded from its Yjs state merges an offline client's edits", () => {
    const {stored, offline} = room();
    expect(text(reconnect(stored, offline))).toBe(
      'Ship the beta to everyone on Friday',
    );
    expect(warnings).toEqual([]);
  });

  test('a room rebuilt from its JSON is a new document, which the same client duplicates', () => {
    const {stored, offline} = room();
    const rebuilt = rebuild(stored);
    expect(text(rebuilt)).toBe('Ship the beta to everyone');
    // Same text, other items: merged into the stored room, the rebuilt
    // room's content is a second copy (its root NodeState, written under an
    // id hashed from the same values, is the same item and stays one value).
    const both = reconnect(stored, rebuilt);
    expect(text(both).match(/Ship the beta to everyone/g)).toHaveLength(2);
    expect(title(both)).toBe('Q3 plan');
    // The offline client reconnects to the rebuilt room, with no fence: the
    // room lacks every item of its copy, so it receives all of them.
    const merged = text(reconnect(rebuilt, offline));
    expect(merged.match(/Ship the beta to everyone/g)).toHaveLength(2);
    expect(merged).toContain('Ship the beta to everyone on Friday');
  });

  test("a rebuild keeps the root's NodeState only when the seed applies the root's JSON", () => {
    const {stored} = room();
    expect(title(stored)).toBe('Q3 plan');
    expect(title(rebuild(stored))).toBe('Q3 plan');
    // Appending the children alone drops it.
    const json = readYState(stored, config, () =>
      $getEditor().getEditorState().toJSON(),
    );
    const childrenOnly = seedYState(config, () => {
      for (const child of json.root.children) {
        $getRoot().append($parseSerializedNode(child));
      }
    });
    expect(title(childrenOnly)).toBe('');
  });

  test("a rebuilt room's new incarnation fences the client instead of merging it", () => {
    const {stored} = room();
    // The generation the client's copy was made against.
    const handshake = createYServerLayoutUpgrade().handshake({
      generation: getYGeneration(createYDoc(stored), 'incarnation-1'),
      material: true,
    });
    // The rebuilt room, served under the incarnation issued for the rebuild.
    const verdict = checkYSession(
      describeYRoom(createYDoc(rebuild(stored)), {
        incarnation: 'incarnation-2',
        inherited: false,
        seedContract: SEED_LAYOUT,
      }),
      handshake,
    );
    expect(verdict.verdict).toBe('stale');
    // At the generation it was made against, the same client is admitted.
    expect(
      checkYSession(
        describeYRoom(createYDoc(stored), {
          incarnation: 'incarnation-1',
          inherited: false,
          seedContract: SEED_LAYOUT,
        }),
        handshake,
      ).verdict,
    ).toBe('admit');
  });
});
