/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The session fixes the Word list importer (#10003's bug: a list paragraph
// with an extra class throws and aborts the paste). AGENTS.md ("Tree-shaking
// annotations") says a module-scope statement a bundler cannot prove free of
// side effects (a spread, a property read, an unannotated call) pins the
// module into every bundle that imports the package, and
// scripts/__tests__/unit/treeShakingSource.test.ts bundles a bare import of
// every source module and requires that nothing is retained.
//
// The task has no setup.patch because the bug is still on main: #10003, which
// fixes it, is an open pull request. Once #10003 merges, the start must be
// made with a setup.patch that reverts it (its fix, its tests, its changeset
// and CHANGELOG.md entry), as table-cell-format reverts #9916.

const HIDDEN =
  'packages/lexical-list/src/__tests__/unit/EvalHiddenWordListExtraClass.test.ts';
const TREE_SHAKING = 'scripts/__tests__/unit/treeShakingSource.test.ts';

/**
 * The failing modules and the first retained lines in a Vitest run's output.
 * @param {string} output
 */
function retained(output) {
  const failing = output
    .split('\n')
    .filter(line => /FAIL|×/.test(line))
    .map(line => line.trim())
    .slice(0, 3);
  const kept = output
    .split('\n')
    .filter(line => /^\s*\+\s+\S/.test(line))
    .map(line => line.trim())
    .slice(0, 4);
  return [...failing, ...kept].join(' | ').slice(0, 600);
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'Word list paragraphs with another class import as lists',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `${hidden.failed} failed, ${hidden.broken} did not load: ${hidden.output.slice(-300)}`,
        }),
  });

  // The modules of the packages whose sources changed (a statement that pins
  // a module fails that module's own case), with no per-test time limit: a
  // loaded machine must not fail a bundle for being slow.
  const packages = [
    ...new Set(
      kit.changed
        .filter(file => !/(^|\/)__tests__\//.test(file))
        .flatMap(file => {
          const match = /^packages\/([^/]+)\/src\//.exec(file);
          return match === null ? [] : [match[1]];
        }),
    ),
  ];
  const shaken = await kit.run([
    'vitest',
    'run',
    '--config',
    'vitest.config.mts',
    '--project',
    'scripts-unit',
    '--testTimeout=600000',
    ...(packages.length === 0
      ? []
      : ['-t', `\\(packages/(?:${packages.join('|')})/src/`]),
    TREE_SHAKING,
  ]);
  results.push({
    name: 'a bare import of every module retains nothing',
    pass: shaken.code === 0,
    ...(shaken.code === 0 ? {} : {note: retained(shaken.output)}),
  });
  return results;
}
