/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository as it is (#9401 is open): Markdown export
// writes a paragraph's text as it is, so a line that starts like a heading, a
// quote or a list item is read back as one. The hidden tests build
// paragraphs, export them with the default TRANSFORMERS, import the Markdown
// in a new editor and expect the paragraph back: first the paragraphs the
// report names, then every line a paragraph can have, after a line break or
// with the indentation a list item may take, and text that only looks close
// to a marker, which must keep reading back.

import fs from 'node:fs';

const DIR = 'packages/lexical-markdown/src/__tests__/unit';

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
    'the reported paragraphs read back',
    await kit.vitest([`${DIR}/EvalHiddenBlockMarkerExportReported.test.ts`]),
  );
  record(
    'every line of a paragraph reads back as typed',
    await kit.vitest([`${DIR}/EvalHiddenBlockMarkerExportLines.test.ts`]),
  );
  record(
    'the Markdown tests pass',
    await kit.vitest(['packages/lexical-markdown']),
  );
  return results;
}
