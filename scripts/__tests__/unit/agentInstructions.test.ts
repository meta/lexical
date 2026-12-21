/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {execFileSync} from 'node:child_process';
import {lstatSync, readFileSync, realpathSync} from 'node:fs';
import {posix} from 'node:path';
import {expect, test} from 'vitest';

const ROOT_BYTES = 22_044; // 5,511 estimated tokens at four UTF-8 bytes each.
const PATH_BYTES = 32 * 1024;
const SEPARATOR_BYTES = Buffer.byteLength('\n\n');

function checkBudgets(guides: ReadonlyMap<string, string>) {
  for (const [file, text] of guides) {
    const chain = [file];
    // Compare root growth with LF checkouts even when Git adds CRs. The
    // agent's path limit counts the actual bytes it reads, including CRs.
    let bytes = Buffer.byteLength(
      file === 'AGENTS.md' ? text.replace(/\r\n/g, '\n') : text,
    );
    // Git paths use '/' on every platform. Skip directories without a guide.
    let dir = posix.dirname(file);
    while (dir !== '.') {
      dir = posix.dirname(dir);
      const parent = posix.join(dir, 'AGENTS.md');
      const parentText = guides.get(parent);
      if (parentText !== undefined) {
        chain.unshift(parent);
        bytes += SEPARATOR_BYTES + Buffer.byteLength(parentText);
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
  const guides = new Map<string, string>();
  for (const file of files.split('\0').filter(Boolean)) {
    // An unstaged deletion is still in the index. Measure the working copy.
    const stat = lstatSync(file, {throwIfNoEntry: false});
    if (stat?.isFile()) {
      guides.set(file, readFileSync(file, 'utf8'));
    }
  }
  expect(guides.has('AGENTS.md'), 'Missing root AGENTS.md').toBe(true);
  checkBudgets(guides);
});

test('the guide and discovery link point to the same custom nodes skill', () => {
  const skill = '.agents/skills/custom-nodes/SKILL.md';
  const link = '.claude/skills/custom-nodes';
  expect(lstatSync(skill).isFile()).toBe(true);
  expect(readFileSync('AGENTS.md', 'utf8')).toContain(`](${skill})`);

  // Git for Windows can check out a symlink as a file containing its target.
  if (process.platform === 'win32' && lstatSync(link).isFile()) {
    expect(readFileSync(link, 'utf8')).toBe(
      '../../.agents/skills/custom-nodes',
    );
  } else {
    expect(realpathSync(`${link}/SKILL.md`)).toBe(realpathSync(skill));
  }
});

test('the root fits at the limit with LF or CRLF, but not one byte over', () => {
  const text = 'a'.repeat(22_043);
  const guides = new Map([['AGENTS.md', `${text}\n`]]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set('AGENTS.md', `${text}\r\n`);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set('AGENTS.md', `${text}!\r\n`);
  expect(() => checkBudgets(guides)).toThrow(
    'AGENTS.md: 22045 bytes (limit 22044)',
  );
});

test('32 KiB includes raw ancestor bytes and separators, but no siblings', () => {
  const leaf = 'a/src/nodes/AGENTS.md';
  const guides = new Map([
    ['AGENTS.md', 'a'.repeat(22_042) + '\r\n'],
    ['a/AGENTS.md', 'b'.repeat(1000)],
    ['b/AGENTS.md', 'c'.repeat(1000)],
    [leaf, 'd'.repeat(9720)],
  ]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set(leaf, 'd'.repeat(9721));
  expect(() => checkBudgets(guides)).toThrow(
    `AGENTS.md + a/AGENTS.md + ${leaf}: 32769 bytes (limit 32768)`,
  );
});
