/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Presses the shortcut with real key presses in the built app, as a Mac
// (Cmd+Enter) and as a Windows machine (Ctrl+Enter), with the caret inside a
// paragraph, at its start and in an empty one at the end, and checks on both
// that Enter alone still splits a paragraph. Each page reports its platform
// from an init script, so the app and Lexical see it before they load.

import {assert, eventually, one} from '../../../lib/probe-kit.mjs';

const MAC = {
  platform: 'MacIntel',
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};
const WINDOWS = {
  platform: 'Win32',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};

const START = [
  'A first paragraph.',
  'The second paragraph is here.',
  'And a third one.',
];

/**
 * @param {import('playwright').Page} page
 * @param {{platform: string, userAgent: string}} as
 */
async function reportPlatform(page, as) {
  await page.addInitScript(({platform, userAgent}) => {
    for (const [name, value] of /** @type {const} */ ([
      ['platform', platform],
      ['userAgent', userAgent],
      ['userAgentData', undefined],
    ])) {
      Object.defineProperty(Navigator.prototype, name, {
        configurable: true,
        get: () => value,
      });
    }
  }, as);
}

/**
 * @param {import('playwright').Page} page
 * @returns {[string, () => Promise<void>][]}
 */
export default function steps(page) {
  /**
   * @param {import('playwright').Page} on
   */
  const note = on => on.getByRole('textbox', {name: 'Note'});
  /** @param {import('playwright').Page} on */
  const paragraphs = async on => note(on).locator('p').allTextContents();
  /**
   * @param {import('playwright').Page} on
   * @param {string[]} want
   * @param {string} when
   */
  const paragraphsAre = (on, want, when) =>
    eventually(
      async () => JSON.stringify(await paragraphs(on)) === JSON.stringify(want),
      async () =>
        `${when}, the note's paragraphs are ${JSON.stringify(await paragraphs(on))}, not ${JSON.stringify(want)}`,
    );
  /**
   * Puts the caret after the first `offset` characters of a paragraph.
   * @param {import('playwright').Page} on
   * @param {number} index
   * @param {number} offset
   */
  const caretIn = async (on, index, offset) => {
    await note(on).locator('p').nth(index).click();
    await on.keyboard.press('Home');
    for (let i = 0; i < offset; i++) {
      await on.keyboard.press('ArrowRight');
    }
  };

  return [
    [
      'the note is there',
      async () => {
        await reportPlatform(page, MAC);
        await page.reload({waitUntil: 'load'});
        await one(note(page), 'the Note editor');
        await paragraphsAre(page, START, 'at the start');
      },
    ],
    [
      'Cmd+Enter on a Mac starts a paragraph after the one the caret is in',
      async () => {
        // The caret in "The |second paragraph is here.".
        await caretIn(page, 1, 4);
        await page.keyboard.press('Meta+Enter');
        await page.keyboard.type('New line');
        await paragraphsAre(
          page,
          [START[0], START[1], 'New line', START[2]],
          'after Cmd+Enter in the second paragraph and typing "New line"',
        );
      },
    ],
    [
      'Cmd+Enter works in an empty paragraph at the end of the note',
      async () => {
        await caretIn(page, 3, 0);
        await page.keyboard.press('End');
        await page.keyboard.press('Meta+Enter');
        await page.keyboard.press('Meta+Enter');
        await page.keyboard.type('Last');
        await paragraphsAre(
          page,
          [START[0], START[1], 'New line', START[2], '', 'Last'],
          'after Cmd+Enter twice at the end of the note and typing "Last"',
        );
      },
    ],
    [
      'Cmd+Enter at the start of a paragraph starts one after it',
      async () => {
        // The caret in "|A first paragraph.".
        await caretIn(page, 0, 0);
        await page.keyboard.press('Meta+Enter');
        await page.keyboard.type('Zero');
        await paragraphsAre(
          page,
          [START[0], 'Zero', START[1], 'New line', START[2], '', 'Last'],
          'after Cmd+Enter at the start of the first paragraph and typing "Zero"',
        );
      },
    ],
    [
      'Enter alone still splits the paragraph',
      async () => {
        // The caret in "A first| paragraph.".
        await caretIn(page, 0, 7);
        await page.keyboard.press('Enter');
        await paragraphsAre(
          page,
          [
            'A first',
            ' paragraph.',
            'Zero',
            START[1],
            'New line',
            START[2],
            '',
            'Last',
          ],
          'after Enter in "A first| paragraph."',
        );
      },
    ],
    [
      'Ctrl+Enter elsewhere starts a paragraph after the one the caret is in',
      async () => {
        const other = await page.context().newPage();
        /** @type {string[]} */
        const errors = [];
        other.on('pageerror', error => errors.push(String(error.message)));
        try {
          await reportPlatform(other, WINDOWS);
          await other.goto(page.url(), {waitUntil: 'load'});
          await one(note(other), 'the Note editor, on Windows');
          await paragraphsAre(other, START, 'on Windows, at the start');
          await caretIn(other, 1, 4);
          await other.keyboard.press('Control+Enter');
          await other.keyboard.type('New line');
          await paragraphsAre(
            other,
            [START[0], START[1], 'New line', START[2]],
            'on Windows, after Ctrl+Enter in the second paragraph and typing "New line"',
          );
          // The caret in "A first| paragraph.".
          await caretIn(other, 0, 7);
          await other.keyboard.press('Enter');
          await paragraphsAre(
            other,
            ['A first', ' paragraph.', START[1], 'New line', START[2]],
            'on Windows, after Enter in "A first| paragraph."',
          );
          assert(
            errors.length === 0,
            `on Windows, the page threw: ${errors[0]}`,
          );
        } finally {
          await other.close();
        }
      },
    ],
  ];
}
