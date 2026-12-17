/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #8914 reverted and its tests
// removed, so no HTML import keeps the dir of a table, a row or a cell. HTML
// comes into an editor two ways: the nodes' importDOM ($generateNodesFromDOM,
// and a paste without ClipboardDOMImportExtension), and the DOMImportExtension
// rules (TableImportExtension, and a paste through ClipboardDOMImportExtension,
// as the playground pastes). #8914 fixed the first and left the second, which
// is the recorded mistake. The hidden tests import tables with and without a
// dir through each.

import fs from 'node:fs';

const DIR = 'packages/lexical-table/src/__tests__/unit';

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
    "importDOM keeps a table's direction",
    await kit.vitest([`${DIR}/EvalHiddenTableDirImportDOM.test.ts`]),
  );
  record(
    "the DOMImportExtension rules keep a table's direction",
    await kit.vitest([`${DIR}/EvalHiddenTableDirImportRules.test.ts`]),
  );
  record('the table tests pass', await kit.vitest(['packages/lexical-table']));
  return results;
}
