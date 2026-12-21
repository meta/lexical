/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Guards the instruction budget described in AGENTS.md ("Editing these
// guides"). An agent working in a directory reads every AGENTS.md from the
// repository root down to that directory, so each guide is checked on the
// path that leads to it, not on its own.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const GUIDE = 'AGENTS.md';
const POINTER = 'CLAUDE.md';
const POINTER_TEXT = '@AGENTS.md';

/** The root guide's size when the budget was set; it may not grow past it. */
const ROOT_GUIDE_MAX_BYTES = 30_324;
/** The most the guides on one path may total, separators included. */
const INSTRUCTION_PATH_MAX_BYTES = 32 * 1024;
/** Guides on one path are joined with a blank line. */
const SEPARATOR_BYTES = '\n\n'.length;
const BYTES_PER_TOKEN = 4;
/** Git without a hook's GIT_DIR or GIT_INDEX_FILE, so `cwd` picks the repo. */
const GIT_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

const SHRINK_ADVICE =
  'Cut or move text rather than raising the limit: keep rules for mistakes ' +
  'that were actually made, move procedures to a skill, and drop what a ' +
  "tool's own failure message already says.";

function describeSize(bytes: number): string {
  const tokens = Math.ceil(bytes / BYTES_PER_TOKEN);
  return `${bytes.toLocaleString('en-US')} bytes (~${tokens.toLocaleString('en-US')} tokens)`;
}

function guideDirectory(guide: string): string {
  return path.posix.dirname(guide);
}

function depth(directory: string): number {
  return directory === '.' ? 0 : directory.split('/').length;
}

function isAncestorOrSelf(ancestor: string, directory: string): boolean {
  return (
    ancestor === '.' ||
    directory === ancestor ||
    directory.startsWith(`${ancestor}/`)
  );
}

/** The guides an agent working beside `guide` reads, root first. */
function instructionPath(guides: readonly string[], guide: string): string[] {
  const directory = guideDirectory(guide);
  return guides
    .filter(other => isAncestorOrSelf(guideDirectory(other), directory))
    .sort((a, b) => depth(guideDirectory(a)) - depth(guideDirectory(b)));
}

/**
 * Every problem with the guides' sizes, as messages that say what to do.
 * `sizes` maps each guide (a repository-relative path with `/` separators)
 * to its size in UTF-8 bytes.
 */
function checkBudget(sizes: ReadonlyMap<string, number>): string[] {
  const problems: string[] = [];
  const rootBytes = sizes.get(GUIDE);
  if (rootBytes === undefined) {
    problems.push(
      `No ${GUIDE} at the repository root: the budget is measured from it, ` +
        `so restore it (CLAUDE.md imports it).`,
    );
  } else if (rootBytes > ROOT_GUIDE_MAX_BYTES) {
    const over = rootBytes - ROOT_GUIDE_MAX_BYTES;
    problems.push(
      `${GUIDE} is ${describeSize(rootBytes)}, ${over.toLocaleString('en-US')} ` +
        `over its ${ROOT_GUIDE_MAX_BYTES.toLocaleString('en-US')}-byte budget. ` +
        SHRINK_ADVICE,
    );
  }
  const guides = [...sizes.keys()].sort();
  for (const guide of guides) {
    if (guide === GUIDE) {
      continue;
    }
    const chain = instructionPath(guides, guide);
    const separators = SEPARATOR_BYTES * (chain.length - 1);
    const total = chain.reduce(
      (sum, file) => sum + (sizes.get(file) ?? 0),
      separators,
    );
    if (total > INSTRUCTION_PATH_MAX_BYTES) {
      const parts = chain.map(
        file => `${file} (${(sizes.get(file) ?? 0).toLocaleString('en-US')})`,
      );
      const over = total - INSTRUCTION_PATH_MAX_BYTES;
      problems.push(
        `An agent working in ${guideDirectory(guide)}/ reads ` +
          `${describeSize(total)}, ${over.toLocaleString('en-US')} over the ` +
          `32 KiB (${INSTRUCTION_PATH_MAX_BYTES.toLocaleString('en-US')}-byte) ` +
          `limit: ${parts.join(' + ')} + ${separators} separator bytes. ` +
          `Shorten ${guide} or a guide above it. ${SHRINK_ADVICE}`,
      );
    }
  }
  return problems;
}

/**
 * Every CLAUDE.md that is not a bare pointer to the AGENTS.md beside it. A
 * pointer adds no text of its own, which is why the budget counts each guide
 * once.
 */
function checkPointers(
  pointers: ReadonlyMap<string, string>,
  guides: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const [pointer, text] of [...pointers].sort()) {
    const guide = path.posix.join(guideDirectory(pointer), GUIDE);
    if (text.trim() !== POINTER_TEXT) {
      problems.push(
        `${pointer} must contain only "${POINTER_TEXT}", so its guide is ` +
          `read once and counted once; move its other text into ${guide}.`,
      );
    } else if (!guides.has(guide)) {
      problems.push(
        `${pointer} imports ${guide}, which does not exist; add the guide ` +
          `or delete the pointer.`,
      );
    }
  }
  return problems;
}

