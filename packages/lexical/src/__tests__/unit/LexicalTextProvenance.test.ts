/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $setSelection,
  createEditor,
  INTERNAL_$recordTextMove,
  INTERNAL_$recordTextRetype,
  INTERNAL_registerTextProvenance,
  type LexicalEditor,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

function setup(texts: string[]) {
  const editor = createEditor({
    onError: e => {
      throw e;
    },
  });
  const unregister = INTERNAL_registerTextProvenance(editor);
  const keys: NodeKey[] = [];
  editor.update(
    () => {
      const p = $createParagraphNode();
      for (let i = 0; i < texts.length; i++) {
        const node = $createTextNode(texts[i]);
        if (i % 2 === 0 && texts.length > 1) {
          node.setFormat('bold');
        }
        keys.push(node.getKey());
        p.append(node);
      }
      $getRoot().append(p);
      $setSelection(null);
    },
    {discrete: true},
  );
  return {editor, keys, unregister};
}

function recordUpdate(editor: LexicalEditor, fn: () => void) {
  const prev = editor.getEditorState();
  editor.update(fn, {discrete: true});
  const next = editor.getEditorState();
  return {
    edits: next._textEdits?.get(prev._nodeMap) ?? null,
    provenance: next._textProvenanceEdits?.get(prev._nodeMap) ?? null,
  };
}

const $text = (key: NodeKey) => $getNodeByKey(key) as TextNode;

describe('EditorState._textProvenanceEdits (move, retype, removed nodes)', () => {
  test('full move records a move entry without attach/detach entries', () => {
    const {editor, keys, unregister} = setup(['#foo', 'bar']);
    const [toKey, fromKey] = keys;
    const {edits, provenance} = recordUpdate(editor, () => {
      const to = $text(toKey);
      const from = $text(fromKey);
      INTERNAL_$recordTextMove(from, to, 3, () => {
        to.setTextContent('#foobar');
        from.remove();
      });
    });
    expect(edits).toBe(null);
    expect(provenance).toEqual([['move', fromKey, toKey, 3, 3, 4]]);
    unregister();
  });

  test('partial move records a move entry without attach/detach entries', () => {
    const {editor, keys, unregister} = setup(['#foo', 'bar baz']);
    const [toKey, fromKey] = keys;
    const {edits, provenance} = recordUpdate(editor, () => {
      const to = $text(toKey);
      const from = $text(fromKey);
      INTERNAL_$recordTextMove(from, to, 3, () => {
        to.setTextContent('#foobar');
        from.setTextContent(' baz');
      });
    });
    expect(edits).toBe(null);
    expect(provenance).toEqual([['move', fromKey, toKey, 3, 7, 4]]);
    unregister();
  });

  test('retype records a retype entry without attach/detach entries', () => {
    const {editor, keys, unregister} = setup(['#foo']);
    const [prevKey] = keys;
    let nextKey = '';
    const {edits, provenance} = recordUpdate(editor, () => {
      const prev = $text(prevKey);
      const next = $createTextNode('#foo');
      nextKey = next.getKey();
      prev.replace(next);
      INTERNAL_$recordTextRetype(prev, next);
    });
    expect(edits).toBe(null);
    expect(provenance).toEqual([['retype', prevKey, nextKey]]);
    unregister();
  });

  test('removed node guards prevent false move and retype entries', () => {
    // 1. Move when `from` was already removed before INTERNAL_$recordTextMove
    {
      const {editor, keys, unregister} = setup(['#foo', 'bar']);
      const [toKey, fromKey] = keys;
      const {provenance} = recordUpdate(editor, () => {
        const to = $text(toKey);
        const from = $text(fromKey);
        from.remove();
        INTERNAL_$recordTextMove(from, to, 3, () => {
          to.setTextContent('#foobar');
        });
      });
      expect(provenance).toEqual([['set', toKey, '#foo', '#foobar']]);
      unregister();
    }

    // 2. Move when `from` is removed and re-attached elsewhere during fn
    {
      const {editor, keys, unregister} = setup(['#foo', 'bar']);
      const [toKey, fromKey] = keys;
      const {provenance} = recordUpdate(editor, () => {
        const to = $text(toKey);
        const from = $text(fromKey);
        const otherParagraph = $createParagraphNode();
        $getRoot().append(otherParagraph);
        INTERNAL_$recordTextMove(from, to, 3, () => {
          to.setTextContent('#foobar');
          from.remove();
          otherParagraph.append(from);
        });
      });
      expect(provenance).toEqual([['set', toKey, '#foo', '#foobar']]);
      unregister();
    }

    // 3. Retype when `next` is removed / unattached (`next.__parent === null`)
    {
      const {editor, keys, unregister} = setup(['#foo']);
      const [prevKey] = keys;
      const {provenance} = recordUpdate(editor, () => {
        const prev = $text(prevKey);
        const next = $createTextNode('#foo');
        prev.remove();
        INTERNAL_$recordTextRetype(prev, next);
      });
      expect(provenance).toBe(null);
      unregister();
    }

    // 4. Retype when `prev` is still attached (`prev.__parent !== null`)
    {
      const {editor, keys, unregister} = setup(['#foo']);
      const [prevKey] = keys;
      const {provenance} = recordUpdate(editor, () => {
        const prev = $text(prevKey);
        const next = $createTextNode('#foo').setFormat('bold');
        prev.insertAfter(next);
        INTERNAL_$recordTextRetype(prev, next);
      });
      expect(provenance).toBe(null);
      unregister();
    }
  });

  test('ref-counting stays balanced across multiple registrations and idempotent cleanups', () => {
    const editor = createEditor({
      onError: e => {
        throw e;
      },
    });
    expect(editor._textProvenanceCount).toBe(0);
    const stop1 = INTERNAL_registerTextProvenance(editor);
    const stop2 = INTERNAL_registerTextProvenance(editor);
    expect(editor._textProvenanceCount).toBe(2);
    stop1();
    stop1(); // idempotent
    expect(editor._textProvenanceCount).toBe(1);
    stop2();
    expect(editor._textProvenanceCount).toBe(0);
    expect(editor._recordTextEdits).toBe(false);
  });
});
