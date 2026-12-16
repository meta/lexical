/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The claims of the "Storing rooms" documentation page
// (packages/lexical-website/docs/collaboration/y-storage.md): a copy of a
// room's Yjs state merges an offline client's edits, while a room rebuilt
// from its Lexical JSON is a new document, with new item ids, into which
// the same client's copy merges as a second copy of the content. Keep the
// two in sync.

import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $parseSerializedNode,
  defineExtension,
  type LexicalWarning,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {
  createYDoc,
  createYWriter,
  editYState,
  readYState,
  seedYState,
} from '../../headless';
import {
  checkYSession,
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

const text = (state: Uint8Array) =>
  readYState(state, config, () => $getRoot().getTextContent());

/**
 * A room seeded with one paragraph that a collaborator then edited, and a
 * client's offline edit of its stored state.
 */
function room() {
  const seed = seedYState(config, () => {
    $getRoot().append(
      $createParagraphNode().append($createTextNode('Ship the beta')),
    );
  });
  const append = (state: Uint8Array, value: string, writer: string) =>
    editYState(
      state,
      config,
      () => {
        $getRoot().getFirstChildOrThrow().append($createTextNode(value));
      },
      {writer: createYWriter(writer)},
    ).state;
  const stored = append(seed, ' to everyone', 'Ana');
  // The client loaded the stored state, then edited it while offline.
  const offline = append(stored, ' on Friday', 'offline tab');
  return {offline, stored};
}

/** The client ids that wrote a state. */
const clients = (state: Uint8Array) => [
  ...Y.decodeStateVector(Y.encodeStateVectorFromUpdate(state)).keys(),
];

describe('Storing rooms', () => {
  test("a room loaded from its Yjs state merges an offline client's edits", () => {
    const {stored, offline} = room();
    const doc = createYDoc(stored);
    // What the client sends on reconnect: everything the room lacks.
    Y.applyUpdate(
      doc,
      Y.encodeStateAsUpdate(createYDoc(offline), Y.encodeStateVector(doc)),
    );
    expect(text(Y.encodeStateAsUpdate(doc))).toBe(
      'Ship the beta to everyone on Friday',
    );
    expect(warnings).toEqual([]);
  });

  test('a room rebuilt from its JSON is a new document, which the same client duplicates', () => {
    const {stored, offline} = room();
    // The reader's copy: the editor state as JSON, then seeded again.
    const json = readYState(stored, config, () =>
      $getEditor().getEditorState().toJSON(),
    );
    const rebuilt = seedYState(config, () => {
      for (const child of json.root.children) {
        $getRoot().append($parseSerializedNode(child));
      }
    });
    expect(text(rebuilt)).toBe('Ship the beta to everyone');
    // Same text, other items: no client id of the original wrote it.
    expect(clients(rebuilt).some(id => clients(stored).includes(id))).toBe(
      false,
    );
    // The offline client reconnects to the rebuilt room, with no fence: the
    // room lacks every item of its copy, so it receives all of them.
    const doc = createYDoc(rebuilt);
    Y.applyUpdate(
      doc,
      Y.encodeStateAsUpdate(createYDoc(offline), Y.encodeStateVector(doc)),
    );
    const merged = text(Y.encodeStateAsUpdate(doc));
    expect(merged.match(/Ship the beta to everyone/g)).toHaveLength(2);
    expect(merged).toContain('Ship the beta to everyone on Friday');
  });

  test("a rebuilt room's new incarnation fences the client instead of merging it", () => {
    const {stored} = room();
    // The generation the client's copy was made against, and the rebuilt
    // room's, under the incarnation the server issued for the rebuild.
    const before = getYGeneration(createYDoc(stored), 'incarnation-1');
    const handshake = createYServerLayoutUpgrade().handshake({
      generation: before,
      material: true,
    });
    // A rebuilt room is served under a new incarnation: the server replaces
    // it whenever it recreates, restores or rebuilds a room.
    const verdict = checkYSession(
      describeYRoom(createYDoc(stored), {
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
