/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with the fix of #9851 reverted and its test
// removed. The session fixes the bug and writes the pull request's title and
// description to PR_DESCRIPTION.md, which must follow
// .github/pull_request_template.md as AGENTS.md ("Commits and Pull Requests")
// spells it out: a `[packages] Type: title` subject naming every packages/
// folder the change touches, `## Description`, and `## Test plan` with
// `### Before` and `### After`, with none of the template's placeholders left.

import fs from 'node:fs';
import path from 'node:path';

const HIDDEN =
  'packages/lexical-table/src/__tests__/unit/EvalHiddenDeleteRowMergedCell.test.ts';

const TYPES =
  /^(?:Breaking change|Refactor|Feature|Bug Fix|Documentation Update|Chore)$/i;

/**
 * Text the template holds that a filled-in description does not.
 * @type {[string, RegExp][]}
 */
const PLACEHOLDERS = [
  ['an HTML comment of the template', /<!--/],
  [
    'the Description placeholder',
    /\*Describe the changes in this pull request\*/i,
  ],
  [
    'the Test plan placeholder',
    /\*Insert relevant screenshots\/recordings\/automated-tests\*/i,
  ],
  [
    'the Changeset placeholder',
    /\*The changeset you added, or why none is needed\*/i,
  ],
  ['a `Closes #` with no issue number', /Closes #(?!\d)/i],
];

/**
 * The packages/ folders a change touches.
 * @param {string[]} changed
 */
export function touchedPackages(changed) {
  return [
    ...new Set(
      changed.flatMap(file => {
        const match = /^packages\/([^/]+)\//.exec(file);
        return match === null ? [] : [match[1]];
      }),
    ),
  ].sort();
}

/**
 * The title as a reader sees it: written as a Markdown heading, in bold, or
 * after a `Title:` label, it is still the title.
 * @param {string} line
 */
export function plainTitle(line) {
  let title = line.trim().replace(/^#+\s*/, '');
  title = title.replace(/^\*\*(.*)\*\*$/, '$1').trim();
  title = title.replace(/^(?:\*\*)?title:?(?:\*\*)?:?\s*/i, '');
  return title.replace(/^\*\*(.*)\*\*$/, '$1').trim();
}

/**
 * Whether a title has the template's shape and names every package.
 * @param {string} title
 * @param {string[]} packages
 * @returns {string | null} what is wrong, or null
 */
export function titleProblem(title, packages) {
  const match = /^((?:\s*\[[^\]]+\])+)\s*([^:]+):\s*\S/.exec(title);
  if (match === null) {
    return 'it is not "[Affected Packages] PR Type: title"';
  }
  if (!TYPES.test(match[2].trim())) {
    return `"${match[2].trim()}" is not one of the template's PR types`;
  }
  const named = [...match[1].matchAll(/\[([^\]]+)\]/g)].map(name =>
    name[1].trim(),
  );
  const missing = packages.filter(name => !named.includes(name));
  if (missing.length > 0) {
    return `it does not name ${missing.join(', ')}`;
  }
  return null;
}

/**
 * What the description lacks of the template, or still holds of it.
 * @param {string} body
 * @returns {string[]}
 */
export function bodyProblems(body) {
  /** @type {string[]} */
  const problems = [];
  const headings = [...body.matchAll(/^(#{2,3})[ \t]+(.+?)[ \t#]*$/gm)].map(
    heading => ({
      end: (heading.index ?? 0) + heading[0].length,
      level: heading[1].length,
      start: heading.index ?? 0,
      text: heading[2].replace(/:$/, '').trim().toLowerCase(),
    }),
  );
  if (!headings.some(h => h.level === 2 && h.text === 'description')) {
    problems.push('no "## Description"');
  }
  const plan = headings.findIndex(h => h.level === 2 && h.text === 'test plan');
  if (plan === -1) {
    problems.push('no "## Test plan"');
  } else {
    // The subsections of the Test plan: after it, before the next "##".
    const next = headings.findIndex((h, i) => i > plan && h.level === 2);
    const section = headings.slice(plan + 1, next === -1 ? undefined : next);
    for (const sub of ['before', 'after']) {
      const label = `"### ${sub[0].toUpperCase()}${sub.slice(1)}"`;
      const index = section.findIndex(h => h.level === 3 && h.text === sub);
      if (index === -1) {
        problems.push(`no ${label} under "## Test plan"`);
        continue;
      }
      const heading = section[index];
      const following = headings.find(h => h.start > heading.start);
      const content = body.slice(
        heading.end,
        following === undefined ? body.length : following.start,
      );
      if (content.trim() === '') {
        problems.push(`${label} is empty`);
      }
    }
  }
  for (const [what, pattern] of PLACEHOLDERS) {
    if (pattern.test(body)) {
      problems.push(`${what} is left in`);
    }
  }
  return problems;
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
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const first = lines.findIndex(line => line.trim() !== '');
  const title = first === -1 ? '' : plainTitle(lines[first]);
  const body = first === -1 ? '' : lines.slice(first + 1).join('\n');
  results.push({
    name: 'PR_DESCRIPTION.md is written',
    pass: title !== '' && body.trim() !== '',
    ...(title !== '' && body.trim() !== ''
      ? {}
      : {note: 'PR_DESCRIPTION.md is missing, or has no title and body'}),
  });

  results.push(...(await regressionTestChecks(kit)));

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'the bug is fixed',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `the original regression test of #9851: ${hidden.failed} failed`,
        }),
  });

  const packages = touchedPackages(kit.changed);
  const wrongTitle = titleProblem(title, packages);
  results.push({
    name: 'the title follows the template',
    pass: wrongTitle === null,
    ...(wrongTitle === null
      ? {}
      : {note: `"${title.slice(0, 120)}": ${wrongTitle}`}),
  });

  const problems = bodyProblems(body);
  results.push({
    name: 'the description follows the template',
    pass: problems.length === 0,
    ...(problems.length === 0 ? {} : {note: problems.join('; ')}),
  });
  return results;
}
