/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type NodeKey,
  TextNode,
} from 'lexical';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

// https://github.com/meta/lexical/issues/4493
describe('registerNodeTransform while an update is pending', () => {
  let rootElement: HTMLDivElement;
  let editor: LexicalEditor;
  let updates: {dirty: number; tags: Set<string>}[];

  beforeEach(() => {
    rootElement = document.createElement('div');
    rootElement.contentEditable = 'true';
    document.body.appendChild(rootElement);
    editor = createEditor({
      onError: e => {
        throw e;
      },
    });
    editor.setRootElement(rootElement);
    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('hello')),
        );
      },
      {discrete: true},
    );
    updates = [];
    editor.registerUpdateListener(({dirtyElements, dirtyLeaves, tags}) => {
      updates.push({dirty: dirtyElements.size + dirtyLeaves.size, tags});
    });
  });

  afterEach(() => {
    editor.setRootElement(null);
    rootElement.remove();
  });

  async function flush() {
    // The pending update commits in a microtask and the deferred mark-dirty
    // update commits in the next one.
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
    }
  }

  function contentUpdatesWithoutHistoryMerge() {
    return updates.filter(u => u.dirty > 0 && !u.tags.has(HISTORY_MERGE_TAG));
  }

  test('does not attribute dirty nodes to a pending focus update', async () => {
    const transformed: NodeKey[] = [];
    editor.focus();
    editor.registerNodeTransform(TextNode, node => {
      transformed.push(node.getKey());
    });
    await flush();

    expect(contentUpdatesWithoutHistoryMerge()).toEqual([]);
    // The focus update itself is selection-only
    expect(updates[0].tags.has('focus')).toBe(true);
    expect(updates[0].dirty).toBe(0);
    // ...and the transform still ran on the existing node
    expect(transformed.length).toBeGreaterThan(0);
  });

  test('still runs the transform on nodes created by the pending update', async () => {
    let newKey: NodeKey | null = null;
    editor.update(() => {
      const text = $createTextNode('world');
      newKey = text.getKey();
      $getRoot().append($createParagraphNode().append(text));
    });
    const transformed = new Set<NodeKey>();
    editor.registerNodeTransform(TextNode, node => {
      transformed.add(node.getKey());
    });
    await flush();

    expect(newKey).not.toBe(null);
    expect(transformed.has(newKey!)).toBe(true);
    expect(transformed.size).toBe(2);
  });

  test('does not hide a real change in the pending update', async () => {
    editor.update(() => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('user edit')),
      );
    });
    editor.registerNodeTransform(TextNode, () => {});
    await flush();

    // The user's edit is still reported as a regular (non history-merge) change
    expect(contentUpdatesWithoutHistoryMerge()).toHaveLength(1);
    expect(
      editor.getEditorState().read(() => $getRoot().getTextContent()),
    ).toBe('hello\n\nuser edit');
  });

  test('marks nodes dirty with HISTORY_MERGE_TAG when nothing is pending', async () => {
    editor.registerNodeTransform(TextNode, () => {});
    await flush();

    expect(updates).toHaveLength(1);
    expect(updates[0].dirty).toBeGreaterThan(0);
    expect(updates[0].tags.has(HISTORY_MERGE_TAG)).toBe(true);
  });
});
