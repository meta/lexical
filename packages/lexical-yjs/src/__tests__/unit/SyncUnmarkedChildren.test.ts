/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {
  createBinding,
  type Provider,
  syncLexicalUpdateToYjs,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  defineExtension,
  type EditorState,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test, vi} from 'vitest';
import {Doc, encodeStateAsUpdate} from 'yjs';

import {CollabTextNode} from '../../CollabTextNode';

const noop = () => {};
const provider = {
  awareness: {
    getLocalState: () => null,
    getStates: () => new Map(),
    off: noop,
    on: noop,
    setLocalState: noop,
    setLocalStateField: noop,
  },
  connect: noop,
  disconnect: noop,
  off: noop,
  on: noop,
} as unknown as Provider;

const CLIENT_ID = 1;

// CI runs a few seeds; set SYNC_UNMARKED_FUZZ_SEEDS to run more locally.
const SEEDS = Number(process.env.SYNC_UNMARKED_FUZZ_SEEDS || 4);
const STEPS = 60;

/**
 * One editor bound to two documents. `doc` is synced from each update's own
 * marks; `reference` is synced as if every node were marked, which syncs
 * every child, as the binding did before it skipped unmarked ones.
 */
function buildEditorWithTwoBindings() {
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: null,
      name: '[sync-unmarked-children]',
      nodes: [ListNode, ListItemNode],
      onError: (error: Error) => {
        throw error;
      },
    }),
  );
  const doc = new Doc();
  const reference = new Doc();
  doc.clientID = CLIENT_ID;
  reference.clientID = CLIENT_ID;
  const binding = createBinding(
    editor,
    provider,
    'test',
    doc,
    new Map([['test', doc]]),
  );
  const referenceBinding = createBinding(
    editor,
    provider,
    'test',
    reference,
    new Map([['test', reference]]),
  );
  const unregister = editor.registerUpdateListener(
    ({
      prevEditorState,
      editorState,
      dirtyElements,
      dirtyLeaves,
      normalizedNodes,
      tags,
    }) => {
      syncLexicalUpdateToYjs(
        binding,
        provider,
        prevEditorState,
        editorState,
        dirtyElements,
        dirtyLeaves,
        normalizedNodes,
        tags,
      );
      const everyNode = new Map<NodeKey, boolean>();
      for (const key of editorState._nodeMap.keys()) {
        everyNode.set(key, false);
      }
      syncLexicalUpdateToYjs(
        referenceBinding,
        provider,
        prevEditorState,
        editorState,
        everyNode,
        new Set(),
        normalizedNodes,
        tags,
      );
    },
  );
  const dispose = () => {
    unregister();
    editor.dispose();
    doc.destroy();
    reference.destroy();
  };
  return {dispose, doc, editor, reference};
}

type Client = ReturnType<typeof buildEditorWithTwoBindings>;

let disposeClient = noop;
afterEach(() => {
  disposeClient();
  disposeClient = noop;
});

function client(): Client {
  const built = buildEditorWithTwoBindings();
  disposeClient = built.dispose;
  return built;
}

function expectSameDocuments({doc, reference}: Client) {
  expect(encodeStateAsUpdate(doc)).toEqual(encodeStateAsUpdate(reference));
}

function seed(editor: LexicalEditor, paragraphs: number) {
  editor.update(
    () => {
      const list = $createListNode('bullet').append(
        $createListItemNode().append($createTextNode('first item')),
        $createListItemNode().append($createTextNode('second item')),
      );
      $getRoot().append(
        ...Array.from({length: paragraphs}, (_, i) =>
          $createParagraphNode().append($createTextNode(`paragraph ${i}`)),
        ),
        list,
      );
    },
    {discrete: true},
  );
}

/** A small seeded generator, so a failing sequence can be replayed. */
function random(seedValue: number) {
  let state = seedValue >>> 0;
  return (below: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) % below) as number;
  };
}

function $nodes<T extends LexicalNode>(
  predicate: (node: LexicalNode) => node is T,
): T[] {
  const found: T[] = [];
  const visit = (node: LexicalNode) => {
    if (predicate(node)) {
      found.push(node);
    }
    if ($isElementNode(node)) {
      node.getChildren().forEach(visit);
    }
  };
  visit($getRoot());
  return found;
}

