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
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $removeTableRowAtIndex,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

// $removeTableRowAtIndex keeps row spans valid, as $deleteTableRowAtSelection
// does (#10231).

type CellSpec = [text: string, rowSpan?: number, colSpan?: number];

function build(rows: CellSpec[][], skipTransforms = false): LexicalEditor {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [TableExtension],
      name: '[remove-table-row-at-index-spans]',
      onError(e: Error) {
        throw e;
      },
    }),
  );
  onTestFinished(() => editor.dispose());
  editor.update(
    () => {
      const table = $createTableNode();
      for (const row of rows) {
        const rowNode = $createTableRowNode();
        for (const [text, rowSpan = 1, colSpan = 1] of row) {
          rowNode.append(
            $createTableCellNode()
              .setRowSpan(rowSpan)
              .setColSpan(colSpan)
              .append($createParagraphNode().append($createTextNode(text))),
          );
        }
        table.append(rowNode);
      }
      $getRoot().clear().append(table);
    },
    skipTransforms ? {discrete: true, skipTransforms} : {discrete: true},
  );
  return editor;
}

function removeRow(editor: LexicalEditor, index: number): void {
  editor.update(
    () => {
      const table = $getRoot().getFirstChildOrThrow();
      if (!$isTableNode(table)) {
        throw new Error('Expected a table');
      }
      $removeTableRowAtIndex(table, index);
    },
    {discrete: true},
  );
}

// Each row's cells as text:rowSpan:colSpan. The table transform pads a row
// that an overlapping span leaves short, which shows up as extra empty cells.
function read(editor: LexicalEditor): string[][] {
  return editor.read(() => {
    const table = $getRoot().getFirstChildOrThrow();
    if (!$isTableNode(table)) {
      throw new Error('Expected a table');
    }
    return table.getChildren().map(row => {
      if (!$isTableRowNode(row)) {
        throw new Error('Expected a row');
      }
      return row
        .getChildren()
        .filter($isTableCellNode)
        .map(
          cell =>
            `${cell.getTextContent()}:${cell.getRowSpan()}:${cell.getColSpan()}`,
        );
    });
  });
}

describe('$removeTableRowAtIndex with row spans', () => {
  test('shortens a span through the removed row and moves a span that starts in it', () => {
    const editor = build([
      [['P'], ['X', 4], ['Q'], ['R']],
      [['A', 2], ['B'], ['C']],
      [['D', 1, 2]],
      [['E'], ['F'], ['G']],
    ]);
    removeRow(editor, 1);
    expect(read(editor)).toEqual([
      ['P:1:1', 'X:3:1', 'Q:1:1', 'R:1:1'],
      ['A:1:1', 'D:1:2'],
      ['E:1:1', 'F:1:1', 'G:1:1'],
    ]);
  });

  test('shortens a span from an earlier row that covers the removed row', () => {
    const editor = build([
      [['r0c0'], ['r0c1']],
      [['r1c0', 2], ['r1c1']],
      [['r2c1']],
      [['r3c0'], ['r3c1']],
    ]);
    removeRow(editor, 2);
    expect(read(editor)).toEqual([
      ['r0c0:1:1', 'r0c1:1:1'],
      ['r1c0:1:1', 'r1c1:1:1'],
      ['r3c0:1:1', 'r3c1:1:1'],
    ]);
  });

  test('moves a span that starts in the removed row after an earlier cell', () => {
    const editor = build([
      [['a'], ['b'], ['c']],
      [['d'], ['e', 2], ['f']],
      [['g'], ['h']],
    ]);
    removeRow(editor, 1);
    expect(read(editor)).toEqual([
      ['a:1:1', 'b:1:1', 'c:1:1'],
      ['g:1:1', 'e:1:1', 'h:1:1'],
    ]);
  });

  test('moves a cell that spans rows and columns', () => {
    const editor = build([[['A', 3, 2], ['b']], [['c']], [['d']]]);
    removeRow(editor, 0);
    expect(read(editor)).toEqual([['A:2:2', 'c:1:1'], ['d:1:1']]);
  });

  test('removes the last row when a span in it reaches past the table', () => {
    const editor = build([
      [['a'], ['b']],
      [['c', 2], ['d']],
    ]);
    removeRow(editor, 1);
    expect(read(editor)).toEqual([['a:1:1', 'b:1:1']]);
  });

  test('removes a row of a table without spans', () => {
    const editor = build([
      [['a'], ['b']],
      [['c'], ['d']],
    ]);
    removeRow(editor, 0);
    expect(read(editor)).toEqual([['c:1:1', 'd:1:1']]);
  });

  test('keeps the padding when the removed row was the only full-width one', () => {
    // Ragged, as after merged collaborative edits (transforms skipped). The
    // table is padded to its widest row before the removal, as
    // $deleteTableRowAtSelection does, so the width stays three columns.
    const editor = build(
      [
        [['a'], ['b']],
        [['c'], ['d'], ['e']],
        [['f'], ['g']],
      ],
      true,
    );
    removeRow(editor, 1);
    expect(read(editor)).toEqual([
      ['a:1:1', 'b:1:1', ':1:1'],
      ['f:1:1', 'g:1:1', ':1:1'],
    ]);
  });
});
