/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, DecoratorTextNode} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
} from '@lexical/list';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $createTableSelectionFrom,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $isTableSelection,
  type TableCellNode,
  TableExtension,
  type TableNode,
} from '@lexical/table';
import {
  $create,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $setSelection,
  defineExtension,
  FORMAT_TEXT_COMMAND,
  type LexicalNode,
  TEXT_TYPE_TO_FORMAT,
  type TextFormatType,
} from 'lexical';
import {initializeUnitTest} from 'lexical/src/__tests__/utils';
import {assert, describe, expect, test} from 'vitest';

/**
 * A toolbar reads `TableSelection.hasFormat` to decide whether Bold shows as
 * pressed while table cells are selected, and the table's own formatting path
 * (`TableObserver.$formatCells`, driven by FORMAT_TEXT_COMMAND) relies on the
 * same notion of "what format is in these cells" to decide which way to toggle.
 * So `hasFormat` has to report the formats present in the selected cells.
 */
describe('TableSelection.hasFormat', () => {
  initializeUnitTest(testEnv => {
    /** A one-row table whose cells are built by `cells`, all of them selected. */
    function buildAndSelect(...cells: (() => LexicalNode[])[]): void {
      testEnv.editor.update(
        () => {
          const rowNode = $createTableRowNode();
          const tableNode: TableNode = $createTableNode().append(rowNode);
          $getRoot().clear().append(tableNode);
          const cellNodes = cells.map(build => {
            const cellNode = $createTableCellNode();
            cellNode.append(...build());
            rowNode.append(cellNode);
            return cellNode;
          });
          $setSelection(
            $createTableSelectionFrom(
              tableNode,
              cellNodes[0],
              cellNodes[cellNodes.length - 1],
            ),
          );
        },
        {discrete: true},
      );
    }

    function hasFormat(type: TextFormatType): boolean {
      return testEnv.editor.read(() => {
        const selection = $getSelection();
        assert($isTableSelection(selection), 'Expected a table selection');
        return selection.hasFormat(type);
      });
    }

    function $boldParagraph(text: string): LexicalNode[] {
      return [
        $createParagraphNode().append(
          $createTextNode(text).setFormat('bold'),
          $createTextNode(' done'),
        ),
      ];
    }

    function $plainParagraph(text: string): LexicalNode[] {
      return [$createParagraphNode().append($createTextNode(text))];
    }

    /** A paragraph whose caret format is bold, while its text is plain. */
    function $boldTypingParagraph(text: string): LexicalNode[] {
      const paragraph = $createParagraphNode().append($createTextNode(text));
      paragraph.setTextFormat(TEXT_TYPE_TO_FORMAT.bold);
      return [paragraph];
    }

    test('reports bold on text in a selected cell', () => {
      buildAndSelect(() => $boldParagraph('Hello'));

      expect(hasFormat('bold')).toBe(true);
    });

    test('reports bold in any paragraph of a selected cell', () => {
      buildAndSelect(() => [
        ...$plainParagraph('plain first'),
        ...$boldParagraph('Bold second'),
      ]);

      expect(hasFormat('bold')).toBe(true);
    });

    test('reports bold from any cell of a multi-cell selection', () => {
      buildAndSelect(
        () => $plainParagraph('plain'),
        () => $boldParagraph('World'),
      );

      expect(hasFormat('bold')).toBe(true);
    });

    test('keeps reporting the format a selected block would type in', () => {
      // The behavior this method already had, which the wider walk preserves:
      // a paragraph's own text format counts even when its text is plain.
      buildAndSelect(() => $boldTypingParagraph('typed'));

      expect(hasFormat('bold')).toBe(true);
      expect(hasFormat('italic')).toBe(false);
    });

    test('reports false for a format no selected cell has', () => {
      buildAndSelect(
        () => $plainParagraph('one'),
        () => $boldParagraph('Two'),
      );

      expect(hasFormat('bold')).toBe(true);
      expect(hasFormat('italic')).toBe(false);
    });
  });
});

