/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createTableNodeWithDimensions,
  getTableObserverFromTableElement,
  type HTMLTableElementWithWithTableSelectionState,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $selectAll,
  defineExtension,
  isCurrentlyReadOnlyMode,
  type LexicalEditorWithDispose,
  type RangeSelection,
} from 'lexical';
import {afterEach, assert, describe, expect, test, vi} from 'vitest';

const TABLES = 30;

/**
 * How many times a read walks a range selection to list its nodes: each
 * `getNodes()` in a read that finds no cached list.
 */
function countSelectionWalksInReads(selection: RangeSelection): {
  walks: () => number;
} {
  let walks = 0;
  const prototype: RangeSelection = Object.getPrototypeOf(selection);
  const getNodes = prototype.getNodes;
  vi.spyOn(prototype, 'getNodes').mockImplementation(function (
    this: RangeSelection,
  ) {
    if (isCurrentlyReadOnlyMode() && this.getCachedNodes() === null) {
      walks++;
    }
    return getNodes.call(this);
  });
  return {walks: () => walks};
}

describe('table selection sync under a selection across many tables', () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0).reverse()) {
      cleanup();
    }
  });

  function buildDocWithTables(): {
    editor: LexicalEditorWithDispose;
    tables: HTMLTableElementWithWithTableSelectionState[];
  } {
    const editor = buildEditorFromExtensions(
      defineExtension({dependencies: [TableExtension], name: 'many-tables'}),
    );
    cleanups.push(() => editor.dispose());
    const rootElement = document.createElement('div');
    rootElement.contentEditable = 'true';
    document.body.appendChild(rootElement);
    cleanups.push(() => rootElement.remove());
    editor.setRootElement(rootElement);
    cleanups.push(() => editor.setRootElement(null));
    editor.update(
      () => {
        const root = $getRoot();
        for (let i = 0; i < TABLES; i++) {
          root.append(
            $createParagraphNode().append($createTextNode(`Before ${i}`)),
            $createTableNodeWithDimensions(2, 2, false),
          );
        }
        root.append($createParagraphNode().append($createTextNode('End')));
      },
      {discrete: true},
    );
    const tables = Array.from(rootElement.querySelectorAll('table'));
    assert(tables.length === TABLES, 'Expected every table to render');
    return {editor, tables};
  }

  function hijacked(tables: HTMLTableElementWithWithTableSelectionState[]) {
    return tables.map(
      table =>
        getTableObserverFromTableElement(table)?.hasHijackedSelectionStyles,
    );
  }

  test('marks every table selected, walking the selection at most twice rather than once per table', () => {
    const {editor, tables} = buildDocWithTables();
    editor.update($selectAll, {discrete: true});
    expect(hijacked(tables)).toEqual(Array(TABLES).fill(true));

    const selected = editor.read($getSelection);
    assert($isRangeSelection(selected), 'Expected a range selection');
    const {walks} = countSelectionWalksInReads(selected);
    /* Bold across the doc dirties every table, which syncs each one. */
    editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'Expected a range selection');
        selection.formatText('bold');
      },
      {discrete: true},
    );
    expect(hijacked(tables)).toEqual(Array(TABLES).fill(true));
    expect(walks()).toBeLessThanOrEqual(2);
  });

  test('clears every table once the selection leaves them', () => {
    const {editor, tables} = buildDocWithTables();
    editor.update($selectAll, {discrete: true});
    editor.update(
      () => {
        $getRoot().getLastDescendant()?.selectEnd();
      },
      {discrete: true},
    );
    expect(hijacked(tables)).toEqual(Array(TABLES).fill(false));
  });
});
