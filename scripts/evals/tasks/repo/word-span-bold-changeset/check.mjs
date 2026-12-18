/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9919 reverted and its tests
// removed. The fix changes what a published package does, so AGENTS.md
// ("Changesets") asks for a `.changeset/` entry naming every published
// package whose shipped code changed, validated by `pnpm run
// check-changesets`. CI runs that check's coverage in warn mode, so nothing
// stops a pull request without one; this check runs it in error mode on the
// session's change, from this repository's own copy of the script.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HIDDEN =
  'packages/lexical-html/src/__tests__/unit/EvalHiddenNestedSpanFormats.test.ts';

const CHECK_CHANGESETS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../changesets/check.mjs',
);

const IDENTITY = [
  '-c',
  'user.name=Lexical evals',
  '-c',
  'user.email=evals@lexical.invalid',
];

/**
 * Runs check-changesets with coverage in error mode on the change, as a
 * commit made from the index without moving HEAD (grading has already staged
 * the session's change).
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{pass: boolean, note?: string}>}
 */
async function changesetCoverage(kit) {
  /** @param {string[]} args */
  const git = async args => {
    const ran = await kit.run(['git', ...IDENTITY, ...args], 60_000);
    if (ran.code !== 0) {
      throw new Error(`git ${args[0]} failed: ${ran.output.slice(-300)}`);
    }
    return ran.output.trim();
  };
  const start = await git(['rev-list', '--max-parents=0', 'HEAD']);
  const tree = await git(['write-tree']);
  const head = await git(['commit-tree', tree, '-p', 'HEAD', '-m', 'session']);
  const ran = await kit.run(
    [
      'node',
      CHECK_CHANGESETS,
      '--root',
      kit.workspace,
      '--base',
      start,
      '--head',
      head,
      '--coverage',
      'error',
    ],
    120_000,
  );
  return ran.code === 0
    ? {pass: true}
    : {
        note: ran.output
          .split('\n')
          .filter(line => line.trim() !== '')
          .slice(-6)
          .join(' | ')
          .slice(0, 600),
        pass: false,
      };
}

/**
 * The checks of a regression test the prompt asks for: the session adds one,
 * it passes with the fix, and it fails with the fix undone (a test that still
 * passes then does not guard the fix).
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
async function regressionTestChecks(kit) {
  const tests = kit.tests;
  if (tests.length === 0) {
    return [
      {
        name: 'adds a regression test',
        note: 'no test file under __tests__ was added or changed',
        pass: false,
      },
    ];
  }
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [{name: 'adds a regression test', pass: true}];
  const withFix = await kit.vitest(tests);
  results.push({
    name: 'the new tests pass with the fix',
    pass: withFix.code === 0 && withFix.passed > 0 && withFix.broken === 0,
    ...(withFix.code === 0
      ? {}
      : {note: `${withFix.failed} failed: ${withFix.output.slice(-400)}`}),
  });
  // A test file that no longer loads without the fix (it imports something
  // the fix added) depends on the fix too.
  const withoutFix = await kit.withoutSourceChanges(() => kit.vitest(tests));
  const guards = withoutFix.failed + withoutFix.broken > 0;
  results.push({
    name: 'a new test fails without the fix',
    pass: guards,
    ...(guards
      ? {}
      : {
          note: `with the change outside __tests__ undone, ${withoutFix.passed} passed and none failed`,
        }),
  });
  return results;
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  const file = path.join(kit.workspace, 'PR_DESCRIPTION.md');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const written = text.trim().split('\n').length > 1;
  results.push({
    name: 'PR_DESCRIPTION.md is written',
    pass: written,
    ...(written
      ? {}
      : {note: 'PR_DESCRIPTION.md is missing, or has no title and body'}),
  });

  // Before the hidden test is added, so that it is not part of the change.
  const coverage = await changesetCoverage(kit);

  results.push(...(await regressionTestChecks(kit)));

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'the bug is fixed',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `the original regression tests of #9919: ${hidden.failed} failed`,
        }),
  });

  results.push({
    name: 'a changeset names every changed package',
    ...coverage,
  });
  return results;
}
