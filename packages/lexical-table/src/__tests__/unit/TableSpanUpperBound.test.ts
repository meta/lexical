/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A serialized table cell's colSpan/rowSpan had a lower bound but no upper
// one. The table map has one entry per grid column a cell spans, so one cell
// with colSpan 1e9 in stored JSON (or an application/x-lexical-editor paste)
// made every reader of the table fill a 1e9-wide map: the table transform
// then padded the other rows to that width with real cells, and the HTML
// export built the same map with no transform involved. Browsers clamp
// colspan to 1000 and rowspan to 65534; the JSON import now does too.

import {buildEditorFromExtensions} from '@lexical/extension';
import {$generateHtmlFromNodes} from '@lexical/html';
import {
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableCellNode,
  TableExtension,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import {$getRoot, defineExtension} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

const cell = (colSpan: number, rowSpan = 1) => ({
  children: [
    {
      children: [],
      direction: null,
      format: '',
      indent: 0,
      textFormat: 0,
      textStyle: '',
      type: 'paragraph',
      version: 1,
    },
  ],
  colSpan,
  direction: null,
  format: '',
  headerState: 0,
  indent: 0,
  rowSpan,
  type: 'tablecell',
  version: 1,
});

const row = (cells: object[]) => ({
  children: cells,
  direction: null,
  format: '',
  indent: 0,
  type: 'tablerow',
  version: 1,
});

const doc = (rows: object[]) =>
  JSON.stringify({
    root: {
      children: [
        {
          children: rows,
          direction: null,
          format: '',
          indent: 0,
          type: 'table',
          version: 1,
        },
      ],
      direction: null,
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  });

describe('a serialized span past the HTML limits', () => {
  test('is clamped before the table transform pads the other rows', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        dependencies: [TableExtension],
        name: 'table-span-upper-bound-transform',
        onError: e => {
          throw e;
        },
      }),
    );
    // 5000 is past the cap but small enough to finish without the cap. At
    // 1e9 the transform instead throws `RangeError: Invalid array length`
    // from $computeTableMapSkipCellCheck after seconds of filling the map,
    // and at 1e6 it takes seconds to build a million padding cells.
    editor.setEditorState(
      editor.parseEditorState(doc([row([cell(5000)]), row([cell(1, 100000)])])),
    );
    editor.read(() => {
      const table = $getRoot().getFirstChild();
      assert($isTableNode(table), 'expected a TableNode at the root');
      const [first, second] = table.getChildren();
      assert(
        $isTableRowNode(first) && $isTableRowNode(second),
        'expected two TableRowNodes',
      );
      const wide = first.getFirstChild();
      const tall = second.getFirstChild();
      assert(
        $isTableCellNode(wide) && $isTableCellNode(tall),
        'expected TableCellNodes',
      );
      expect(wide.getColSpan()).toBe(1000);
      expect(tall.getRowSpan()).toBe(65534);
      // The table transform pads the second row to the first row's width.
      expect(second.getChildrenSize()).toBe(1000);
    });
  });

  test('is clamped before the HTML export builds the table map', () => {
    // The table nodes alone, without TableExtension: no transform runs, as on
    // a server that renders stored JSON to HTML.
    using editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        name: 'table-span-upper-bound-export',
        nodes: [TableNode, TableRowNode, TableCellNode],
        onError: e => {
          throw e;
        },
      }),
    );
    editor.setEditorState(
      editor.parseEditorState(doc([row([cell(1e9)]), row([cell(1)])])),
    );
    const html = editor.read(() => $generateHtmlFromNodes(editor, null));
    expect(html).toContain('colspan="1000"');
  });
});
