/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {$generateNodesFromDOM, DOMImportExtension} from '@lexical/html';
import {
  $insertTableColumnAtNode,
  $insertTableRowAtNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  type TableCellNode,
  TableExtension,
} from '@lexical/table';
import {$getRoot, defineExtension, type LexicalEditor} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

const IMPORTERS = [
  {
    $import: (editor: LexicalEditor, dom: Document) =>
      getExtensionDependencyFromEditor(
        editor,
        DOMImportExtension,
      ).output.$generateNodesFromDOM(dom),
    name: 'DOMImportExtension',
  },
  {
    $import: (editor: LexicalEditor, dom: Document) =>
      $generateNodesFromDOM(editor, dom),
    name: 'importDOM',
  },
];

function $cellRows(): TableCellNode[][] {
  const table = $getRoot().getFirstChild();
  assert($isTableNode(table), 'expected TableNode at root');
  return table
    .getChildren()
    .filter($isTableRowNode)
    .map(row => row.getChildren().filter($isTableCellNode));
}

describe.each(IMPORTERS)('<th scope> imported with $name', ({$import}) => {
  function tagsAfter(
    html: string,
    $edit: (rows: TableCellNode[][]) => void,
  ): string[][] {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [TableExtension],
        name: 'imported-header-scope-host',
        theme: {tableScrollableWrapper: ''},
      }),
    );
    const dom = new DOMParser().parseFromString(html, 'text/html');
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(...$import(editor, dom));
        $edit($cellRows());
      },
      {discrete: true},
    );
    return editor.read(() =>
      $cellRows().map(row => row.map(cell => cell.getTag())),
    );
  }

  const COLUMN_HEADERS =
    '<table><tr><th scope="col">ID</th><th scope="col">City</th></tr>' +
    '<tr><td>001</td><td>Oslo</td></tr></table>';
  const ROW_HEADERS =
    '<table><tr><th scope="row">ID</th><td>001</td></tr>' +
    '<tr><th scope="row">City</th><td>Oslo</td></tr></table>';

  test('a column inserted between scope="col" headers gets a header cell', () => {
    expect(
      tagsAfter(COLUMN_HEADERS, rows => {
        $insertTableColumnAtNode(rows[0][0], true, false);
      }),
    ).toEqual([
      ['th', 'th', 'th'],
      ['td', 'td', 'td'],
    ]);
  });

  test('a row inserted between scope="row" headers gets a header cell', () => {
    expect(
      tagsAfter(ROW_HEADERS, rows => {
        $insertTableRowAtNode(rows[0][0], true);
      }),
    ).toEqual([
      ['th', 'td'],
      ['th', 'td'],
      ['th', 'td'],
    ]);
  });

  test('a row inserted below scope="col" headers gets data cells', () => {
    expect(
      tagsAfter(COLUMN_HEADERS, rows => {
        $insertTableRowAtNode(rows[0][0], true);
      }),
    ).toEqual([
      ['th', 'th'],
      ['td', 'td'],
      ['td', 'td'],
    ]);
  });

  test('a column inserted beside scope="row" headers gets data cells', () => {
    expect(
      tagsAfter(ROW_HEADERS, rows => {
        $insertTableColumnAtNode(rows[0][0], true, false);
      }),
    ).toEqual([
      ['th', 'td', 'td'],
      ['th', 'td', 'td'],
    ]);
  });
});
