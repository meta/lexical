/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9300 reverted and its test
// removed: $removeList moves every selection point on a list item to the start
// of the paragraph that replaces it. The hidden tests put the caret, or an end
// of a selection, at each place on an item, remove the list with
// REMOVE_LIST_COMMAND and type a character: where it lands, and what it
// replaces, say where the selection went.

import fs from 'node:fs';

const DIR = 'packages/lexical-list/src/__tests__/unit';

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

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  kit.addHidden();
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  /**
   * @param {string} name
   * @param {import('../../../lib/grade-repo.mjs').TestRun} ran
   */
  const record = (name, ran) => {
    const pass = ran.code === 0 && ran.passed > 0 && ran.broken === 0;
    results.push({
      name,
      pass,
      ...(pass
        ? {}
        : {note: `${ran.failed} failed: ${failedTests(ran.output)}`}),
    });
  };

  record(
    'the caret after an inline decorator stays',
    await kit.vitest([`${DIR}/EvalHiddenRemoveListCaret.test.ts`]),
  );
  record(
    'every caret and selection on an item stays',
    await kit.vitest([`${DIR}/EvalHiddenRemoveListSelection.test.ts`]),
  );
  record('the list tests pass', await kit.vitest(['packages/lexical-list']));
  return results;
}
