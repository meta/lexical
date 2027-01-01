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

const ROOT_BYTES = 10_000;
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

// Include new files before staging, but skip ignored files and unstaged
// deletions that are still in the index.
function workingFiles(pattern: string) {
  return execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      `:(glob)${pattern}`,
    ],
    {encoding: 'utf8'},
  )
    .split('\0')
    .filter(file => file && lstatSync(file, {throwIfNoEntry: false})?.isFile());
}

test('each guide has a local CLAUDE.md pointer and fits its budgets', () => {
  const guides = new Map<string, string>();
  for (const file of workingFiles('**/AGENTS.md')) {
    guides.set(file, readFileSync(file, 'utf8'));
    const pointer = posix.join(posix.dirname(file), 'CLAUDE.md');
    expect(readFileSync(pointer, 'utf8').trim(), pointer).toBe('@AGENTS.md');
  }
  expect(guides.has('AGENTS.md'), 'Missing root AGENTS.md').toBe(true);
  checkBudgets(guides);
});

test('the guide and both discovery paths agree on contributor workflows', () => {
  const guide = readFileSync('AGENTS.md', 'utf8');
  const skills = workingFiles('.agents/skills/*/SKILL.md');
  const links = new Set(
    Array.from(
      guide.matchAll(/\]\((\.agents\/skills\/[^/\s]+\/SKILL\.md)\)/g),
      match => match[1],
    ),
  );
  expect(skills.length).toBeGreaterThan(0);
  expect(links).toEqual(new Set(skills));
  for (const skill of skills) {
    const dir = posix.dirname(skill);
    const link = `.claude/skills/${posix.basename(dir)}`;
    // Git for Windows can check out a symlink as a file holding its target.
    if (process.platform === 'win32' && lstatSync(link).isFile()) {
      expect(readFileSync(link, 'utf8'), link).toBe(`../../${dir}`);
    } else {
      expect(realpathSync(`${link}/SKILL.md`)).toBe(realpathSync(skill));
    }
  }
});

test('the root fits at the limit with LF or CRLF, but not one byte over', () => {
  const text = 'a'.repeat(ROOT_BYTES - 1);
  const guides = new Map([['AGENTS.md', `${text}\n`]]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set('AGENTS.md', `${text}\r\n`);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set('AGENTS.md', `${text}!\r\n`);
  expect(() => checkBudgets(guides)).toThrow(
    `AGENTS.md: ${ROOT_BYTES + 1} bytes (limit ${ROOT_BYTES})`,
  );
});

test('32 KiB includes raw ancestor bytes and separators, but no siblings', () => {
  const leaf = 'a/src/nodes/AGENTS.md';
  const guides = new Map([
    ['AGENTS.md', 'a'.repeat(998) + '\r\n'],
    ['a/AGENTS.md', 'b'.repeat(1000)],
    ['b/AGENTS.md', 'c'.repeat(1000)],
    [leaf, 'd'.repeat(30_764)],
  ]);
  expect(() => checkBudgets(guides)).not.toThrow();
  guides.set(leaf, 'd'.repeat(30_765));
  expect(() => checkBudgets(guides)).toThrow(
    `AGENTS.md + a/AGENTS.md + ${leaf}: 32769 bytes (limit 32768)`,
  );
});
