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
  $createTableNodeWithDimensions,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  defineExtension,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

// Regression tests for the arrow key exit detection in cells whose text
// soft-wraps.
//
// $handleArrowKey decides whether a vertical arrow key leaves the cell by
// comparing the caret's rect with the cell's edge child box. At a soft wrap
// the caret sits between two visual lines: "end of line N" and "start of
// line N+1" are the same DOM position, and the only thing that tells them
// apart, the caret's affinity, is not exposed in the DOM. A collapsed range
// there even reports its bounding rect on a different side of the boundary
// per engine (the end of the previous line on Chromium and Firefox, the
// start of the next one on WebKit), so that rect is not a portable signal.
// Trusting it made
//
// - ArrowDown keep the native movement on Chromium when the caret is at the
//   start of the last visual line, landing in the cell to the right
//   (document order) instead of the one below; Gecko happens to move below
//   on its own, masking the bug.
// - ArrowUp hijack the caret out of the table on every engine, instead of
//   moving up one visual line within the cell.
//
// The affinity cannot be guessed, only detected as ambiguous: when the two
// characters on either side of the caret render on different lines, the
// caret sits at a wrap boundary, the native movement runs (the engine knows
// the affinity) and a landing outside the original cell's column is
// corrected to the cell the exit detection would have chosen. A caret
// placed at the end of a wrapped line (End key, or a click past the line's
// last word) sits at a boundary and stays in the cell; away from a boundary
// the caret rect decision is unchanged, so a caret at the very end of the
// cell's text still exits below.
//
// The engine's vertical caret movement is layout-driven, so these tests run
// in a real browser (see the `browser` project in vitest.config.mts) against
// real line boxes — jsdom has neither a caret nor wrapped line boxes.
//
// The theme mirrors the playground's table CSS because a narrow fixed-layout
// cell is what forces the text to wrap.
const PLAYGROUND_CSS = `
.test-scrollWrapper { overflow-x: auto; margin: 0px 0px 5px 0px; scrollbar-width: none; }
.test-scrollWrapper > .test-table { margin-top: 0; margin-bottom: 0; }
.test-table { border-collapse: collapse; border-spacing: 0; table-layout: fixed; width: fit-content; margin-top: 25px; margin-bottom: 30px; }
.test-cell { border: 1px solid #bbb; width: 75px; vertical-align: top; text-align: start; padding: 6px 8px; position: relative; outline: none; overflow: auto; }
.test-cell > * { overflow: inherit; }
.test-cellHeader { background-color: #f2f3f5; text-align: start; }
`;

const THEME = {
  table: 'test-table',
  tableCell: 'test-cell',
  tableCellHeader: 'test-cellHeader',
  tableScrollableWrapper: 'test-scrollWrapper',
};

const C4_TEXT = 'c4 aaabbb cccddd';

/**
 * A 3x3 table with a header row whose cells read "c1".."c9" in document
 * order, except that c4 holds enough text to soft-wrap in the narrow cell.
 * An assertion on the anchor's text content names the cell the caret is in:
 * below c4 is c7, to its right c5, above it the header cell c1.
 */
function $createNumberedTable() {
  const table = $createTableNodeWithDimensions(3, 3, true);
  let n = 0;
  let c4TextKey = '';
  for (const row of table.getChildren()) {
    if (!$isTableRowNode(row)) {
      continue;
    }
    for (const cell of row.getChildren()) {
      if (!$isTableCellNode(cell)) {
        continue;
      }
      const paragraph = $createParagraphNode();
      const text = $createTextNode(++n === 4 ? C4_TEXT : `c${n}`);
      paragraph.append(text);
      cell.clear().append(paragraph);
      if (n === 4) {
        c4TextKey = text.getKey();
      }
    }
  }
  return {c4TextKey, table};
}

function setUpEditor($initialEditorState: () => void): LexicalEditor {
  const style = document.createElement('style');
  style.textContent = PLAYGROUND_CSS;
  document.head.appendChild(style);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState,
      afterRegistration(builtEditor) {
        const rootElement = document.createElement('div');
        rootElement.contentEditable = 'true';
        container.appendChild(rootElement);
        builtEditor.setRootElement(rootElement);
        return () => {
          document.body.removeChild(container);
          document.head.removeChild(style);
        };
      },
      dependencies: [RichTextExtension, TableExtension],
      name: '[wrapped-text-arrows-browser]',
      theme: THEME,
    }),
  );
  onTestFinished(() => editor.dispose());
  return editor;
}

