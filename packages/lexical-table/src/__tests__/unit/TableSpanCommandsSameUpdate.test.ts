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
  $createTableNodeWithDimensions,
  $createTableSelectionFrom,
  $deleteTableColumnAtSelection,
  $insertTableColumnAtNode,
  $insertTableRowAtNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $mergeCells,
  TableExtension,
  type TableNode,
} from '@lexical/table';
import {
  $createTextNode,
  $getRoot,
  $isElementNode,
  $setSelection,
  defineExtension,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// Inserting a row or column grows a merged cell that it passes through, and
// deleting columns trims one that reaches past them. Such a cell appears once
// per grid row or column it covers. When it is already writable in the current
// update (merged earlier in the same update, or grown by an earlier insert, as
// when the table menu inserts one row per selected row in one update),
// setRowSpan and setColSpan change it in place, so it must be changed once.

// A 3 x 4 table whose cells A1:C2 are merged. Its rows are then:
//   row 0: [A1 B1 C1 A2 B2 C2 (3 x 2)] [D1]
//   row 1: [D2]
//   row 2: [A3] [B3] [C3] [D3]
type Position = [row: number, child: number];
interface Case {
  name: string;
  command: (cellAt: (position: Position) => ReturnType<typeof $cellAt>) => void;
  expected: string[];
}

const cases: Case[] = [
  {
    command: cellAt => {
      const cell = cellAt([0, 1]);
      $insertTableRowAtNode(cell, true);
      $insertTableRowAtNode(cell, true);
    },
    expected: [
      'A1 B1 C1 A2 B2 C2 rs4 cs3 | D1',
      '',
      '',
      'D2',
      'A3 | B3 | C3 | D3',
    ],
    name: 'inserting two rows after the first row of a merged cell',
  },
  {
    command: cellAt => {
      $insertTableRowAtNode(cellAt([1, 0]), false);
    },
    expected: ['A1 B1 C1 A2 B2 C2 rs3 cs3 | D1', '', 'D2', 'A3 | B3 | C3 | D3'],
    name: 'inserting a row before the second row of a merged cell',
  },
  {
    command: cellAt => {
      const cell = cellAt([2, 0]);
      $insertTableColumnAtNode(cell, true, false);
      $insertTableColumnAtNode(cell, true, false);
    },
    expected: [
      'A1 B1 C1 A2 B2 C2 rs2 cs5 | D1',
      'D2',
      'A3 |  |  | B3 | C3 | D3',
    ],
    name: 'inserting two columns after the first column of a merged cell',
  },
];

const selectionCases: {
  name: string;
  anchor: Position;
  focus: Position;
  expected: string[];
}[] = [
  {
    anchor: [2, 1],
    expected: ['A1 B1 C1 A2 B2 C2 rs2 cs2 | D1', 'D2', 'A3 | C3 | D3'],
    focus: [2, 1],
    name: 'deleting a middle column of a merged cell',
  },
  {
    anchor: [2, 0],
    expected: ['A1 B1 C1 A2 B2 C2 rs2 | D1', 'D2', 'C3 | D3'],
    focus: [2, 1],
    name: 'deleting the first two columns of a merged cell',
  },
];

function $cellAt(table: TableNode, [row, child]: Position) {
  const rowNode = table.getChildAtIndex(row);
  assert($isTableRowNode(rowNode), 'expected a TableRowNode');
  const cell = rowNode.getChildAtIndex(child);
  assert($isTableCellNode(cell), 'expected a TableCellNode');
  return cell;
}

function $table(): TableNode {
  const table = $getRoot().getFirstChild();
  assert($isTableNode(table), 'expected a TableNode');
  return table;
}

function run(
  $command: (table: TableNode) => void,
  sameUpdate: boolean,
): string[] {
  using editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [TableExtension],
      name: 'table-span-commands-host',
      theme: {tableScrollableWrapper: ''},
    }),
  );
  editor.update(
    () => {
      const table = $createTableNodeWithDimensions(3, 4, false);
      $getRoot().clear().append(table);
      for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 4; column++) {
          const paragraph = $cellAt(table, [row, column]).getFirstChild();
          assert($isElementNode(paragraph), 'expected a paragraph');
          paragraph.append(
            $createTextNode(String.fromCharCode(65 + column) + (row + 1)),
          );
        }
      }
    },
    {discrete: true},
  );
  const $merge = () => {
    const table = $table();
    $mergeCells(
      [
        [0, 0],
        [0, 1],
        [0, 2],
        [1, 0],
        [1, 1],
        [1, 2],
      ].map(([row, column]) => $cellAt(table, [row, column])),
    );
  };
  const $run = () => $command($table());
  if (sameUpdate) {
    editor.update(
      () => {
        $merge();
        $run();
      },
      {discrete: true},
    );
  } else {
    editor.update($merge, {discrete: true});
    editor.update($run, {discrete: true});
  }
  return editor.read(() =>
    $table()
      .getChildren()
      .map(row => {
        assert($isTableRowNode(row), 'expected a TableRowNode');
        return row
          .getChildren()
          .map(cell => {
            assert($isTableCellNode(cell), 'expected a TableCellNode');
            const text = cell.getTextContent().split(/\n+/).join(' ');
            const rowSpan = cell.getRowSpan();
            const colSpan = cell.getColSpan();
            return (
              text +
              (rowSpan > 1 ? ` rs${rowSpan}` : '') +
              (colSpan > 1 ? ` cs${colSpan}` : '')
            );
          })
          .join(' | ');
      }),
  );
}

describe('table commands with a merged cell', () => {
  for (const {name, command, expected} of cases) {
    const $command = (table: TableNode) =>
      command(position => $cellAt(table, position));
    test(`${name}, with the merge in its own update`, () => {
      expect(run($command, false)).toEqual(expected);
    });
    test(`${name}, in the same update as the merge`, () => {
      expect(run($command, true)).toEqual(expected);
    });
  }
  for (const {name, anchor, focus, expected} of selectionCases) {
    const $command = (table: TableNode) => {
      $setSelection(
        $createTableSelectionFrom(
          table,
          $cellAt(table, anchor),
          $cellAt(table, focus),
        ),
      );
      $deleteTableColumnAtSelection();
    };
    test(`${name}, with the merge in its own update`, () => {
      expect(run($command, false)).toEqual(expected);
    });
    test(`${name}, in the same update as the merge`, () => {
      expect(run($command, true)).toEqual(expected);
    });
  }
});
