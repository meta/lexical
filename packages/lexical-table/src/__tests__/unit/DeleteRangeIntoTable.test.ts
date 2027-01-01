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
  $getSlot,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  $setSlot,
  configExtension,
  CUT_COMMAND,
  DecoratorNode,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  ElementNode,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// An element that cannot be empty, so ElementNode.select() puts a point
// inside its last (or first) child, even when that child is a table.
class NonEmptyElementNode extends ElementNode {
  $config() {
    return this.config('non_empty_element', {extends: ElementNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): boolean {
    return false;
  }
  canBeEmpty(): false {
    return false;
  }
}

const $box = (...children: LexicalNode[]) =>
  new NonEmptyElementNode().append(...children);

// The same, but a shadow root, as the playground's page content is.
class NonEmptyShadowRootNode extends NonEmptyElementNode {
  $config() {
    return this.config('non_empty_shadow_root', {
      extends: NonEmptyElementNode,
    });
  }
  isShadowRoot(): boolean {
    return true;
  }
}

const $shadowBox = (...children: LexicalNode[]) =>
  new NonEmptyShadowRootNode().append(...children);

// A block decorator, so a point after it stays on its parent element.
class BlockDecoratorNode extends DecoratorNode<null> {
  $config() {
    return this.config('block_decorator', {extends: DecoratorNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): boolean {
    return false;
  }
  decorate(): null {
    return null;
  }
  isInline(): false {
    return false;
  }
}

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
      nodes: [NonEmptyElementNode, NonEmptyShadowRootNode, BlockDecoratorNode],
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
  if (node instanceof NonEmptyElementNode) {
    return `box(${children})`;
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

const KEYS = {
  Backspace: (editor: LexicalEditor) =>
    editor.dispatchCommand(KEY_BACKSPACE_COMMAND, new KeyboardEvent('keydown')),
  Delete: (editor: LexicalEditor) =>
    editor.dispatchCommand(KEY_DELETE_COMMAND, new KeyboardEvent('keydown')),
};
const BACKWARD = {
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
  {
    $build: () => [
      $p('x'),
      $table([
        [
          $createTableCellNode().append(
            $p('A'),
            $table([['N', 'N2']]),
            $p('B'),
          ),
          'A2',
        ],
      ]),
      $p('y'),
    ],
    backward: true,
    expected: 'p(x) table(tr(td(p(AB)) td(p(A2)))) p(y)',
    name: 'into a table inside a cell',
    select: ['B', 0, 'N', 0],
  },
  {
    $build: () => [
      $p('p'),
      $box($p('k'), $table([['x']])),
      $table([['c'], ['d']]),
      $p('q'),
    ],
    backward: true,
    expected: 'p(p) box(p(k) table(tr(td(p(x))))) p(q)',
    name: 'into a table after a box ending in a table',
    select: ['q', 0, 'c', 0],
  },
  {
    $build: () => [
      $p('p'),
      $table([['a'], ['b']]),
      $box($table([['x']]), $p('k')),
      $p('q'),
    ],
    backward: false,
    expected: 'p(p) box(table(tr(td(p(x)))) p(k)) p(q)',
    name: 'into a table before a box starting with a table',
    select: ['p', 1, 'a', 0],
  },
  {
    $build: () => [$p('p'), $box($p('k'), $table([['x'], ['y']])), $p('q')],
    backward: false,
    expected: 'p(p) p(q)',
    name: 'into a table ending a box the range covers',
    select: ['p', 1, 'x', 0],
  },
  {
    $build: () => [$p('p'), $box($table([['x'], ['y']]), $p('k')), $p('q')],
    backward: true,
    expected: 'p(p) p(q)',
    name: 'into a table starting a box the range covers',
    select: ['q', 0, 'y', 1],
  },
  {
    $build: () => [$p('p'), $box($table([['x']]), $p('k')), $p('q')],
    backward: true,
    expected: 'p(p) box(p(k)) p(q)',
    name: 'into a table starting a box from inside it',
    select: ['k', 0, 'x', 0],
  },
  {
    $build: () => [$p('p'), $box($p('k'), $table([['x']]))],
    backward: false,
    expected: 'p(p)',
    name: 'into a table ending a box at the end',
    select: ['p', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('p'),
      $box($box($p('k'), $table([['x']])), $p('s')),
      $p('q'),
    ],
    backward: false,
    expected: 'p(p) box(p(s)) p(q)',
    name: 'into a table ending a box inside a box',
    select: ['p', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('p'),
      $table([[$createTableCellNode().append($p('A'), $table([['N']])), 'B']]),
      $p('q'),
    ],
    backward: false,
    expected: 'p(pq)',
    name: 'into a table ending a cell, from above',
    select: ['p', 1, 'N', 0],
  },
  {
    $build: () => [$p('p'), $box($table([['x']]), $p('k')), $p('q')],
    backward: true,
    expected: 'p(p) p(q)',
    name: 'into a table starting a box from its end',
    select: ['k', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('p'),
      $box($p('s'), $box($table([['x']]), $p('k'))),
      $p('q'),
    ],
    backward: true,
    expected: 'p(p) box(p(s)) p(q)',
    name: 'into a table starting a box after a sibling',
    select: ['q', 0, 'x', 0],
  },
  {
    $build: () => [$p('p'), $box($box($p('k'), $table([['x']]))), $p('q')],
    backward: false,
    expected: 'p(p) p(q)',
    name: 'into a table ending a box ending a box',
    select: ['p', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('p'),
      $box(
        $p('k'),
        $table([[$createTableCellNode().append($p('c'), $table([['n']]))]]),
      ),
      $p('q'),
    ],
    backward: false,
    expected: 'p(p) p(q)',
    name: 'into a table ending a box and a table',
    select: ['p', 1, 'c', 0],
  },
  {
    $build: () => [
      $p('p'),
      $shadowBox($table([['x'], ['y']]), $p('k')),
      $p('q'),
    ],
    backward: true,
    expected: 'p(p) p(q)',
    name: 'into a table starting a shadow root the range covers',
    select: ['q', 0, 'y', 1],
  },
  {
    $build: () => [$p('p'), $shadowBox($table([['x']]), $p('k')), $p('q')],
    backward: true,
    expected: 'p(p) box(p(k)) p(q)',
    name: 'into a table starting a shadow root from inside it',
    select: ['k', 0, 'x', 0],
  },
  {
    $build: () => [$p('p'), $shadowBox($p('k'), $table([['x']])), $p('q')],
    backward: false,
    expected: 'p(p) box(p(k)) p(q)',
    name: 'into a table ending a shadow root from inside it',
    select: ['k', 1, 'x', 0],
  },
  {
    $build: () => [$p('p'), $shadowBox($table([['x']]), $p('k')), $p('q')],
    backward: true,
    expected: 'p(p) box(p()) p(q)',
    name: 'into a table starting a shadow root from its end',
    select: ['k', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('p'),
      $box($shadowBox($table([['x']]), $p('k'))),
      $p('q'),
    ],
    backward: true,
    expected: 'p(p) box(box(p())) p(q)',
    name: 'into a table starting a shadow root in a box from its end',
    select: ['k', 1, 'x', 0],
  },
  {
    $build: () => [
      $p('x'),
      $table([
        [
          $createTableCellNode().append(
            $p('A'),
            $table([['a']]),
            $table([['c']]),
          ),
          'A2',
        ],
      ]),
      $p('y'),
    ],
    backward: false,
    expected: 'p(x) table(tr(td(p(A) table(tr(td(p(c))))) td(p(A2)))) p(y)',
    name: 'into the first of two tables in a cell',
    select: ['A', 1, 'a', 0],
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
        Object.entries({...KEYS, ...(d.backward ? BACKWARD : FORWARD)}).map(
          ([command, dispatch]) => ({...d, command, dispatch}),
        ),
      );
    }),
  )('$command $name', c => {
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

  test('a range from the end of a box into a table starting it removes the box', () => {
    using editor = createEditor();
    editor.update(
      () => {
        const box = $box($table([['x']]), $p('k'));
        $getRoot().clear().append($p('p'), box, $p('q'));
        $text('x').select(0, 0).anchor.set(box.getKey(), 2, 'element');
      },
      {discrete: true},
    );
    KEYS.Backspace(editor);
    expect(
      editor.read(() => $getRoot().getChildren().map($describe).join(' ')),
    ).toBe('p(p) p(q)');
  });

  test.for(Object.entries({Backspace: KEYS.Backspace, ...BACKWARD}))(
    '%s from the end of a box ending with a decorator into a table starting it removes the box',
    ([, dispatch]) => {
      using editor = createEditor();
      editor.update(
        () => {
          const box = $box($table([['x']]), new BlockDecoratorNode());
          $getRoot().clear().append($p('p'), box, $p('q'));
          $text('x').select(0, 0).anchor.set(box.getKey(), 2, 'element');
        },
        {discrete: true},
      );
      dispatch(editor);
      expect(
        editor.read(() => $getRoot().getChildren().map($describe).join(' ')),
      ).toBe('p(p) p(q)');
    },
  );

  test('a range into a table in a slot value removes only that table', () => {
    using editor = createEditor();
    editor.update(
      () => {
        const host = $p('host');
        const box = $box($table([['x'], ['y']]), $p('k'));
        $setSlot(host, 'title', box);
        $getRoot().clear().append($p('p'), host, $p('q'));
        const [, y, k] = box.getAllTextNodes();
        assert(y !== undefined && k !== undefined, 'expected y and k');
        k.select(0, 0).setTextNodeRange(k, 0, y, 1);
      },
      {discrete: true},
    );
    KEYS.Backspace(editor);
    expect(
      editor.read(() => {
        const value = $getSlot($getRoot().getChildAtIndex(1)!, 'title');
        assert(value !== null, 'expected the slot value');
        return $describe(value);
      }),
    ).toBe('box(p(k))');
  });

  test('cutting a range into a table whose last cell ends with a table removes the whole table', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $p('p'),
            $table([
              ['x'],
              [$createTableCellNode().append($p('a'), $table([['n']]))],
            ]),
            $p('q'),
          );
        // Selection normalization moves this end to the end of the nested
        // table in the last cell, whose handler is the one a cut runs.
        $select('p', 1, 'x', 0);
      },
      {discrete: true},
    );
    editor.dispatchCommand(
      CUT_COMMAND,
      new ClipboardEvent('cut', {clipboardData: new DataTransfer()}),
    );
    expect(
      editor.read(() => $getRoot().getChildren().map($describe).join(' ')),
    ).toBe('p(p) p(q)');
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
    KEYS.Backspace(editor);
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