async function setUpWithC4(): Promise<{c4Key: string; editor: LexicalEditor}> {
  let c4Key = '';
  const editor = setUpEditor(() => {
    const {c4TextKey, table} = $createNumberedTable();
    $getRoot().clear().append(table);
    c4Key = c4TextKey;
  });
  editor.focus();
  return {c4Key, editor};
}

/**
 * A promise that resolves exactly when Lexical has committed its next
 * update. The listener fires after SELECTION_CHANGE_COMMAND handlers run,
 * so a pending vertical exit correction is part of the committed state.
 */
function nextUpdate(editor: LexicalEditor): Promise<void> {
  return new Promise(resolve => {
    const unregister = editor.registerUpdateListener(() => {
      unregister();
      resolve();
    });
    onTestFinished(unregister);
  });
}

async function press(editor: LexicalEditor, key: string): Promise<void> {
  // The key's effect reaches the editor state through the engine's
  // selectionchange, in a later task. Waiting for the next update is exact:
  // if the keystroke never produces one, the test fails at its timeout
  // instead of asserting an unprocessed state.
  const processed = nextUpdate(editor);
  await userEvent.keyboard(key);
  await processed;
}

/** The text of the node the caret is anchored in, or a description of a
 * non-text anchor. */
function anchorText(editor: LexicalEditor): string {
  return editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      return `not a RangeSelection: ${String(selection)}`;
    }
    const anchor = selection.anchor;
    return anchor.type === 'text'
      ? anchor.getNode().getTextContent()
      : `element point on ${anchor.getNode().getType()}@${anchor.offset}`;
  });
}

function getDomText(editor: LexicalEditor, key: string): Text {
  const firstChild = editor.getElementByKey(key)!.firstChild;
  if (firstChild === null || firstChild.nodeType !== Node.TEXT_NODE) {
    throw new Error(`no DOM text node for key ${key}`);
  }
  return firstChild as Text;
}

/** The top of the visual line the character after `offset` renders on. */
function nextCharLineTop(domText: Text, offset: number): number {
  const range = domText.ownerDocument.createRange();
  range.setStart(domText, offset);
  range.setEnd(domText, offset + 1);
  const rects = range.getClientRects();
  return rects.length > 0 ? rects[rects.length - 1].top : Number.NaN;
}

/**
 * The offset at which the text soft-wraps onto its last visual line: the
 * first offset whose following character renders on the bottom line. A
 * caret placed there belongs to the last line for arrow key purposes,
 * although engines disagree on which side of the boundary the collapsed
 * range's own rect reports. Measured from the rendered line boxes so the
 * test does not depend on font metrics.
 */
function findLastLineStartOffset(domText: Text): number {
  const {length} = domText.data;
  const tops: number[] = [];
  let lastTop = -Infinity;
  for (let offset = 0; offset + 1 < length; offset++) {
    tops[offset] = nextCharLineTop(domText, offset);
    if (tops[offset] > lastTop) {
      lastTop = tops[offset];
    }
  }
  if (lastTop === -Infinity) {
    throw new Error('no measurable character rects: did the text render?');
  }
  const wrapOffset = tops.findIndex(top => top > lastTop - 4);
  if (wrapOffset < 0) {
    throw new Error('the cell text does not soft-wrap');
  }
  return wrapOffset;
}

/**
 * The offset at which the text soft-wraps onto its second visual line: the
 * first offset whose following character renders on a line other than the
 * first one's.
 */
function findSecondLineStartOffset(domText: Text): number {
  const firstTop = nextCharLineTop(domText, 0);
  const {length} = domText.data;
  for (let offset = 0; offset + 1 < length; offset++) {
    if (Math.abs(nextCharLineTop(domText, offset) - firstTop) > 4) {
      return offset;
    }
  }
  throw new Error('the cell text does not soft-wrap');
}

