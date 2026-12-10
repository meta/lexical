/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Suggestions between two editors bound to their own Yjs documents with
// `YCollabExtension`, whose updates are delivered at once or held (as while
// a peer is offline) and delivered together.

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {
  $acceptSuggestion,
  $getAcceptedTextContent,
  $getNodeMarkIDs,
  $rejectSuggestion,
  SuggestedDeletionExtension,
  SuggestedInsertionExtension,
  SuggestionExtension,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setCompositionKey,
  $setSelection,
  COMPOSITION_START_COMMAND,
  configExtension,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  type ElementNode,
  type LexicalCommand,
  type LexicalEditor,
  type TextNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {createYDoc, YCollabExtension, type YDoc} from '../..';

interface Peer {
  doc: YDoc;
  editor: LexicalEditor;
  name: string;
}

interface Session {
  a: Peer;
  b: Peer;
  /** Hold the updates of both peers until `sync` */
  offline: () => void;
  sync: () => Promise<void>;
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

async function createSession(
  text: string,
  modes: {a: boolean; b: boolean},
): Promise<Session> {
  const network = {};
  let online = true;
  const held: [Peer, Uint8Array][] = [];
  const peers: Peer[] = [];
  for (const name of ['a', 'b'] as const) {
    const doc = createYDoc(null, {gc: true});
    doc.clientID = peers.length + 1;
    let count = 0;
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(YCollabExtension, {
            doc,
            onYStatus: null,
            schemaVersion: 1,
            selfCheck: true,
          }),
          configExtension(SuggestionExtension, {
            author: name,
            createSuggestionID: () => `${name}${++count}`,
            isOwnSuggestion: (id, author) => id.startsWith(author),
            suggesting: modes[name],
          }),
        ],
        name: `[${name}]`,
        namespace: 'suggestions',
        onError: error => {
          throw error;
        },
      }),
    );
    onTestFinished(() => editor.dispose());
    const peer = {doc, editor, name};
    peers.push(peer);
    doc.on('update', (bytes: Uint8Array, origin: unknown) => {
      if (origin === network) {
        return;
      }
      const other = peers.find(candidate => candidate !== peer);
      if (other === undefined) {
        return;
      }
      if (online) {
        Y.applyUpdate(other.doc, bytes, network);
      } else {
        held.push([other, bytes]);
      }
    });
  }
  const [a, b] = peers;
  a.editor.update(
    () => {
      $getRoot()
        .clear()
        .append($createParagraphNode().append($createTextNode(text)));
    },
    {discrete: true},
  );
  getExtensionDependencyFromEditor(
    a.editor,
    YCollabExtension,
  ).output.binding.initialize();
  await flush();
  expect(view(b)).toBe(view(a));
  return {
    a,
    b,
    offline: () => {
      online = false;
    },
    sync: async () => {
      online = true;
      for (let round = 0; round < 4; round++) {
        for (const [peer, bytes] of held.splice(0)) {
          Y.applyUpdate(peer.doc, bytes, network);
        }
        await flush();
      }
    },
  };
}

/** Each TextNode with its pending insertion (+) and deletion (-) ids */
function view(peer: Peer): string {
  return peer.editor.read(() =>
    $getRoot()
      .getChildren()
      .map(block =>
        ($isElementNode(block) ? block.getAllTextNodes() : [])
          .map(node => {
            const ids = [
              ...$getNodeMarkIDs(SuggestedInsertionExtension, node).map(
                id => '+' + id,
              ),
              ...$getNodeMarkIDs(SuggestedDeletionExtension, node).map(
                id => '-' + id,
              ),
            ];
            return (
              JSON.stringify(node.getTextContent()) +
              (ids.length > 0 ? `[${ids.join(',')}]` : '')
            );
          })
          .join(' '),
      )
      .join(' / '),
  );
}

function update(peer: Peer, fn: () => void) {
  peer.editor.update(fn, {discrete: true});
}

function dispatch<T>(peer: Peer, command: LexicalCommand<T>, payload: T) {
  update(peer, () => {
    peer.editor.dispatchCommand(command, payload);
  });
}

