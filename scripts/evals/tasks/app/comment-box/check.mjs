/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Types a comment with a mention in the built app, then reads the Markdown
// preview and the clipboard. A mention's text comes from the editor's people
// extension, so reading it needs the active editor.

import {assert, eventually, one} from '../../../lib/probe-kit.mjs';

/**
 * @param {import('playwright').Page} page
 * @returns {[string, () => Promise<void>][]}
 */
export default function steps(page) {
  const editor = page.getByRole('textbox', {name: 'Comment'});
  const preview = page.locator('pre[aria-label="Markdown preview"]');
  const previewText = async () => ((await preview.textContent()) ?? '').trim();
  return [
    [
      'the comment box is there, with its preview',
      async () => {
        await one(editor, 'the Comment editor');
        await one(
          page.getByRole('button', {exact: true, name: 'Mention Ada'}),
          'the Mention Ada button',
        );
        await one(
          page.getByRole('button', {exact: true, name: 'Copy as Markdown'}),
          'the Copy as Markdown button',
        );
        assert(
          (await preview.count()) === 1,
          'there is no <pre aria-label="Markdown preview">',
        );
      },
    ],
    [
      'the preview follows typing',
      async () => {
        await editor.click();
        await page.keyboard.type('Thanks ');
        await eventually(
          async () => (await previewText()) === 'Thanks',
          async () =>
            `the preview shows ${JSON.stringify(await previewText())} after typing "Thanks "`,
        );
      },
    ],
    [
      'the preview shows a mention',
      async () => {
        await page
          .getByRole('button', {exact: true, name: 'Mention Ada'})
          .click();
        await eventually(
          async () =>
            ((await editor.textContent()) ?? '').includes('Ada Lovelace'),
          'the mention never appeared in the editor',
        );
        await eventually(
          async () => (await previewText()) === 'Thanks @Ada Lovelace',
          async () =>
            `the preview shows ${JSON.stringify(await previewText())}, not "Thanks @Ada Lovelace"`,
        );
      },
    ],
    [
      'Copy as Markdown copies it',
      async () => {
        await page
          .getByRole('button', {exact: true, name: 'Copy as Markdown'})
          .click();
        /** @type {string} */
        let copied = '';
        await eventually(
          async () => {
            copied = await page.evaluate(() => navigator.clipboard.readText());
            return copied.trim() === 'Thanks @Ada Lovelace';
          },
          () => `the clipboard holds ${JSON.stringify(copied.slice(0, 200))}`,
        );
      },
    ],
  ];
}