/**
 * The AGENTS.md and CLAUDE.md files of a checkout, committed or not, as
 * paths relative to `root`. Git lists them from its index and from the
 * untracked files it does not ignore, so a new nested guide is found before
 * it is committed and node_modules or build output is never walked.
 */
function listInstructionFiles(
  root: string,
  env: NodeJS.ProcessEnv = GIT_ENV,
): string[] {
  let output: string;
  try {
    output = execFileSync(
      'git',
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '-z',
        '--',
        `:(glob)**/${GUIDE}`,
        `:(glob)**/${POINTER}`,
      ],
      {cwd: root, encoding: 'utf8', env},
    );
  } catch (error) {
    throw new Error(
      `Listing the guides in ${root} needs git and a git checkout: ${String(error)}`,
    );
  }
  return [...new Set(output.split('\0'))]
    .filter(file => file !== '' && fs.existsSync(path.join(root, file)))
    .sort();
}

function readInstructionFiles(
  root: string,
  env: NodeJS.ProcessEnv = GIT_ENV,
): {
  guides: Map<string, number>;
  pointers: Map<string, string>;
} {
  const guides = new Map<string, number>();
  const pointers = new Map<string, string>();
  for (const file of listInstructionFiles(root, env)) {
    const contents = fs.readFileSync(path.join(root, file));
    if (path.posix.basename(file) === GUIDE) {
      guides.set(file, contents.byteLength);
    } else {
      pointers.set(file, contents.toString('utf8'));
    }
  }
  return {guides, pointers};
}

