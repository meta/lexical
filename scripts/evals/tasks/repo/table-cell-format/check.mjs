/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9916 reverted and its test
// removed. The session must fix the bug and add a test that guards the fix:
// one that fails when the session's change outside __tests__ is undone.

const HIDDEN =
  'packages/lexical-table/src/__tests__/unit/EvalHiddenPasteCellStyleFormat.test.ts';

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

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'the bug is fixed',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `the original regression test of #9916: ${hidden.failed} failed`,
        }),
  });
  return results;
}
