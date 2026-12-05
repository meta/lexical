/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $createTableSelectionFrom,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  type TableCellNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  configExtension,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

function createEditor() {
  return buildEditorFromExtensions(
    defineExtension({
      afterRegistration(editor) {
        // The table handlers for the delete commands need the editor to
        // have a root element.
        const root = document.createElement('div');
        document.body.append(root);
        editor.setRootElement(root);
        return () => root.remove();
      },
      dependencies: [
        RichTextExtension,
        configExtension(TableExtension, {hasNestedTables: true}),
      ],
      name: '[delete-range-into-table]',
    }),
  );
}

const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

// Each row is a list of cells, and each cell is its text or a cell node.
function $table(rows: (string | TableCellNode)[][]) {
  return $createTableNode().append(
    ...rows.map(cells =>
      $createTableRowNode().append(
        ...cells.map(cell =>
          typeof cell === 'string'
            ? $createTableCellNode().append($p(cell))
            : cell,
        ),
      ),
    ),
  );
}

function $describe(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return node.getTextContent();
  }
  assert($isElementNode(node), 'expected an element');
  const children = node.getChildren().map($describe).join(' ');
  if ($isParagraphNode(node)) {
    return `p(${children})`;
  }
  if ($isTableNode(node)) {
    return `table(${children})`;
  }
  if ($isTableRowNode(node)) {
    return `tr(${children})`;
  }
  if ($isTableCellNode(node)) {
    const rowSpan = node.getRowSpan();
    return `td${rowSpan > 1 ? `{rowSpan ${rowSpan}}` : ''}(${children})`;
  }
  return children;
}

function $text(text: string) {
  const node = $getRoot()
    .getAllTextNodes()
    .find(textNode => textNode.getTextContent() === text);
  assert(node !== undefined, `expected a text node ${text}`);
  return node;
}

// Selects from the anchor text and offset to the focus text and offset.
function $select(
  anchor: string,
  anchorOffset: number,
  focus: string,
  focusOffset: number,
) {
  const anchorNode = $text(anchor);
  anchorNode
    .select()
    .setTextNodeRange(anchorNode, anchorOffset, $text(focus), focusOffset);
}

const BACKWARD = {
  Backspace: (editor: LexicalEditor) =>
    editor.dispatchCommand(KEY_BACKSPACE_COMMAND, new KeyboardEvent('keydown')),
  DELETE_CHARACTER_COMMAND: (editor: LexicalEditor) =>
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true),
  DELETE_WORD_COMMAND: (editor: LexicalEditor) =>
    editor.dispatchCommand(DELETE_WORD_COMMAND, true),
};
const FORWARD = {
  DELETE_CHARACTER_COMMAND: (editor: LexicalEditor) =>
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false),
  DELETE_WORD_COMMAND: (editor: LexicalEditor) =>
    editor.dispatchCommand(DELETE_WORD_COMMAND, false),
  Delete: (editor: LexicalEditor) =>
    editor.dispatchCommand(KEY_DELETE_COMMAND, new KeyboardEvent('keydown')),
};

type Case = {
  name: string;
  $build: () => LexicalNode[];
  select: [string, number, string, number];
  backward: boolean;
  expected: string;
};

