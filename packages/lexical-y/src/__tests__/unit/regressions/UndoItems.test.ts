/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createTableSelectionFrom,
  $isTableSelection,
  type TableCellNode,
  type TableNode,
  type TableRowNode,
} from '@lexical/table';
import * as Y from '@y/y';
import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isNodeSelection,
  $isRangeSelection,
  $nodesOfType,
  $setSelection,
  defineExtension,
  type ParagraphNode,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';

import {bindFresh, seedShapes} from '../../catalog/bind';
import {DEFAULT_CONFIG} from '../../catalog/configs';
import {DownstreamCitationNode} from '../../catalog/downstream';
import {
  type NodeShape,
  shape as catalogShape,
  shapesWith,
} from '../../catalog/nodes';

function $table() {
  return $getRoot().getFirstChildOrThrow() as TableNode;
}

function $backwardSelection() {
  const table = $table();
  const first = table.getFirstChildOrThrow() as TableRowNode;
  const last = table.getLastChildOrThrow() as TableRowNode;
  return $createTableSelectionFrom(
    table,
    last.getLastChildOrThrow() as TableCellNode,
    first.getFirstChildOrThrow() as TableCellNode,
  );
}

test.each(shapesWith('table'))(
  'undo restores a backward selection in $name',
  node => {
    const p = bindFresh(seedShapes([node]), DEFAULT_CONFIG, 'extension');
    onTestFinished(() => p.dispose());
    const {editor} = p;
    editor.update(() => $setSelection($backwardSelection()), {discrete: true});
    editor.update(
      () => {
        const text = $createTextNode('replacement');
        $table().replace($createParagraphNode().append(text));
        text.selectEnd();
      },
      {discrete: true},
    );
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    editor.read(() => {
      const selection = $getSelection();
      expect(
        $isTableSelection(selection) && selection.is($backwardSelection()),
      ).toBe(true);
    });
    editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(editor.read(() => $isRangeSelection($getSelection()))).toBe(true);
    expect(p.errors).toEqual([]);
  },
);

function editNote(shapes: readonly NodeShape[], $select: () => void) {
  const state = seedShapes([...shapes, catalogShape('paragraph/empty')]);
  const a = bindFresh(
    state,
    {...DEFAULT_CONFIG, dom: 'jsdom'},
    'extension',
    undefined,
    {
      extraNodes: [
        defineExtension({
          name: 'test/table-highlights',
          theme: {tableCellSelected: 'selected-cell'},
        }),
      ],
    },
  );
  const b = bindFresh(state, DEFAULT_CONFIG, 'binding');
  onTestFinished(() => {
    b.dispose();
    a.dispose();
  });
  a.editor.update($select, {discrete: true});
  a.editor.update(
    () => {
      const text = $createTextNode('local');
      // Appending a sibling would also dirty the table and refresh its highlight.
      ($getRoot().getLastChildOrThrow() as ParagraphNode).append(text);
      text.selectEnd();
    },
    {discrete: true},
  );
  return {
    a,
    b,
    sync: () => Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc), 'peer'),
  };
}

test.each(['before', 'after'])(
  'a peer inserts a row between the endpoints %s undo',
  when => {
    const node = catalogShape('table/list-in-cell');
    const {a, b, sync} = editNote([node], () =>
      $setSelection($backwardSelection()),
    );
    const highlighted = () => a.root!.querySelectorAll('.selected-cell').length;
    b.editor.update(
      () => {
        const inserted = (node.$block() as TableNode).getFirstChildOrThrow();
        $table().getFirstChildOrThrow().insertAfter(inserted);
      },
      {discrete: true},
    );
    if (when === 'before') {
      sync();
    }
    a.binding.undo();
    if (when === 'after') {
      expect(highlighted()).toBe(4);
      a.binding.redo();
      expect(highlighted()).toBe(0);
      a.binding.undo();
      expect(highlighted()).toBe(4);
      sync();
    }
    expect(highlighted()).toBe(0);
    a.editor.read(() => {
      expect($table().getChildrenSize()).toBe(3);
      expect($isTableSelection($getSelection())).toBe(false);
      expect($getRoot().getTextContent()).not.toContain('local');
    });
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  },
);

test('undo selects only the surviving citation, not an identical replacement', () => {
  const node = catalogShape('downstream/citation');
  const {a, b, sync} = editNote([node, node], () => {
    const selection = $createNodeSelection();
    for (const citation of $nodesOfType(DownstreamCitationNode)) {
      selection.add(citation.getKey());
    }
    $setSelection(selection);
  });
  b.editor.update(
    () => {
      $getRoot().getFirstChildOrThrow().replace(node.$block());
    },
    {discrete: true},
  );
  sync();
  a.binding.undo();
  a.editor.read(() => {
    expect($nodesOfType(DownstreamCitationNode)).toHaveLength(2);
    const selection = $getSelection();
    expect(
      $isNodeSelection(selection) &&
        selection.getNodes().map(n => n.getParentOrThrow().getKey()),
    ).toEqual([$getRoot().getChildAtIndex(1)!.getKey()]);
  });
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});

