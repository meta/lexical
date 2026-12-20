/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {expect} from '@playwright/test';

import {
  indent,
  moveToLineBeginning,
  moveToLineEnd,
  outdent,
  pressBackspace,
} from '../../keyboardShortcuts/index.mjs';
import {
  click,
  focusEditor,
  getPageOrFrame,
  initialize,
  insertTable,
  test,
} from '../../utils/index.mjs';

// List items that hold blocks (`ListItemBlocksExtension`, the playground's
// `listItemBlocks` setting): `li > p block*`, the item's text in its head
// paragraph, a table or any other block after it, in the item's <li>.

async function toggleNumberedList(page) {
  await click(page, '.block-controls');
  await click(page, '.dropdown .icon.numbered-list');
}

/** The list structure the editor renders, as a small tree. */
async function listShape(page) {
  return await getPageOrFrame(page)
    .locator('div[contenteditable="true"]')
    .first()
    .evaluate(root => {
      const shape = el => {
        if (el.tagName === 'OL' || el.tagName === 'UL') {
          return {
            [el.tagName.toLowerCase()]: [...el.children].map(shape),
          };
        }
        if (el.tagName === 'LI') {
          const out = [];
          for (const child of el.children) {
            if (child.hasAttribute('data-lexical-checkbox')) {
              continue;
            }
            if (child.tagName === 'OL' || child.tagName === 'UL') {
              out.push(shape(child));
            } else if (
              child.querySelector('table') ||
              child.tagName === 'TABLE'
            ) {
              out.push('table');
            } else {
              out.push(
                child.tagName.toLowerCase() +
                  (child.textContent ? `:${child.textContent}` : ''),
              );
            }
          }
          return out;
        }
        return el.tagName.toLowerCase();
      };
      return [...root.children].map(shape);
    });
}

/** Puts the caret at the end of the list item text `text`. */
async function caretAfterText(page, text) {
  await getPageOrFrame(page)
    .locator(`div[contenteditable] li > p > span:text-is("${text}")`)
    .click();
  await moveToLineEnd(page);
}

/** `1. Install` with a 1x2 table after its head. */
async function installRun(page) {
  await focusEditor(page);
  await toggleNumberedList(page);
  await page.keyboard.type('Install');
  await insertTable(page, 1, 2);
  // The caret is in the table's first cell.
  await page.keyboard.type('npm i');
}