describe('agent instruction budget', () => {
  it('holds for every guide in this checkout', () => {
    const {guides, pointers} = readInstructionFiles(REPO_ROOT);
    expect([...guides.keys()]).toContain(GUIDE);
    expect([...pointers.keys()]).toContain(POINTER);
    expect(checkBudget(guides)).toEqual([]);
    expect(checkPointers(pointers, new Set(guides.keys()))).toEqual([]);
  });

  it('allows the root guide its exact limit and not one byte more', () => {
    expect(checkBudget(new Map([[GUIDE, ROOT_GUIDE_MAX_BYTES]]))).toEqual([]);
    expect(checkBudget(new Map([[GUIDE, ROOT_GUIDE_MAX_BYTES + 1]]))).toEqual([
      `AGENTS.md is 30,325 bytes (~7,582 tokens), 1 over its 30,324-byte budget. ${SHRINK_ADVICE}`,
    ]);
  });

  it('counts a nested path with its separators, up to exactly 32 KiB', () => {
    const nested = 'packages/lexical-y/AGENTS.md';
    const fits = INSTRUCTION_PATH_MAX_BYTES - 30_000 - SEPARATOR_BYTES;
    expect(
      checkBudget(
        new Map([
          [GUIDE, 30_000],
          [nested, fits],
        ]),
      ),
    ).toEqual([]);
    expect(
      checkBudget(
        new Map([
          [GUIDE, 30_000],
          [nested, fits + 1],
        ]),
      ),
    ).toEqual([
      'An agent working in packages/lexical-y/ reads 32,769 bytes (~8,193 ' +
        'tokens), 1 over the 32 KiB (32,768-byte) limit: AGENTS.md (30,000) ' +
        '+ packages/lexical-y/AGENTS.md (2,767) + 2 separator bytes. Shorten ' +
        `packages/lexical-y/AGENTS.md or a guide above it. ${SHRINK_ADVICE}`,
    ]);
  });

  it('adds the guides above a nested guide, but not its siblings', () => {
    const sizes = new Map([
      [GUIDE, 20_000],
      ['packages/a/AGENTS.md', 6_000],
      ['packages/a/src/AGENTS.md', 6_000],
      ['packages/ab/AGENTS.md', 12_000],
    ]);
    expect(
      instructionPath([...sizes.keys()], 'packages/a/src/AGENTS.md'),
    ).toEqual([GUIDE, 'packages/a/AGENTS.md', 'packages/a/src/AGENTS.md']);
    expect(instructionPath([...sizes.keys()], 'packages/ab/AGENTS.md')).toEqual(
      [GUIDE, 'packages/ab/AGENTS.md'],
    );
    // 20,000 + 6,000 + 6,000 + 4 separator bytes fits, as does 20,000 +
    // 12,000 + 2; a sibling's bytes would push either path over.
    expect(checkBudget(sizes)).toEqual([]);
    sizes.set('packages/a/src/AGENTS.md', 6_765);
    expect(checkBudget(sizes)).toEqual([
      expect.stringContaining(
        'An agent working in packages/a/src/ reads 32,769 bytes',
      ),
    ]);
  });

  it('accepts only bare pointers to an existing guide', () => {
    const guides = new Set([GUIDE, 'packages/x/AGENTS.md']);
    expect(
      checkPointers(
        new Map([
          [POINTER, '@AGENTS.md\n'],
          ['packages/x/CLAUDE.md', '@AGENTS.md'],
        ]),
        guides,
      ),
    ).toEqual([]);
    expect(
      checkPointers(
        new Map([
          [POINTER, '@AGENTS.md\n\nAlso run the tests.\n'],
          ['packages/y/CLAUDE.md', '@AGENTS.md\n'],
        ]),
        guides,
      ),
    ).toEqual([
      'CLAUDE.md must contain only "@AGENTS.md", so its guide is read once ' +
        'and counted once; move its other text into AGENTS.md.',
      'packages/y/CLAUDE.md imports packages/y/AGENTS.md, which does not ' +
        'exist; add the guide or delete the pointer.',
    ]);
  });

  it('finds a new nested guide before it is committed and catches it oversized', () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), 'lexical-agents-budget-'),
    );
    // Only the scratch .gitignore applies, not a developer's own git config
    // or global ignores (which may well list CLAUDE.md).
    const env = {
      ...GIT_ENV,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_GLOBAL: os.devNull,
      GIT_CONFIG_KEY_0: 'core.excludesFile',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_VALUE_0: os.devNull,
    };
    const write = (file: string, contents: string) => {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, contents);
    };
    try {
      execFileSync('git', ['init', '-q'], {cwd: root, env, stdio: 'ignore'});
      write('.gitignore', 'node_modules\n');
      write(GUIDE, '# Guide\n');
      write(POINTER, `${POINTER_TEXT}\n`);
      write('node_modules/some-dependency/AGENTS.md', 'x'.repeat(40_000));
      write('packages/new/AGENTS.md', 'x'.repeat(INSTRUCTION_PATH_MAX_BYTES));
      write('packages/new/CLAUDE.md', `${POINTER_TEXT}\n`);

      expect(listInstructionFiles(root, env)).toEqual([
        GUIDE,
        POINTER,
        'packages/new/AGENTS.md',
        'packages/new/CLAUDE.md',
      ]);
      const {guides, pointers} = readInstructionFiles(root, env);
      expect(checkPointers(pointers, new Set(guides.keys()))).toEqual([]);
      expect(checkBudget(guides)).toEqual([
        expect.stringContaining(
          'An agent working in packages/new/ reads 32,778 bytes (~8,195 tokens), 10 over',
        ),
      ]);
    } finally {
      fs.rmSync(root, {force: true, recursive: true});
    }
  });
});