const $isBlock = (node: LexicalNode): node is ElementNode =>
  $isElementNode(node) && node.getParent() === $getRoot();

function $edit(pick: (below: number) => number) {
  const texts = $nodes($isTextNode);
  const blocks = $nodes($isBlock);
  const items = $nodes($isListItemNode);
  const text: TextNode | undefined = texts[pick(texts.length || 1)];
  const block: ElementNode | undefined = blocks[pick(blocks.length || 1)];
  switch (pick(9)) {
    case 0:
    case 1: {
      // Typing: the text node and its ancestors are marked.
      if (text) {
        const offset = pick(text.getTextContentSize() + 1);
        text.spliceText(offset, 0, 'x');
      }
      break;
    }
    case 2: {
      if (text && text.getTextContentSize() > 1) {
        text.spliceText(pick(text.getTextContentSize()), 1, '');
      }
      break;
    }
    case 3: {
      block?.insertAfter(
        $createParagraphNode().append($createTextNode(`new ${pick(1000)}`)),
      );
      break;
    }
    case 4: {
      if (block && blocks.length > 1) {
        block.remove();
      }
      break;
    }
    case 5: {
      const other = blocks[pick(blocks.length || 1)];
      if (block && other && other !== block) {
        other.insertBefore(block);
      }
      break;
    }
    case 6: {
      text?.toggleFormat('bold');
      break;
    }
    case 7: {
      // A paragraph moved into a list item and a list item's text moved out.
      const item = items[pick(items.length || 1)];
      if (item && text && !text.getParent()?.is(item)) {
        item.append(text);
      }
      break;
    }
    case 8: {
      const list = $nodes($isListNode)[0];
      list?.append(
        $createListItemNode().append($createTextNode(`item ${pick(1000)}`)),
      );
      break;
    }
  }
  if ($getRoot().getChildrenSize() === 0) {
    $getRoot().append($createParagraphNode());
  }
}

describe('syncLexicalUpdateToYjs: children an update did not mark', () => {
  test.each(Array.from({length: SEEDS}, (_, i) => i + 1))(
    'seed %i: the document is the one syncing every child gives, after every update',
    seedValue => {
      const pick = random(seedValue);
      const built = client();
      const {editor} = built;
      seed(editor, 6);
      expectSameDocuments(built);
      const earlier: EditorState[] = [editor.getEditorState()];
      for (let step = 0; step < STEPS; step++) {
        if (pick(10) === 0) {
          // An earlier state set back whole: only the root is marked.
          editor.setEditorState(earlier[pick(earlier.length)]);
        } else {
          editor.update(() => $edit(pick), {discrete: true});
        }
        earlier.push(editor.getEditorState());
        expectSameDocuments(built);
      }
    },
  );

  test('an earlier state set back whole reverts text the update did not mark', () => {
    const built = client();
    const {editor} = built;
    seed(editor, 3);
    const before = editor.getEditorState();
    // The paragraph keeps its instance: only the text node is cloned.
    editor.update(
      () => {
        $nodes($isTextNode)[1].setTextContent('changed');
      },
      {discrete: true},
    );
    expectSameDocuments(built);
    editor.setEditorState(before);
    expectSameDocuments(built);
  });

  test('typing in one paragraph syncs that paragraph alone', () => {
    const built = client();
    const {editor} = built;
    seed(editor, 100);
    const synced = vi.spyOn(
      CollabTextNode.prototype,
      'syncPropertiesAndTextFromLexical',
    );
    editor.update(
      () => {
        $nodes($isTextNode)[40].spliceText(0, 0, 'x');
      },
      {discrete: true},
    );
    // Once for the binding that follows the marks, once per text node for
    // the reference, which syncs every child.
    const texts = editor.read(() => $nodes($isTextNode).length);
    expect(synced).toHaveBeenCalledTimes(1 + texts);
    synced.mockRestore();
    expectSameDocuments(built);
  });
});