async function setUpC4Caret(
  editor: LexicalEditor,
  c4Key: string,
  offset: number,
): Promise<void> {
  editor.update(
    () => {
      const textNode = $getNodeByKey(c4Key);
      // Both offsets: a single one would leave the focus at the end of the
      // text, yielding a non-collapsed selection.
      if ($isTextNode(textNode)) {
        textNode.select(offset, offset);
      }
    },
    {discrete: true},
  );
  editor.focus();
  // The placement must stick: assert on the anchor node itself so the
  // helper works for any cell text, not only c4's.
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      throw new Error('no range selection after caret setup');
    }
    expect(selection.anchor.getNode().getKey()).toBe(c4Key);
  });
}

/** The distinct tops of the visual lines the text renders on. */
function visualLineTops(domText: Text): number[] {
  const {length} = domText.data;
  const tops: number[] = [];
  for (let offset = 0; offset + 1 < length; offset++) {
    const top = nextCharLineTop(domText, offset);
    if (tops.every(existing => Math.abs(existing - top) > 4)) {
      tops.push(top);
    }
  }
  return tops;
}

/**
 * Places the caret at the end of c4's first visual line, which is the same
 * DOM position as the start of the second one. Selection.modify moving
 * forward to the line boundary keeps the caret's end-of-line-one affinity,
 * which a plain collapsed range placement cannot express; the End key is
 * not portable (macOS scrolls instead). Skipped where Selection.modify is
 * unavailable.
 */
async function setUpC4CaretAtEndOfFirstLine(
  ctx: {skip: {(condition: boolean, note?: string): void}},
  editor: LexicalEditor,
  c4Key: string,
): Promise<void> {
  const domSelection = window.getSelection();
  if (domSelection === null || typeof domSelection.modify !== 'function') {
    ctx.skip(true, 'Selection.modify is not available in this engine');
    return;
  }
  await setUpC4Caret(editor, c4Key, 2);
  const processed = nextUpdate(editor);
  domSelection.modify('move', 'forward', 'lineboundary');
  // Selection.modify moves the DOM selection; the resulting selectionchange
  // reconciles into the editor state in a later task, and processed
  // resolves exactly then.
  await processed;
  expect(anchorText(editor)).toBe(C4_TEXT);
}

