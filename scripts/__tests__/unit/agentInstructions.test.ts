/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {execFileSync} from 'node:child_process';
import {lstatSync} from 'node:fs';
import {posix} from 'node:path';
import {expect, test} from 'vitest';

const ROOT_BYTES = 30_324; // 7,581 estimated tokens at four UTF-8 bytes each.
const PATH_BYTES = 32 * 1024;
const SEPARATOR_BYTES = Buffer.byteLength('\n\n');

function checkBudgets(guides: ReadonlyMap<string, number>) {
  for (const [file, size] of guides) {
    const chain = [file];
    let bytes = size;
    // Git paths use '/' on every platform. Skip directories without a guide.
    let dir = posix.dirname(file);
    while (dir !== '.') {
      dir = posix.dirname(dir);
      const parent = posix.join(dir, 'AGENTS.md');
      const parentBytes = guides.get(parent);
      if (parentBytes !== undefined) {
        chain.unshift(parent);
        bytes += SEPARATOR_BYTES + parentBytes;
      }
    }
    const limit = file === 'AGENTS.md' ? ROOT_BYTES : PATH_BYTES;
    if (bytes > limit) {
      const excess = bytes - limit;
      throw new Error(
        `${chain.join(' + ')}: ${bytes} bytes (limit ${limit}). ` +
          `Cut at least ${excess} byte${excess === 1 ? '' : 's'}. ` +
          'Link to details or move a procedure to a skill.',
      );
    }
  }
}

test('the root and every nested instruction path fit their budgets', () => {
  // Include new guides before staging, but not ignored trees (node_modules)
  // or CLAUDE.md pointers back to the same content.
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ':(glob)**/AGENTS.md',
    ],
    {encoding: 'utf8'},
  );
  const guides = new Map<string, number>();
  for (const file of files.split('\0').filter(Boolean)) {
    // An unstaged deletion is still in the index. Measure the working copy.
    const stat = lstatSync(file, {throwIfNoEntry: false});
    if (stat?.isFile()) {
      guides.set(file, stat.size);
    }
  }
  expect(guides.has('AGENTS.md'), 'Missing root AGENTS.md').toBe(true);
  checkBudgets(guides);
});

test('the root fits at its original size but not one byte over', () => {
  const guides = new Map([['AGENTS.md', 30_324]]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set('AGENTS.md', 30_325);
  expect(() => checkBudgets(guides)).toThrow(
    'AGENTS.md: 30325 bytes (limit 30324)',
  );
});

test('32 KiB includes each ancestor and separator, but no siblings', () => {
  const leaf = 'a/src/nodes/AGENTS.md';
  const guides = new Map([
    ['AGENTS.md', 30_324],
    ['a/AGENTS.md', 1000],
    ['b/AGENTS.md', 1000],
    [leaf, 1440],
  ]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set(leaf, 1441);
  expect(() => checkBudgets(guides)).toThrow(
    `AGENTS.md + a/AGENTS.md + ${leaf}: 32769 bytes (limit 32768)`,
  );
});
