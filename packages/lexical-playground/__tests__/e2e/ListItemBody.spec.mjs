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
  moveToLineEnd,
  outdent,
  pressBackspace,
} from '../keyboardShortcuts/index.mjs';
import {
  click,
  focusEditor,
  getPageOrFrame,
  initialize,
  insertTable,
  test,
} from '../utils/index.mjs';

// A list item holds a table (or any block) in its body (`ListItemBodyNode`),
// after its text: one list, the table inside the item's <li>.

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
          for (const child of el.childNodes) {
            if (child.nodeType === 3 || child.tagName === 'SPAN') {
              const text = child.textContent;
              if (text) {
                out.push(text);
              }
            } else if (child.tagName === 'DIV') {
              out.push({
                body: [...child.children].map(block =>
                  block.querySelector('table')
                    ? 'table'
                    : block.tagName.toLowerCase() +
                      (block.textContent ? `:${block.textContent}` : ''),
                ),
              });
            } else if (child.tagName === 'OL' || child.tagName === 'UL') {
              out.push(shape(child));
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
    .locator(`div[contenteditable] li > span:text-is("${text}")`)
    .click();
  await moveToLineEnd(page);
}

/** `1. Install` with a 1x2 table in its body, then `2. Run`. */
async function installRun(page) {
  await focusEditor(page);
  await toggleNumberedList(page);
  await page.keyboard.type('Install');
  await insertTable(page, 1, 2);
  // The caret is in the table's first cell.
  await page.keyboard.type('npm i');
}

test.describe('List item body', () => {
  test.skip(({isPlainText}) => isPlainText, 'Requires rich text');
  test.beforeEach(({isCollab, page}) => initialize({isCollab, page}));

  test('inserting a table in a list item keeps it in the item: one list', async ({
    page,
  }) => {
    await installRun(page);
    expect(await listShape(page)).toEqual([
      {ol: [['Install', {body: ['table', 'p']}]]},
    ]);
    const frame = getPageOrFrame(page);
    // One list, one item, the table inside the item's <li>.
    await expect(frame.locator('div[contenteditable] ol')).toHaveCount(1);
    await expect(frame.locator('div[contenteditable] li')).toHaveCount(1);
    await expect(frame.locator('div[contenteditable] li table')).toHaveCount(1);
    // The playground's table has a header row.
    await expect(frame.locator('li table th').first()).toHaveText('npm i');
  });

  test('a check item with a table in its body toggles from its box, not from beside the table', async ({
    page,
  }) => {
    await focusEditor(page);
    await click(page, '.block-controls');
    await click(page, '.dropdown .icon.check-list');
    await page.keyboard.type('Task');
    await insertTable(page, 3, 2);
    const frame = getPageOrFrame(page);
    const li = frame
      .locator('div[contenteditable] li[role="checkbox"]')
      .first();
    const table = li.locator('table');
    await expect(table).toHaveCount(1);
    const liBox = await li.boundingBox();
    const tableBox = await table.boundingBox();
    // Beside the middle of the table, in the gutter where the box's strip
    // runs down the item.
    await page.mouse.click(liBox.x + 4, tableBox.y + tableBox.height / 2);
    await expect(li).toHaveAttribute('aria-checked', 'false');
    // On the box, on the item's first line.
    const textBox = await li.locator('span:text-is("Task")').boundingBox();
    await page.mouse.click(liBox.x + 4, textBox.y + textBox.height / 2);
    await expect(li).toHaveAttribute('aria-checked', 'true');
  });

  test('assistive technology reads one list whose item holds the table', async ({
    page,
    isCollab,
  }) => {
    test.skip(isCollab);
    await installRun(page);
    // Below the table: Enter in the body's empty last paragraph leaves it
    // for a new item.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Run');
    const list = getPageOrFrame(page).locator('div[contenteditable] ol');
    // One list of two items, the table inside the first: no extra item.
    await expect(list).toMatchAriaSnapshot(`
      - list:
        - listitem:
          - text: Install
          - table:
            - row "npm i":
              - columnheader "npm i":
                - paragraph: npm i
              - columnheader:
                - paragraph
        - listitem: Run
    `);
  });

  test('Enter in the empty last paragraph of a body starts the next item', async ({
    page,
  }) => {
    await installRun(page);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Run');
    expect(await listShape(page)).toEqual([
      {ol: [['Install', {body: ['table']}], ['Run']]},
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
      {ol: [['Install', {body: ['table', 'p']}], ['Then']]},
    ]);
  });

  test('Enter in the middle of the item text: the new item takes the rest and the table', async ({
    page,
  }) => {
    await installRun(page);
    await caretAfterText(page, 'Install');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    expect(await listShape(page)).toEqual([
      {ol: [['Insta'], ['ll', {body: ['table', 'p']}]]},
    ]);
  });

  test('typing below the table goes into the paragraph after it in the body', async ({
    page,
  }) => {
    await focusEditor(page);
    await toggleNumberedList(page);
    await page.keyboard.type('Install');
    await insertTable(page, 1, 1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('note');
    expect(await listShape(page)).toEqual([
      {ol: [['Install', {body: ['table', 'p:note']}]]},
    ]);
  });

  test('Tab and Shift+Tab move the item with its table', async ({page}) => {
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
        ol: [['First'], [{ol: [['Install', {body: ['table', 'p']}]]}]],
      },
    ]);
    await outdent(page);
    expect(await listShape(page)).toEqual([
      {ol: [['First'], ['Install', {body: ['table', 'p']}]]},
    ]);
  });

  test('Backspace in the empty item after a body makes it a paragraph after the list', async ({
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
      {ol: [['Install', {body: ['table']}]]},
      'p',
    ]);
  });
});
