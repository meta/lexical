/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import assert from 'node:assert/strict';
import {test} from 'node:test';

import {check, drawings} from './diagrams.mjs';
import {drawLayout, fits} from './diagrams/draw.mjs';

test('the committed diagrams are what their modules draw, and every embed describes its diagram', () => {
  assert.deepEqual(check(), []);
});

test('every diagram has a wide and a narrow drawing, in light and dark', () => {
  const {files} = drawings();
  for (const file of files.keys()) {
    const name = file.replace(/(\.narrow)?(\.dark)?\.svg$/, '');
    for (const suffix of [
      '.svg',
      '.dark.svg',
      '.narrow.svg',
      '.narrow.dark.svg',
    ]) {
      assert.ok(files.has(`${name}${suffix}`), `${name}${suffix}`);
    }
  }
});

test('the kit finds text too wide for its shape, and shapes past the edge', () => {
  const {problems} = drawLayout(
    {description: 'd.', title: 't'},
    {
      height: 60,
      place(d) {
        d.box(0, 0, 100, 60, 'Fits', ['a line much too long for this box']);
        d.arrow([
          [50, 30],
          [130, 30],
        ]);
      },
      width: 100,
    },
  );
  assert.deepEqual(problems, [
    '"a line much too long for this box" may not fit its shape',
    '"a line much too long for this box" reaches past the drawing\'s edge',
    "an arrow reaches past the drawing's edge",
  ]);
  assert.equal(fits('x'.repeat(10), 10, 57), true);
  assert.equal(fits('x'.repeat(10), 10, 55), false);
});
