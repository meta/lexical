/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {describe, expect, test} from 'vitest';

import simpleDiffWithCursor from '../../simpleDiffWithCursor';

describe('simpleDiffWithCursor', () => {
  // 😀 and 😁 share their first UTF-16 half, 🤔 and 🔔 their second.
  test.each([
    ['before, first half shared', '😀', '😁😀', 2, 0, 0, '😁'],
    ['before, second half shared', '🤔', '🔔🤔', 2, 0, 0, '🔔'],
    ['after', '😀', '😀😁', 4, 2, 0, '😁'],
    ['replaced, first half shared', 'a😀b', 'a😁b', 3, 1, 2, '😁'],
    ['replaced, second half shared', 'a🤔b', 'a🔔b', 3, 1, 2, '🔔'],
    ['replaced, caret before it', 'a😀b', 'a😁b', 0, 1, 2, '😁'],
    ['skin tone', '👍🏻', '👍🏿', 4, 2, 2, '🏿'],
    ['first of two deleted, caret there', '😀😁', '😁', 0, 0, 2, ''],
    ['first of two deleted, caret at the end', '😀😁', '😁', 2, 0, 2, ''],
    ['no emoji', 'hello', 'hallo', 2, 1, 1, 'a'],
  ])(
    'keeps emoji whole: %s',
    (_name, prev, next, cursor, index, remove, insert) => {
      expect(simpleDiffWithCursor(prev, next, cursor)).toEqual({
        index,
        insert,
        remove,
      });
    },
  );
});