test.each(['insertion', 'citation'])(
  'undo after a peer removes the %s does not select cells from another step',
  removed => {
    const citation = catalogShape('downstream/citation');
    const {a, b, sync} = editNote(
      [catalogShape('table/list-in-cell'), citation],
      () => {
        const selection = $createNodeSelection();
        selection.add($nodesOfType(DownstreamCitationNode)[0].getKey());
        $setSelection(selection);
      },
    );
    // A separate edit starts with the table selected.
    const $word = () =>
      ($getRoot().getLastChildOrThrow() as ParagraphNode).getAllTextNodes()[0];
    const um = a.binding.undoManager!;
    um.stopCapturing();
    a.editor.update(() => $setSelection($backwardSelection()), {
      discrete: true,
    });
    a.editor.update(
      () => {
        $word().spliceText(2, 0, 'X');
        $word().selectEnd();
      },
      {discrete: true},
    );
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc), 'peer');
    b.editor.update(
      () => {
        if (removed === 'insertion') {
          $word().spliceText(2, 1, '');
        } else {
          $getRoot().getChildAtIndex(1)!.replace(citation.$block());
        }
      },
      {discrete: true},
    );
    sync();
    const highlighted = () => a.root!.querySelectorAll('.selected-cell').length;
    expect(um.undoStack).toHaveLength(2);
    if (removed === 'citation') {
      expect(a.binding.undo()).toBe(true);
      expect(highlighted()).toBe(4);
    }
    // Yjs skips the second step when the peer already removed its X.
    expect(a.editor.read(() => $word().getTextContent())).toBe('local');
    expect(a.binding.undo()).toBe(true);
    expect(um.undoStack).toHaveLength(0);
    expect(highlighted()).toBe(0);
    a.editor.read(() => {
      expect($getRoot().getLastChildOrThrow().getTextContent()).toBe('');
      const selection = $getSelection();
      expect($isTableSelection(selection)).toBe(false);
      expect($isNodeSelection(selection)).toBe(removed === 'insertion');
      if (removed === 'citation') {
        expect($isRangeSelection(selection) && selection.isCollapsed()).toBe(
          true,
        );
        expect(
          $isRangeSelection(selection) &&
            selection.anchor.getNode().getTopLevelElementOrThrow().getKey(),
        ).toBe($getRoot().getLastChildOrThrow().getKey());
      }
    });
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  },
);

test('redo remembers the direction of a pending table selection', () => {
  const {a} = editNote([catalogShape('table/list-in-cell')], () =>
    $getRoot().getLastChildOrThrow().selectEnd(),
  );
  a.editor.update(() => $setSelection($backwardSelection()), {discrete: true});
  const $forward = () => {
    const s = $backwardSelection();
    s.set(s.tableKey, s.focus.key, s.anchor.key);
    return s;
  };
  a.editor.update(() => $setSelection($forward()));
  a.binding.undo();
  a.binding.redo();
  a.editor.read(() => {
    const s = $getSelection();
    expect($isTableSelection(s) && s.is($forward())).toBe(true);
  });
  expect(a.errors).toEqual([]);
});

test.each(['new', 'one\ttwo\nthree\tfour'])(
  'redo restores the caret in the first pasted cell (%j)',
  text => {
    const p = bindFresh(
      seedShapes([catalogShape('table/list-in-cell')]),
      DEFAULT_CONFIG,
      'extension',
    );
    onTestFinished(() => p.dispose());
    const {editor, binding} = p;
    editor.update(() => $setSelection($backwardSelection()), {discrete: true});
    editor.update(() => $getSelection()!.insertRawText(text), {discrete: true});
    expect(binding.getCursor()).toBeNull();
    binding.undo();
    editor.read(() => {
      const s = $getSelection();
      expect($isTableSelection(s) && s.is($backwardSelection())).toBe(true);
    });
    binding.redo();
    editor.read(() => {
      const s = $getSelection();
      expect(
        $isRangeSelection(s) &&
          s.isCollapsed() && [
            s.anchor.getNode().getTextContent(),
            s.anchor.offset,
          ],
      ).toEqual([text.split('\t')[0], 0]);
    });
    expect(p.errors).toEqual([]);
  },
);
