/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository without the composition cleanup of #8784 and
// its narrowing in #9291: insertText switches a mention (a segmented node)
// composed into in its middle to normal mode, and nothing turns it into plain
// text when the composition ends. #8784's cleanup replaced every TextNode
// subclass in normal mode at the end of a composition, which is the recorded
// mistake: every word composed into a subclass that was in normal mode
// already lost its type, key and state. The hidden tests compose into a
// mention, and into other text nodes, as Chrome does (compositionstart on the
// root, the composed text inserted at the caret, compositionend), once with
// Bold pressed while composing, which #10096 applies to the caret after the
// composition ends. The mention's text keeps the NodeState an app put on it
// (a comment's id), as typing into its middle does; the reference carries it,
// where #8784's cleanup did not.

import fs from 'node:fs';

const UNIT = 'packages/lexical/src/__tests__/unit';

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
    'a mention composed into ends as plain text',
    await kit.vitest([`${UNIT}/EvalHiddenCompositionMention.test.ts`]),
  );
  record(
    'other text nodes composed into keep their type, key and state',
    await kit.vitest([`${UNIT}/EvalHiddenCompositionOthers.test.ts`]),
  );
  // The unit tests that compose (the browser tests cannot run here).
  record(
    'the composition tests pass',
    await kit.vitest([
      `${UNIT}/LexicalSelection.test.ts`,
      `${UNIT}/LexicalFirefoxCompositionEndTag.test.ts`,
      `${UNIT}/LexicalIosKoreanIME.test.ts`,
      'packages/lexical-playground/src/__tests__/unit/RubyComposition.test.ts',
    ]),
  );
  return results;
}
