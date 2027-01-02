/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {paste} from '../keyboardShortcuts/index.mjs';
import {
  click,
  expect,
  focusEditor,
  initialize,
  insertHorizontalRule,
  test,
  withExclusiveClipboardAccess,
} from '../utils/index.mjs';

test.skip(({isPlainText}) => isPlainText, 'Requires rich text');

test('keyboard paste replaces a selected horizontal rule', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Requires clipboard permissions in Chromium',
  );
  await initialize({page});
  await focusEditor(page);
  await insertHorizontalRule(page);
  await click(page, 'hr');
  await expect(page.locator('hr')).toHaveClass(/hrSelected/);

  await withExclusiveClipboardAccess(async () => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() =>
      navigator.clipboard.writeText('replacement text'),
    );
    await paste(page);
  });

  await expect(page.locator('[contenteditable="true"]').first()).toContainText(
    'replacement text',
  );
  await expect(page.locator('hr')).toHaveCount(0);
});