/** Defines the specs of list items that hold blocks, for any editor mode. */
export function describeListItemBlocks() {
  test.describe('List items that hold blocks', () => {
    test.skip(({isPlainText}) => isPlainText, 'Requires rich text');
    test.beforeEach(({isCollab, page}) =>
      initialize({isCollab, listItemBlocks: true, page}),
    );

    test('a list item holds its text in a paragraph', async ({page}) => {
      await focusEditor(page);
      await toggleNumberedList(page);
      await page.keyboard.type('one');
      await page.keyboard.press('Enter');
      await page.keyboard.type('two');
      expect(await listShape(page)).toEqual([{ol: [['p:one'], ['p:two']]}]);
      // The toolbar reads the item's text as the list's.
      await expect(
        getPageOrFrame(page).locator('.block-controls .text').first(),
      ).toHaveText('Numbered List');
    });

    test('inserting a table in a list item keeps it in the item: one list', async ({
      page,
    }) => {
      await installRun(page);
      expect(await listShape(page)).toEqual([
        {ol: [['p:Install', 'table', 'p']]},
      ]);
      const frame = getPageOrFrame(page);
      await expect(frame.locator('div[contenteditable] ol')).toHaveCount(1);
      await expect(frame.locator('div[contenteditable] li')).toHaveCount(1);
      await expect(frame.locator('div[contenteditable] li table')).toHaveCount(
        1,
      );
    });

    test('assistive technology reads one list whose item holds the table, and the item is not a checkbox', async ({
      page,
      isCollab,
    }) => {
      test.skip(!!isCollab);
      await installRun(page);
      // Below the table: Enter in the item's empty last paragraph starts the
      // next item.
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Run');
      const list = getPageOrFrame(page).locator('div[contenteditable] ol');
      await expect(list).toMatchAriaSnapshot(`
      - list:
        - listitem:
          - paragraph: Install
          - table:
            - row "npm i":
              - columnheader "npm i":
                - paragraph: npm i
              - columnheader:
                - paragraph
        - listitem:
          - paragraph: Run
    `);
    });

    test('a check item has a checkbox of its own, which toggles it, and keeps its table a table', async ({
      page,
      isCollab,
    }) => {
      await focusEditor(page);
      await click(page, '.block-controls');
      await click(page, '.dropdown .icon.check-list');
      await page.keyboard.type('Task');
      await insertTable(page, 1, 2);
      const frame = getPageOrFrame(page);
      const li = frame.locator('div[contenteditable] li').first();
      await expect(li).not.toHaveAttribute('role', 'checkbox');
      const checkbox = li.locator('> span[role="checkbox"]');
      await expect(checkbox).toHaveAttribute('aria-checked', 'false');
      // Beside the middle of the table nothing toggles.
      const liBox = await li.boundingBox();
      const tableBox = await li.locator('table').boundingBox();
      await page.mouse.click(liBox.x + 4, tableBox.y + tableBox.height / 2);
      await expect(checkbox).toHaveAttribute('aria-checked', 'false');
      // The checkbox, beside the first line, toggles the item.
      await checkbox.click();
      await expect(checkbox).toHaveAttribute('aria-checked', 'true');
      if (!isCollab) {
        await expect(frame.locator('div[contenteditable] ul'))
          .toMatchAriaSnapshot(`
        - list:
          - listitem:
            - checkbox "Task" [checked]
            - paragraph: Task
            - table:
              - row:
                - columnheader:
                  - paragraph
                - columnheader:
                  - paragraph
      `);
      }
      // Space on the focused checkbox toggles it back.
      await checkbox.focus();
      await page.keyboard.press('Space');
      await expect(checkbox).toHaveAttribute('aria-checked', 'false');
    });

    test('Enter in the empty last paragraph of an item starts the next item', async ({
      page,
    }) => {
      await installRun(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Run');
      expect(await listShape(page)).toEqual([
        {ol: [['p:Install', 'table'], ['p:Run']]},
      ]);
    });

    test('Enter at the end of the item text: a new item after it, the table staying in its item', async ({
      page,
    }) => {
      await installRun(page);
      await caretAfterText(page, 'Install');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then');
      expect(await listShape(page)).toEqual([
        {ol: [['p:Install', 'table', 'p'], ['p:Then']]},
      ]);
    });

    test('Enter in the middle of the item text: the item is split, the table after the caret', async ({
      page,
    }) => {
      await installRun(page);
      await caretAfterText(page, 'Install');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      await page.keyboard.type('x');
      expect(await listShape(page)).toEqual([
        {ol: [['p:Insta'], ['p:xll', 'table', 'p']]},
      ]);
    });

    test('Backspace at the start of the block after the head moves the caret, and no text', async ({
      page,
    }) => {
      await installRun(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.type('note');
      await moveToLineBeginning(page);
      await pressBackspace(page, 1);
      // The table is between: the caret goes into it, as in any shadow root.
      // From a paragraph right after the head it goes to the head's end:
      await caretAfterText(page, 'Install');
      await page.keyboard.press('Delete');
      await page.keyboard.type('!');
      expect(await listShape(page)).toEqual([
        {ol: [['p:Install', 'table', 'p:note']]},
      ]);
    });

    test('Tab and Shift+Tab in the head move the item with its table', async ({
      page,
    }) => {
      await focusEditor(page);
      await toggleNumberedList(page);
      await page.keyboard.type('First');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Install');
      await insertTable(page, 1, 1);
      await page.keyboard.type('x');
      await caretAfterText(page, 'Install');
      await indent(page);
      expect(await listShape(page)).toEqual([
        {
          ol: [['p:First'], [{ol: [['p:Install', 'table', 'p']]}]],
        },
      ]);
      await outdent(page);
      expect(await listShape(page)).toEqual([
        {ol: [['p:First'], ['p:Install', 'table', 'p']]},
      ]);
    });

    test('Backspace at the start of an item that holds a table: its text leaves the list, the table stays in the item', async ({
      page,
    }) => {
      await installRun(page);
      await caretAfterText(page, 'Install');
      await moveToLineBeginning(page);
      await pressBackspace(page, 1);
      expect(await listShape(page)).toEqual(['p', {ol: [['p', 'table', 'p']]}]);
    });

    test('Backspace in an empty item after one with a table makes it a paragraph after the list', async ({
      page,
    }) => {
      await focusEditor(page);
      await toggleNumberedList(page);
      await page.keyboard.type('Install');
      await insertTable(page, 1, 1);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await pressBackspace(page, 1);
      expect(await listShape(page)).toEqual([
        {ol: [['p:Install', 'table']]},
        'p',
      ]);
    });
  });
}
