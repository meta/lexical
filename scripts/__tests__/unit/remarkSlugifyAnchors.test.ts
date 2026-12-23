/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {expect, test} from 'vitest';

import slugifyAnchors from '../../../packages/lexical-website/src/plugins/lexical-remark-slugify-anchors/index.js';

function ids(...headings: string[]) {
  const tree = {
    children: headings.map(value => ({
      children: [{type: 'text', value}],
      type: 'heading',
    })),
    type: 'root',
  };
  slugifyAnchors()(tree);
  return tree.children.map(
    (heading: {data?: {hProperties: {id: string}}}) =>
      heading.data && heading.data.hProperties.id,
  );
}

test('a heading without an id leaves explicit ids alone', () => {
  // undefined: Docusaurus uses the explicit id, or numbers the heading itself.
  expect(ids('point', 'Returns', 'Point {#point}', 'point')).toEqual([
    'point_1',
    undefined,
    undefined,
    'point-1',
  ]);
});

test('only an id that clashes changes, and the new one is unused', () => {
  expect(ids('Point {#point-2}', 'point', 'point')).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(ids('point', 'Point {#point}', 'POINT_1 {#point_1}')).toEqual([
    'point_2',
    undefined,
    undefined,
  ]);
});
