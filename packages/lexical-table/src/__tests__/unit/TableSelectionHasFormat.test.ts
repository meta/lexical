/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, DecoratorTextNode} from '@lexical/extension';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $createTableSelectionFrom,
  $isTableSelection,
  type TableCellNode,
  TableExtension,
  type TableNode,
} from '@lexical/table';
import {
  $create,
  $createParagraphNode,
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
        dependencies: [TableExtension],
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