const CASES: Case[] = [
  {
    $build: () => [$p('p'), $table([['c'], ['d']]), $p('ab')],
    backward: true,
    expected: 'p(pb)',
    name: 'from below into the first cell',
    select: ['ab', 1, 'c', 0],
  },
  {
    $build: () => [$p('p'), $table([['c'], ['d']]), $p('ab')],
    backward: false,
    expected: 'p(ab)',
    name: 'from above into the first cell',
    select: ['p', 0, 'c', 0],
  },
  {
    $build: () => [
      $p('p'),
      $table([[$createTableCellNode().setRowSpan(2).append($p('c'))], []]),
      $p('ab'),
    ],
    backward: true,
    expected: 'p(pb)',
    name: 'into a cell spanning two rows',
    select: ['ab', 1, 'c', 0],
  },
  {
    $build: () => [
      $p('p'),
      $table([['a'], ['b']]),
      $table([['c'], ['d']]),
      $p('q'),
    ],
    backward: true,
    expected: 'p(p) table(tr(td(p(a))) tr(td(p(b)))) p(q)',
    name: 'into the later of two tables',
    select: ['q', 0, 'c', 0],
  },
  {
    $build: () => [
      $p('p'),
      $table([['a'], ['b']]),
      $table([['c'], ['d']]),
      $p('q'),
    ],
    backward: false,
    expected: 'p(p) table(tr(td(p(c))) tr(td(p(d)))) p(q)',
    name: 'into the earlier of two tables',
    select: ['p', 1, 'a', 0],
  },
  {
    $build: () => [
      $p('x'),
      $table([
        [$createTableCellNode().append($p('A'), $table([['N', 'N2']])), 'A2'],
      ]),
      $p('y'),
    ],
    backward: false,
    expected: 'p(x) table(tr(td(p(A)) td(p(A2)))) p(y)',
    name: 'into a table ending a cell',
    select: ['A', 1, 'N', 0],
  },
  {
    $build: () => [
      $p('x'),
      $table([
        [$createTableCellNode().append($table([['N', 'N2']]), $p('A')), 'A2'],
      ]),
      $p('y'),
    ],
    backward: true,
    expected: 'p(x) table(tr(td(p(A)) td(p(A2)))) p(y)',
    name: 'into a table starting a cell',
    select: ['A', 0, 'N', 1],
  },
];

describe('deleting a range from outside a table into it', () => {
  test.for(
    CASES.flatMap(c => {
      const [anchor, anchorOffset, focus, focusOffset] = c.select;
      const reversed: Case = {
        ...c,
        name: `${c.name}, reversed`,
        select: [focus, focusOffset, anchor, anchorOffset],
      };
      return [c, reversed].flatMap(d =>
        Object.entries(d.backward ? BACKWARD : FORWARD).map(
          ([command, dispatch]) => ({...d, command, dispatch}),
        ),
      );
    }),
  )('$command $name removes only the table it reaches into', c => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(...c.$build());
        $select(...c.select);
      },
      {discrete: true},
    );
    c.dispatch(editor);
    expect(
      editor.read(() => $getRoot().getChildren().map($describe).join(' ')),
    ).toBe(c.expected);
  });

  test('line deletion keeps the table and the caret', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($p('abc'), $table([['A', 'A2']]), $p('xyz'));
        $select('A', 0, 'xyz', 1);
      },
      {discrete: true},
    );
    editor.dispatchCommand(DELETE_LINE_COMMAND, true);
    editor.read(() => {
      expect($getRoot().getChildren().map($describe).join(' ')).toBe(
        'p(abc) table(tr(td(p(A)) td(p(A2)))) p(xyz)',
      );
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.isCollapsed()).toBe(true);
      expect(selection.anchor.getNode().is($text('A'))).toBe(true);
      expect(selection.anchor.offset).toBe(0);
    });
  });

  test('the caret is left beside the remaining adjacent table', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $p('p'),
            $table([['a'], ['b']]),
            $table([['c'], ['d']]),
            $p('q'),
          );
        $select('q', 0, 'c', 0);
      },
      {discrete: true},
    );
    BACKWARD.Backspace(editor);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.isCollapsed()).toBe(true);
      expect(selection.anchor.getNode().is($getRoot())).toBe(true);
      expect(selection.anchor.offset).toBe(2);
    });
  });
});

describe('deleting a table selection', () => {
  test.for([
    ['DELETE_CHARACTER_COMMAND', DELETE_CHARACTER_COMMAND],
    ['DELETE_WORD_COMMAND', DELETE_WORD_COMMAND],
    ['DELETE_LINE_COMMAND', DELETE_LINE_COMMAND],
  ] as const)('%s clears the selected cells', ([, command]) => {
    using editor = createEditor();
    editor.update(
      () => {
        const table = $table([['a', 'b', 'c']]);
        $getRoot().clear().append($p('p'), table, $p('q'));
        const row = table.getFirstChildOrThrow();
        assert($isTableRowNode(row), 'expected a row');
        const [a, b] = row.getChildren();
        assert($isTableCellNode(a) && $isTableCellNode(b), 'expected cells');
        $setSelection($createTableSelectionFrom(table, a, b));
      },
      {discrete: true},
    );
    editor.dispatchCommand(command, true);
    expect(
      editor.read(() => $getRoot().getChildren().map($describe).join(' ')),
    ).toBe('p(p) table(tr(td(p()) td(p()) td(p(c)))) p(q)');
  });
});