describe('FORMAT_TEXT_COMMAND over selected table cells', () => {
  function buildTableEditor() {
    return buildEditorFromExtensions(
      defineExtension({
        afterRegistration(editor) {
          // The table selection observer needs the editor to have a root element.
          const container = document.createElement('div');
          document.body.appendChild(container);
          editor.setRootElement(container);
          return () => document.body.removeChild(container);
        },
        dependencies: [RichTextExtension, TableExtension, ListExtension],
        name: 'table-selection-has-format-host',
      }),
    );
  }

  test('toggles bold off and back on for a cell selection', () => {
    using editor = buildTableEditor();

    editor.update(
      () => {
        const rowNode = $createTableRowNode();
        const tableNode = $createTableNode().append(rowNode);
        $getRoot().clear().append(tableNode);
        const cells = ['one', 'two'].map(text => {
          const cellNode = $createTableCellNode().append(
            $createParagraphNode().append(
              $createTextNode(text).setFormat('bold'),
            ),
          );
          rowNode.append(cellNode);
          return cellNode;
        });
        $setSelection($createTableSelectionFrom(tableNode, cells[0], cells[1]));
      },
      {discrete: true},
    );

    const readBold = () =>
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(node => node.hasFormat('bold')),
      );

    expect(readBold()).toEqual([true, true]);

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readBold()).toEqual([false, false]);

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readBold()).toEqual([true, true]);
  });

  function expectBoldToggle(
    firstChild: (textNode: LexicalNode) => LexicalNode,
  ) {
    using editor = buildTableEditor();

    editor.update(
      () => {
        const rowNode = $createTableRowNode();
        const tableNode = $createTableNode().append(rowNode);
        $getRoot().clear().append(tableNode);
        const cells = ['one', 'two'].map((text, index) => {
          const textNode =
            index === 0
              ? $createTextNode(text).setFormat('bold')
              : $createTextNode(text);
          const cellNode = $createTableCellNode().append(firstChild(textNode));
          rowNode.append(cellNode);
          return cellNode;
        });
        $setSelection($createTableSelectionFrom(tableNode, cells[0], cells[1]));
      },
      {discrete: true},
    );

    const readBold = () =>
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(node => node.hasFormat('bold')),
      );

    expect(readBold()).toEqual([true, false]);

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readBold()).toEqual([false, false]);

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readBold()).toEqual([true, true]);
  }

  test('toggles bold off and back on for cells that start with a heading', () => {
    expectBoldToggle(textNode => $createHeadingNode('h1').append(textNode));
  });

  test('toggles bold off and back on for cells that start with a list', () => {
    expectBoldToggle(textNode =>
      $createListNode('bullet').append($createListItemNode().append(textNode)),
    );
  });

  test('toggles bold off and on for a cell selection after a range formats across the table', () => {
    using editor = buildTableEditor();

    editor.update(
      () => {
        const root = $getRoot();
        const beforeText = $createTextNode('before');
        const before = $createParagraphNode().append(beforeText);
        const rowNode = $createTableRowNode();
        const tableNode = $createTableNode().append(rowNode);
        const afterText = $createTextNode('after');
        const after = $createParagraphNode().append(afterText);
        root.clear().append(before, tableNode, after);
        for (const text of ['one', 'two']) {
          rowNode.append(
            $createTableCellNode().append(
              $createParagraphNode().append($createTextNode(text)),
            ),
          );
        }
        const range = $createRangeSelection();
        range.anchor.set(beforeText.getKey(), 0, 'text');
        range.focus.set(
          afterText.getKey(),
          afterText.getTextContentSize(),
          'text',
        );
        $setSelection(range);
      },
      {discrete: true},
    );

    // Formatting a range that crosses the table sets the cells' own text
    // format as well as the text's.
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    editor.update(
      () => {
        const tableNode = $getRoot().getChildAtIndex(1);
        assert($isTableNode(tableNode), 'Expected a table');
        const row = tableNode.getFirstChildOrThrow();
        assert($isTableRowNode(row), 'Expected a table row');
        const cells = row.getChildren();
        assert(
          $isTableCellNode(cells[0]) && $isTableCellNode(cells[1]),
          'Expected two cells',
        );
        $setSelection($createTableSelectionFrom(tableNode, cells[0], cells[1]));
      },
      {discrete: true},
    );

    const readCells = () =>
      editor.read(() => {
        const selection = $getSelection();
        assert($isTableSelection(selection), 'Expected a table selection');
        const cells = selection.getNodes().filter($isTableCellNode);
        return {
          bold: cells
            .flatMap(cell => cell.getAllTextNodes())
            .map(node => node.hasFormat('bold')),
          hasFormat: selection.hasFormat('bold'),
        };
      });

    expect(readCells()).toEqual({bold: [true, true], hasFormat: true});

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readCells()).toEqual({bold: [false, false], hasFormat: false});

    editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    expect(readCells()).toEqual({bold: [true, true], hasFormat: true});
  });
});

describe('TableSelection.hasFormat with inline formattable nodes', () => {
  test('reports bold on a bold decorator in a selected cell', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        afterRegistration(innerEditor) {
          const container = document.createElement('div');
          document.body.appendChild(container);
          innerEditor.setRootElement(container);
          return () => document.body.removeChild(container);
        },
        dependencies: [TableExtension],
        name: 'table-selection-has-format-decorator-host',
        nodes: [DecoratorTextNode],
      }),
    );
    let cellNode: TableCellNode;
    editor.update(
      () => {
        const rowNode = $createTableRowNode();
        const tableNode = $createTableNode().append(rowNode);
        cellNode = $createTableCellNode().append(
          $createParagraphNode().append(
            $create(DecoratorTextNode).setFormat(TEXT_TYPE_TO_FORMAT.bold),
          ),
        );
        rowNode.append(cellNode);
        $getRoot().clear().append(tableNode);
        $setSelection($createTableSelectionFrom(tableNode, cellNode, cellNode));
      },
      {discrete: true},
    );
    editor.read(() => {
      const selection = $getSelection();
      assert($isTableSelection(selection), 'Expected a table selection');
      expect(selection.hasFormat('bold')).toBe(true);
      expect(selection.hasFormat('italic')).toBe(false);
    });
  });
});