/** Select `[start, end)` of the first paragraph's text */
function select(peer: Peer, start: number, end = start) {
  update(peer, () => {
    const paragraph = $getRoot().getFirstChildOrThrow() as ElementNode;
    const locate = (offset: number, preferNext: boolean) => {
      let acc = 0;
      const texts = paragraph.getAllTextNodes();
      for (let i = 0; i < texts.length; i++) {
        const size = texts[i].getTextContentSize();
        if (
          offset < acc + size ||
          (offset === acc + size && (!preferNext || i === texts.length - 1))
        ) {
          return [texts[i], offset - acc] as const;
        }
        acc += size;
      }
      throw new Error(`offset ${offset} out of range`);
    };
    const [startNode, startOffset] = locate(start, start !== end);
    const [endNode, endOffset] = locate(end, false);
    const selection = $createRangeSelection();
    selection.anchor.set(startNode.getKey(), startOffset, 'text');
    selection.focus.set(endNode.getKey(), endOffset, 'text');
    $setSelection(selection);
  });
}

function typeText(peer: Peer, text: string) {
  for (const character of text) {
    dispatch(peer, CONTROLLED_TEXT_INSERTION_COMMAND, character);
  }
}

describe('suggestions between two peers of @lexical/y', () => {
  test('an insertion made inside a range that someone else suggests deleting survives the deletion being accepted', async () => {
    const {a, b, offline, sync} = await createSession('Ship in Q3 2027.', {
      a: true,
      b: true,
    });
    offline();
    // A suggests deleting "Q3" while B, who does not see that yet, types
    // inside it
    select(a, 8, 10);
    dispatch(a, DELETE_CHARACTER_COMMAND, true);
    select(b, 9);
    typeText(b, 'X');
    expect(view(a)).toBe('"Ship in " "Q3"[-a1] " 2027."');
    expect(view(b)).toBe('"Ship in Q" "X"[+b1] "3 2027."');
    await sync();
    // The deletion's run in the Yjs text extends over what was inserted
    // inside it: B's text is under A's deletion on both peers
    const merged = '"Ship in " "Q"[-a1] "X"[+b1,-a1] "3"[-a1] " 2027."';
    expect(view(a)).toBe(merged);
    expect(view(b)).toBe(merged);
    // Accepting the deletion deletes what was in the document, and leaves
    // B's suggestion to be decided
    update(a, () => {
      $acceptSuggestion('a1');
    });
    await sync();
    const accepted = '"Ship in " "X"[+b1] " 2027."';
    expect(view(a)).toBe(accepted);
    expect(view(b)).toBe(accepted);
    expect(b.editor.read(() => $getAcceptedTextContent())).toBe(
      'Ship in  2027.',
    );
    update(b, () => {
      $rejectSuggestion('b1');
    });
    await sync();
    expect(view(a)).toBe('"Ship in  2027."');
    expect(view(b)).toBe(view(a));
  });

  // What the fix above cannot cover without a key that does not extend over
  // concurrent insertions in @lexical/y: text typed in Editing mode has no
  // suggestion of its own to be kept by
  test('known limit: plain text typed concurrently inside the range is deleted with it', async () => {
    const {a, b, offline, sync} = await createSession('Ship in Q3 2027.', {
      a: true,
      b: false,
    });
    offline();
    select(a, 8, 10);
    dispatch(a, DELETE_CHARACTER_COMMAND, true);
    select(b, 9);
    typeText(b, 'X');
    await sync();
    expect(view(a)).toBe('"Ship in " "QX3"[-a1] " 2027."');
    expect(view(b)).toBe(view(a));
    update(a, () => {
      $acceptSuggestion('a1');
    });
    await sync();
    expect(view(b)).toBe('"Ship in  2027."');
  });

  test("text composed while a collaborator's edit arrives is still a pending insertion", async () => {
    const {a, b, sync} = await createSession('abcd', {a: false, b: true});
    // B composes at the end
    select(b, 4);
    update(b, () => {
      b.editor.dispatchCommand(COMPOSITION_START_COMMAND, {
        data: '',
        timeStamp: Number.MAX_SAFE_INTEGER,
      } as CompositionEvent);
    });
    expect(b.editor.isComposing()).toBe(true);
    const compose = (composed: string, previous: string) =>
      update(b, () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          throw new Error('no selection');
        }
        const node = selection.anchor.getNode() as TextNode;
        const at = selection.anchor.offset - previous.length;
        node.spliceText(at, previous.length, composed, true);
      });
    compose('日', '');
    // A deletes "a" in Editing mode, and B receives it mid-composition
    update(a, () => {
      const text = $getRoot().getAllTextNodes()[0];
      if (!$isTextNode(text)) {
        throw new Error('no text');
      }
      text.spliceText(0, 1, '');
    });
    await sync();
    compose('日本', '日');
    update(b, () => $setCompositionKey(null));
    await sync();
    expect(view(b)).toBe('"bcd" "日本"[+b1]');
    expect(view(a)).toBe(view(b));
    expect(a.editor.read(() => $getAcceptedTextContent())).toBe('bcd');
  });

  // Known limit (see `$rebaseCompositionBase`): the composition took "d" out
  // of B's document before A's deletion of it arrived, so that deletion
  // leaves no trace in what B's editor can compare, and "d" is put back as
  // B's pending deletion. Telling the two apart needs the collaboration
  // layer. Until then the text comes back visibly, rather than text that is
  // still in the document being lost when the collaborator left it alone.
  // Fixed by: a follow-up pull request to `@lexical/y` in which the binding
  // reports that a collaborator deleted items the composition replaced, so
  // that `@lexical/mark` does not put that text back.
  test.fails(
    'should leave deleted the text that a composition replaced when a collaborator deleted the same text meanwhile',
    async () => {
      const {a, b, sync} = await createSession('abcd', {a: false, b: true});
      select(b, 4);
      update(b, () => {
        b.editor.dispatchCommand(COMPOSITION_START_COMMAND, {
          data: '',
          timeStamp: Number.MAX_SAFE_INTEGER,
        } as CompositionEvent);
      });
      const compose = (composed: string, replaced: string) =>
        update(b, () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            throw new Error('no selection');
          }
          const node = selection.anchor.getNode() as TextNode;
          const at = selection.anchor.offset - replaced.length;
          node.spliceText(at, replaced.length, composed, true);
        });
      compose('日', 'd');
      // A deletes "a" and "d"
      update(a, () => {
        const text = $getRoot().getAllTextNodes()[0] as TextNode;
        text.spliceText(3, 1, '');
        text.spliceText(0, 1, '');
      });
      await sync();
      compose('日本', '日');
      update(b, () => $setCompositionKey(null));
      await sync();
      // A failure to converge must not count as the expected failure
      if (view(a) !== view(b)) {
        return;
      }
      // Today: '"bc" "d"[-b1] "日本"[+b1]'
      expect(view(b)).toBe('"bc" "日本"[+b1]');
    },
  );

  test.each([
    ['while a collaborator deletes other text', true],
    ['on its own', false],
  ])(
    'text that a composition replaces by itself stays a pending deletion, %s',
    async (_label, remote) => {
      const {a, b, sync} = await createSession('abcd', {a: false, b: true});
      select(b, 4);
      update(b, () => {
        b.editor.dispatchCommand(COMPOSITION_START_COMMAND, {
          data: '',
          timeStamp: Number.MAX_SAFE_INTEGER,
        } as CompositionEvent);
      });
      // The input method takes the "d" before the caret into what it
      // composes, as a DOM mutation: no command sees it go
      const compose = (composed: string, replaced: string) =>
        update(b, () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            throw new Error('no selection');
          }
          const node = selection.anchor.getNode() as TextNode;
          const at = selection.anchor.offset - replaced.length;
          node.spliceText(at, replaced.length, composed, true);
        });
      compose('日', 'd');
      if (remote) {
        update(a, () => {
          ($getRoot().getAllTextNodes()[0] as TextNode).spliceText(0, 1, '');
        });
        await sync();
      }
      compose('日本', '日');
      update(b, () => $setCompositionKey(null));
      await sync();
      expect(view(b)).toBe(`"${remote ? 'bc' : 'abc'}" "d"[-b1] "日本"[+b1]`);
      expect(view(a)).toBe(view(b));
      expect(a.editor.read(() => $getAcceptedTextContent())).toBe(
        remote ? 'bcd' : 'abcd',
      );
    },
  );
});