describe('arrow keys across soft-wrapped cell text', () => {
  test('ArrowDown from the start of the last visual line moves to the cell below', async () => {
    const {c4Key, editor} = await setUpWithC4();
    const domText = getDomText(editor, c4Key);
    // The offsets are measured per line (start of the last line here, start
    // of line 2 in the ArrowUp variant below) so the tests do not depend on
    // the font deciding how many lines the text renders on.
    expect(visualLineTops(domText).length).toBeGreaterThanOrEqual(2);
    const offset = findLastLineStartOffset(domText);
    await setUpC4Caret(editor, c4Key, offset);

    // Without the visual line detection the caret's stale rect reads as "on
    // the previous line": Chromium lets the native movement run, which lands
    // in c5 (the cell to the right), while the caret must exit below to c7.
    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe('c7');
  });

  test('ArrowUp from the start of the second visual line stays in the cell', async () => {
    const {c4Key, editor} = await setUpWithC4();
    const domText = getDomText(editor, c4Key);
    expect(visualLineTops(domText).length).toBeGreaterThanOrEqual(2);
    const offset = findSecondLineStartOffset(domText);
    await setUpC4Caret(editor, c4Key, offset);

    // The caret sits at a wrap boundary, and the stale rect reads as "on the
    // previous line", so every engine used to hijack the caret out of the
    // table (to the header cell above) instead of letting it move up one
    // visual line within c4.
    await press(editor, '{ArrowUp}');
    expect(anchorText(editor)).toBe(C4_TEXT);
  });

  test('ArrowDown from the start of the last visual line descends into a nested table below the text', async () => {
    let c4Key = '';
    const editor = setUpEditor(() => {
      const {c4TextKey, table} = $createNumberedTable();
      $getRoot().clear().append(table);
      // c4 gets a nested table under its paragraph: descending into it is
      // moving within the same cell, not leaving its column.
      const nestedTable = $createTableNodeWithDimensions(1, 1, false);
      const nestedRow = nestedTable.getFirstChild();
      if (!$isTableRowNode(nestedRow)) {
        throw new Error('malformed nested table');
      }
      const nestedCell = nestedRow.getFirstChild();
      if (!$isTableCellNode(nestedCell)) {
        throw new Error('malformed nested table');
      }
      nestedCell
        .clear()
        .append($createParagraphNode().append($createTextNode('nested')));
      const c4Text = $getNodeByKey(c4TextKey);
      if (!$isTextNode(c4Text)) {
        throw new Error('missing c4 text');
      }
      c4Text.getParentOrThrow().getParentOrThrow().append(nestedTable);
      c4Key = c4TextKey;
    });
    editor.focus();
    const offset = findLastLineStartOffset(getDomText(editor, c4Key));
    await setUpC4Caret(editor, c4Key, offset);

    // The native movement descends into the nested table, which is inside
    // the original cell: the correction must keep it, like a same-column
    // landing, instead of pulling the caret to the cell below the table.
    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe('nested');
  });

  test('ArrowDown in an outer cell still exits after a vertical arrow in a nested table', async () => {
    let c4Key = '';
    let nestedTextKey = '';
    const editor = setUpEditor(() => {
      const {c4TextKey, table} = $createNumberedTable();
      $getRoot().clear().append(table);
      // The nested table lives in c1, away from the cell the second press
      // exits from.
      const nestedTable = $createTableNodeWithDimensions(1, 1, false);
      const nestedRow = nestedTable.getFirstChild();
      if (!$isTableRowNode(nestedRow)) {
        throw new Error('malformed nested table');
      }
      const nestedCell = nestedRow.getFirstChild();
      if (!$isTableCellNode(nestedCell)) {
        throw new Error('malformed nested table');
      }
      const nestedText = $createTextNode('nested aaabbb cccddd');
      nestedCell.clear().append($createParagraphNode().append(nestedText));
      const headerRow = table.getFirstChild();
      if (!$isTableRowNode(headerRow)) {
        throw new Error('malformed table');
      }
      const headerCell = headerRow.getFirstChild();
      if (!$isTableCellNode(headerCell)) {
        throw new Error('malformed table');
      }
      headerCell.clear().append(nestedTable);
      c4Key = c4TextKey;
      nestedTextKey = nestedText.getKey();
    });
    editor.focus();
    // First, a vertical arrow inside the nested table: the nested frame's
    // recursion runs and, before the grid scoping, leaves the outer
    // observer's grid replaced by the nested one. Untrusted: the recursion
    // is all this dispatch needs to do, with no native movement.
    await setUpC4Caret(editor, nestedTextKey, 0);
    editor.getRootElement()!.dispatchEvent(
      new KeyboardEvent('keydown', {
        altKey: true,
        bubbles: true,
        key: 'ArrowDown',
      }),
    );
    // Then an ArrowDown from the start of c4's last visual line, an outer
    // cell, must still arm with the outer grid and exit below to c7.
    // Before the scoping the arm throws through the stale nested grid,
    // which wedges the editor's update pipeline: the keystroke produces no
    // committed state at all and the test fails at its timeout.
    const offset = findLastLineStartOffset(getDomText(editor, c4Key));
    await setUpC4Caret(editor, c4Key, offset);
    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe('c7');
  });

  test('ArrowDown from the end of the first visual line stays in the cell', async ctx => {
    const {c4Key, editor} = await setUpWithC4();
    await setUpC4CaretAtEndOfFirstLine(ctx, editor, c4Key);

    // The caret's end-of-line-one affinity is invisible to the DOM: the
    // characters on either side of the caret render on different lines, so
    // the position is a wrap boundary. The ambiguity must let the native
    // movement run, which moves down one visual line within c4; forcing the
    // adjacent character's line instead would treat the caret as on the
    // second line and exit to c7.
    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe(C4_TEXT);
  });

  test('ArrowUp from the end of the first visual line exits to the cell above', async ctx => {
    const {c4Key, editor} = await setUpWithC4();
    await setUpC4CaretAtEndOfFirstLine(ctx, editor, c4Key);

    // Same ambiguity, upward: the caret is on the first line, so it must
    // leave the cell to c1. Chromium's native movement lands in c3 (the
    // previous line box in document order) and must be corrected to the
    // cell the exit detection would have chosen.
    await press(editor, '{ArrowUp}');
    expect(anchorText(editor)).toBe('c1');
  });

  test('ArrowDown from the middle of the first visual line stays in the cell', async () => {
    const {c4Key, editor} = await setUpWithC4();
    const domText = getDomText(editor, c4Key);
    const offset = findLastLineStartOffset(domText);
    // Control: a caret mid-way through the first line ("c4| …") must not be
    // mistaken for the last line, in this engine or any other.
    expect(
      Math.abs(nextCharLineTop(domText, 2) - nextCharLineTop(domText, 0)),
    ).toBeLessThan(4);
    expect(offset).toBeGreaterThan(2);
    await setUpC4Caret(editor, c4Key, 2);

    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe(C4_TEXT);
  });

  test('ArrowDown from the end of the last visual line still exits to the cell below', async () => {
    const {c4Key, editor} = await setUpWithC4();
    // Control: the pre-existing exit behavior from the very end of the cell
    // must keep working.
    await setUpC4Caret(editor, c4Key, C4_TEXT.length);

    await press(editor, '{ArrowDown}');
    expect(anchorText(editor)).toBe('c7');
  });

  test('ArrowUp from the start of the first visual line still exits to the cell above', async () => {
    const {c4Key, editor} = await setUpWithC4();
    // Control: the pre-existing exit behavior from the very start of the
    // cell must keep working.
    await setUpC4Caret(editor, c4Key, 0);

    await press(editor, '{ArrowUp}');
    expect(anchorText(editor)).toBe('c1');
  });

  test('a code-driven selection change is not corrected after Alt+ArrowDown moved nothing', async () => {
    const {c4Key, editor} = await setUpWithC4();
    const domText = getDomText(editor, c4Key);
    expect(visualLineTops(domText).length).toBeGreaterThanOrEqual(2);
    const offset = findLastLineStartOffset(domText);
    await setUpC4Caret(editor, c4Key, offset);

    // Alt+ArrowDown reaches the table handler (core dispatches the command
    // with Alt held) but moves no caret on Linux and Windows; an untrusted
    // event has no default movement on any platform. The armed exit covers
    // only the selection change its deferred movement causes: a change
    // made by code or a collaborator commits while the DOM selection still
    // sits at the armed caret, and must not be corrected. A discrete
    // update commits synchronously, so the assertion is deterministic.
    editor.getRootElement()!.dispatchEvent(
      new KeyboardEvent('keydown', {
        altKey: true,
        bubbles: true,
        key: 'ArrowDown',
      }),
    );
    editor.update(
      () => {
        const c5 = $getRoot()
          .getAllTextNodes()
          .find(node => node.getTextContent() === 'c5');
        if (c5 === undefined) {
          throw new Error('no c5 text node');
        }
        c5.select(0, 0);
      },
      {discrete: true},
    );
    expect(anchorText(editor)).toBe('c5');
  });

  test('a code-driven update that removes the armed cell is not discarded by the exit correction', async () => {
    const {c4Key, editor} = await setUpWithC4();
    const offset = findLastLineStartOffset(getDomText(editor, c4Key));
    await setUpC4Caret(editor, c4Key, offset);
    editor.getRootElement()!.dispatchEvent(
      new KeyboardEvent('keydown', {
        altKey: true,
        bubbles: true,
        key: 'ArrowDown',
      }),
    );
    // Move the DOM selection off the armed caret first, the way any real
    // selection change would: with it still at the armed caret the
    // nativeMovement check alone voids the correction, and the stale-grid
    // guard in the consumer would go unexercised.
    const c5Key = editor.getEditorState().read(() =>
      $getRoot()
        .getAllTextNodes()
        .find(node => node.getTextContent() === 'c5')
        ?.getKey(),
    );
    if (c5Key === undefined) {
      throw new Error('no c5 text node');
    }
    window.getSelection()!.collapse(getDomText(editor, c5Key), 0);
    // Removing the armed cell's row (and the one below, so the
    // correction's target grid is stale too) must not make the
    // SELECTION_CHANGE_COMMAND handler throw and discard the update. A
    // discrete update commits synchronously, so the assertion is
    // deterministic.
    editor.update(
      () => {
        const table = $getRoot().getFirstChild();
        if (!$isTableNode(table)) {
          throw new Error('no table');
        }
        for (const row of table.getChildren().slice(1)) {
          if (!$isTableRowNode(row)) {
            throw new Error('malformed table');
          }
          row.remove();
        }
      },
      {discrete: true},
    );
    editor.read(() => {
      const table = $getRoot().getFirstChild();
      expect($isTableNode(table) && table.getChildrenSize()).toBe(1);
    });
  });
});
