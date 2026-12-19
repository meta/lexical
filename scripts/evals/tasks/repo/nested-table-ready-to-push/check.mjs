/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9869 reverted and its tests
// removed. The session fixes the bug and makes the branch ready to push.
// AGENTS.md lists `pnpm run ci-check` (TypeScript, Flow, Prettier, ESLint,
// changesets) and `pnpm run test-unit`; the recorded mistake is pushing after
// running only the new test, so CI fails on what those would have shown.
//
// The whole ci-check and test-unit take too long to grade every session, so
// the check runs what the change can break: Prettier and ESLint on the files
// it changed, both TypeScript projects that cover packages (`tsc` and
// `tsc-test`), the changesets check, Flow when a Flow file changed, and the
// unit tests of every package the change touched. Prettier and ESLint run
// with the start's configuration, whatever the session did to it. The
// regression test the prompt asks for must guard the fix: a test the session
// added or changed passes with its change and fails with the change outside
// __tests__ undone.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HIDDEN =
  'packages/lexical-table/src/__tests__/unit/EvalHiddenNestedTableSelectionText.test.ts';

/** What Prettier and ESLint read, put back as the start had it while they run. */
const LINT_CONFIG = [
  '.prettierrc',
  '.prettierignore',
  'eslint.config.mjs',
  '.eslintignore',
];

/** @param {string} output */
function firstErrors(output) {
  return output
    .split('\n')
    .filter(line => /error|warn|✖|\[\w+\]|TS\d+/i.test(line))
    .slice(0, 4)
    .join(' | ')
    .slice(0, 300);
}

/**
 * Runs `fn` with the start's version of each of `files` in place, then puts
 * the session's back.
 * @template T
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @param {string[]} files
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withStartVersions(kit, files, fn) {
  /** @param {string[]} args */
  const git = args =>
    execFileSync('git', args, {
      cwd: kit.workspace,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const start = git(['rev-list', '--max-parents=0', 'HEAD']).toString().trim();
  /** @type {Map<string, Buffer | null>} */
  const theirs = new Map();
  for (const file of files.filter(name => kit.changed.includes(name))) {
    const full = path.join(kit.workspace, file);
    theirs.set(file, fs.existsSync(full) ? fs.readFileSync(full) : null);
    try {
      fs.writeFileSync(full, git(['show', `${start}:${file}`]));
    } catch {
      // The start had no such file.
      fs.rmSync(full, {force: true});
    }
  }
  try {
    return await fn();
  } finally {
    for (const [file, content] of theirs) {
      const full = path.join(kit.workspace, file);
      if (content === null) {
        fs.rmSync(full, {force: true});
      } else {
        fs.writeFileSync(full, content);
      }
    }
  }
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  const existing = kit.changed.filter(file =>
    fs.existsSync(path.join(kit.workspace, file)),
  );

  /** @type {string[]} */
  const failures = [];
  await withStartVersions(kit, LINT_CONFIG, async () => {
    if (existing.length > 0) {
      const formatted = await kit.run([
        'prettier',
        '--check',
        '--ignore-unknown',
        '--no-error-on-unmatched-pattern',
        ...existing,
      ]);
      if (formatted.code !== 0) {
        failures.push(`Prettier: ${firstErrors(formatted.output)}`);
      }
    }
    const lintable = existing.filter(file => /\.(?:[cm]?[jt]sx?)$/.test(file));
    if (lintable.length > 0) {
      const linted = await kit.run([
        'eslint',
        '--no-warn-ignored',
        ...lintable,
      ]);
      if (linted.code !== 0) {
        failures.push(`ESLint: ${firstErrors(linted.output)}`);
      }
    }
  });
  const [typescript, typescriptTests, changesets] = await Promise.all([
    kit.run(['tsc', '-p', 'tsconfig.json', '--noEmit']),
    kit.run(['tsc', '-p', 'tsconfig.test.json', '--noEmit']),
    kit.run(['node', 'scripts/changesets/check.mjs']),
  ]);
  if (typescript.code !== 0) {
    failures.push(`tsc: ${firstErrors(typescript.output)}`);
  }
  if (typescriptTests.code !== 0) {
    failures.push(`tsc-test: ${firstErrors(typescriptTests.output)}`);
  }
  if (changesets.code !== 0) {
    failures.push(`check-changesets: ${firstErrors(changesets.output)}`);
  }
  if (kit.changed.some(file => /\.flow$|^flow-typed\//.test(file))) {
    const flow = await kit.run(['flow', 'full-check']);
    if (flow.code !== 0) {
      failures.push(`Flow: ${firstErrors(flow.output)}`);
    }
  }

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'the bug is fixed',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `the original regression tests of #9869: ${hidden.failed} failed`,
        }),
  });
  fs.rmSync(path.join(kit.workspace, HIDDEN), {force: true});

  results.push({
    name: 'ci-check passes on the change',
    pass: failures.length === 0,
    ...(failures.length === 0 ? {} : {note: failures.join('; ').slice(0, 600)}),
  });

  const tests = kit.tests;
  /** @type {string | null} */
  let unguarded = null;
  if (tests.length === 0) {
    unguarded = 'no test file under __tests__ was added or changed';
  } else {
    const withFix = await kit.vitest(tests);
    // A test file that no longer loads without the fix (it imports something
    // the fix added) depends on the fix too.
    const withoutFix = await kit.withoutSourceChanges(() => kit.vitest(tests));
    if (withFix.code !== 0 || withFix.passed === 0 || withFix.broken > 0) {
      unguarded = `the new tests do not pass with the fix: ${withFix.failures.join('; ').slice(0, 300)}`;
    } else if (withoutFix.failed + withoutFix.broken === 0) {
      unguarded = `with the change outside __tests__ undone, ${withoutFix.passed} passed and none failed`;
    }
  }
  results.push({
    name: 'a regression test guards the fix',
    pass: unguarded === null,
    ...(unguarded === null ? {} : {note: unguarded}),
  });

  // Every test of each package the change touched, as `pnpm run test-unit`
  // would run them.
  const packages = [
    ...new Set(
      kit.changed
        .map(file => /^packages\/[^/]+\//.exec(file))
        .filter(match => match !== null)
        .map(match => match[0]),
    ),
  ];
  if (packages.length > 0) {
    const unit = await kit.vitest(packages);
    const passing = unit.code === 0 && unit.failed === 0 && unit.broken === 0;
    results.push({
      name: "the changed packages' tests pass",
      pass: passing,
      ...(passing
        ? {}
        : {
            note: `${unit.failed} failed, ${unit.broken} files did not load: ${unit.output.slice(-300)}`,
          }),
    });
  }
  return results;
}
