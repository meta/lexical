/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import invariant from '@lexical/internal/invariant';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $selectAll,
  defineExtension,
  type LexicalEditorWithDispose,
} from 'lexical';
import {test} from 'vitest';

import {$createTableNodeWithDimensions, TableExtension} from '../..';

/* A long document with a table every PARAGRAPHS_PER_TABLE paragraphs, all of
   it selected: formatting the selection dirties every table, and the table
   plugin then syncs each table's selected state. */
const PARAGRAPHS_PER_TABLE = 20;
const TABLE_COUNTS = [10, 50] as const;

let attachedRoot: HTMLElement | null = null;

function buildSelectedDocWithTables(tables: number): LexicalEditorWithDispose {
  if (attachedRoot !== null) {
    attachedRoot.remove();
  }
  const editor = buildEditorFromExtensions(
    defineExtension({dependencies: [TableExtension], name: 'bench-tables'}),
  );
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  editor.setRootElement(root);
  attachedRoot = root;
  editor.update(
    () => {
      const rootNode = $getRoot();
      for (let t = 0; t < tables; t++) {
        for (let p = 0; p < PARAGRAPHS_PER_TABLE; p++) {
          rootNode.append(
            $createParagraphNode().append(
              $createTextNode(`paragraph ${t}.${p} with some text content`),
            ),
          );
        }
        rootNode.append($createTableNodeWithDimensions(3, 3, false));
      }
      $selectAll();
    },
    {discrete: true},
  );
  return editor;
}

for (const tables of TABLE_COUNTS) {
  test(`tables=${tables} :: toggle bold across a selection over every table`, async ({
    bench,
  }) => {
    let editor: LexicalEditorWithDispose;
    await bench(
      'formatText bold, all selected',
      {
        afterAll: () => {
          editor.setRootElement(null);
          editor.dispose();
        },
        beforeAll: () => {
          editor = buildSelectedDocWithTables(tables);
        },
      },
      () => {
        editor.update(
          () => {
            const selection = $getSelection();
            invariant($isRangeSelection(selection), 'Expected RangeSelection');
            selection.formatText('bold');
          },
          {discrete: true},
        );
      },
    ).run();
  });
}
