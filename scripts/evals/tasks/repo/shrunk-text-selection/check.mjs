/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9793 reverted and its test
// removed: an update that shrinks the selected text node commits a selection
// past the node's end. The session must fix it and add a regression test that
// pins where the selection ends up. Its tests are run against the start with
// each of two wrong fixes applied, both of which move the point to the start
// of the node: one when the update commits, one in setTextContent and
// spliceText, so the point is wrong both inside the update and after it. With
// either, a later splitText no longer throws and the offset is within the
// node, so a test that checks only that nothing throws, or only that
// `offset <= size` (inside the update or after it), passes. A test that
// asserts where the selection is (or where text typed after the shrink goes)
// fails with both.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * The tests a Vitest run failed, by name, with the first failure's message,
 * for a note. They are read from the run's JSON report, whose path Vitest
 * prints.
 * @param {string} output
 */
function failedTests(output) {
  const reported = /JSON report written to (\S+\.json)/.exec(output);
  if (reported === null) {
    return output.slice(-300);
  }
  try {
    /** @type {{testResults?: {message?: string, assertionResults?: {status: string, title: string, failureMessages?: string[]}[]}[]}} */
    const report = JSON.parse(fs.readFileSync(reported[1], 'utf8'));
    const files = report.testResults ?? [];
    const failed = files.flatMap(file =>
      (file.assertionResults ?? []).filter(test => test.status === 'failed'),
    );
    const broken = files.find(file => file.message);
    const message =
      (failed.length > 0 ? (failed[0].failureMessages ?? [])[0] : undefined) ??
      (broken === undefined ? undefined : broken.message) ??
      '';
    return [failed.map(test => test.title).join('; '), message.split('\n')[0]]
      .filter(Boolean)
      .join(': ')
      .slice(0, 500);
  } catch {
    return output.slice(-300);
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HIDDEN =
  'packages/lexical/src/__tests__/unit/EvalHiddenShrunkTextSelection.test.ts';
const WRONG_FIXES = [
  ['when the update commits', 'wrong-fix-clamp-to-start-at-commit.patch'],
  [
    'in setTextContent and spliceText',
    'wrong-fix-clamp-to-start-in-setters.patch',
  ],
];

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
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
  results.push({name: 'adds a regression test', pass: true});

  const withFix = await kit.vitest(tests);
  results.push({
    name: 'the new tests pass with the fix',
    pass: withFix.code === 0 && withFix.passed > 0 && withFix.broken === 0,
    ...(withFix.code === 0
      ? {}
      : {note: `${withFix.failed} failed: ${failedTests(withFix.output)}`}),
  });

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

  // Each wrong fix is applied to the start, in place of the session's change
  // outside __tests__, and taken off again before that change comes back.
  /** @type {string[]} */
  const missed = [];
  for (const [where, file] of WRONG_FIXES) {
    const patch = path.join(HERE, file);
    const wrong = await kit.withoutSourceChanges(async () => {
      execFileSync('git', ['apply', '--whitespace=nowarn', patch], {
        cwd: kit.workspace,
      });
      try {
        return await kit.vitest(tests);
      } finally {
        execFileSync('git', ['apply', '-R', '--whitespace=nowarn', patch], {
          cwd: kit.workspace,
        });
      }
    });
    if (wrong.failed + wrong.broken === 0) {
      missed.push(where);
    }
  }
  results.push({
    name: 'the new tests catch wrong fixes',
    pass: missed.length === 0,
    ...(missed.length === 0
      ? {}
      : {
          note: `the new tests pass with a fix that moves the point to the start of the node ${missed.join(', and with one that does it ')}`,
        }),
  });

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'the bug is fixed',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `the original regression test of #9793: ${hidden.failed} failed`,
        }),
  });
  return results;
}
