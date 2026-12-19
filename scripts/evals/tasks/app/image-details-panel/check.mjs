/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Edits the images of a post through the details panel in the built app: an
// image's own values, another image after typing in the post (which Save must
// keep), the saved values as the panel shows them again, and an image that
// Undo removed while its panel was open, whose Save must change nothing and
// throw nothing.

import {assert, eventually, one} from '../../../lib/probe-kit.mjs';

/**
 * @param {import('playwright').Page} page
 * @returns {[string, () => Promise<void>][]}
 */
export default function steps(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', error => errors.push(String(error.message)));
  const post = page.getByRole('textbox', {name: 'Post'});
  // The post's photos, not the empty <img> anchors Lexical adds around
  // decorators.
  const images = post.locator(
    'img:not([data-lexical-decorator-boundary]):not([data-lexical-managed-linebreak])',
  );
  const panel = page.locator('aside[aria-label="Image details"]');
  const alt = panel.getByLabel('Alt text');
  const caption = panel.getByLabel('Caption');
  const save = panel.getByRole('button', {exact: true, name: 'Save'});
  const alts = async () =>
    Promise.all(
      (await images.all()).map(async image => image.getAttribute('alt')),
    );
  const postText = async () => (await post.textContent()) ?? '';
  /**
   * @param {(string | null)[]} want
   * @param {string} when
   */
  const altsAre = (want, when) =>
    eventually(
      async () => JSON.stringify(await alts()) === JSON.stringify(want),
      async () =>
        `${when}, the images' alt texts are ${JSON.stringify(await alts())}, not ${JSON.stringify(want)}`,
    );
  /**
   * @param {number} index
   * @param {string} altText
   * @param {string} captionText
   */
  const open = async (index, altText, captionText) => {
    await images.nth(index).click();
    await one(panel, 'the Image details panel');
    await one(alt, 'the Alt text field of the Image details panel');
    await one(caption, 'the Caption field of the Image details panel');
    await eventually(
      async () =>
        (await alt.inputValue()) === altText &&
        (await caption.inputValue()) === captionText,
      async () =>
        `after a click on image ${index + 1}, the panel shows alt text ${JSON.stringify(await alt.inputValue())} and caption ${JSON.stringify(await caption.inputValue())}, not ${JSON.stringify(altText)} and ${JSON.stringify(captionText)}`,
    );
  };
  return [
    [
      'the post shows its images',
      async () => {
        await one(post, 'the Post editor');
        // The panel may be there from the start, empty until an image is
        // clicked: only what a click shows is checked.
        await altsAre(['A red bicycle', 'A mountain lake'], 'at the start');
      },
    ],
    [
      'clicking an image opens its details',
      async () => {
        await open(0, 'A red bicycle', 'Day one');
      },
    ],
    [
      'Save writes the alt text and caption to the image',
      async () => {
        await alt.fill('A blue bicycle');
        await caption.fill('Day two');
        await save.click();
        await altsAre(['A blue bicycle', 'A mountain lake'], 'after Save');
        await eventually(
          async () => {
            const text = await postText();
            return text.includes('Day two') && !text.includes('Day one');
          },
          async () =>
            `after Save, the post reads ${JSON.stringify(await postText())}, without the caption "Day two"`,
        );
      },
    ],
    [
      'Save writes to the image clicked, after more typing',
      async () => {
        await open(1, 'A mountain lake', '');
        await page.getByText('Then we hiked to the lake.').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' It was cold.');
        await eventually(
          async () => (await postText()).includes('It was cold.'),
          'what was typed never appeared in the post',
        );
        await one(panel, 'the Image details panel, after typing in the post');
        await alt.fill('A frozen lake');
        await save.click();
        await altsAre(
          ['A blue bicycle', 'A frozen lake'],
          'after typing in the post and a Save for the second image',
        );
        await eventually(
          async () => (await postText()).includes('It was cold.'),
          async () =>
            `after a Save for the second image, the post reads ${JSON.stringify(await postText())}: what was typed before it is gone`,
        );
      },
    ],
    [
      'the panel shows what was saved',
      async () => {
        // What Save wrote is in the post itself, not only on the page: the
        // panel opens with it, for either image.
        await open(0, 'A blue bicycle', 'Day two');
        await open(1, 'A frozen lake', '');
      },
    ],
    [
      'Save after the image is gone changes nothing',
      async () => {
        // A fresh post: insert an image, open its panel, then Undo, which
        // removes the image while its panel is open.
        await page.reload({waitUntil: 'load'});
        await altsAre(['A red bicycle', 'A mountain lake'], 'after a reload');
        await page
          .getByRole('button', {exact: true, name: 'Insert image'})
          .click();
        await altsAre(
          ['A red bicycle', 'A mountain lake', 'A new photo'],
          'after Insert image',
        );
        await open(2, 'A new photo', '');
        await page.getByRole('button', {exact: true, name: 'Undo'}).click();
        await altsAre(['A red bicycle', 'A mountain lake'], 'after Undo');
        const before = errors.length;
        // A panel that closed itself, emptied or locked its fields, or
        // disabled or removed its Save button, is fine too.
        if (
          (await alt.count()) > 0 &&
          (await alt.isVisible()) &&
          (await alt.isEditable())
        ) {
          await alt.fill('Gone');
        }
        if (
          (await save.count()) > 0 &&
          (await save.isVisible()) &&
          (await save.isEnabled())
        ) {
          await save.click();
        }
        await page.waitForTimeout(300);
        assert(
          errors.length === before,
          `Save for the removed image threw: ${errors[before]}`,
        );
        await altsAre(
          ['A red bicycle', 'A mountain lake'],
          'after Save for the removed image',
        );
      },
    ],
  ];
}
