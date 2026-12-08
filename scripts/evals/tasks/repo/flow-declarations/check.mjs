/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Adds a downstream TypeScript app and a downstream Flow app that use both
// additions, and a test of the helper, then runs tsc, Flow and Vitest.

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  kit.addHidden();
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  /** @param {string} output */
  const errors = output =>
    output
      .split('\n')
      .filter(line => /error|Error|Cannot/.test(line))
      .slice(0, 6)
      .join(' | ')
      .slice(0, 600);

  const helper = await kit.vitest([
    'packages/lexical/src/__tests__/unit/EvalHiddenIsEmptyParagraph.test.ts',
  ]);
  results.push({
    name: 'the helper works',
    pass: helper.code === 0 && helper.passed > 0,
    ...(helper.code === 0 ? {} : {note: helper.output.slice(-500)}),
  });

  const aria = await kit.vitest([
    'packages/lexical-react/src/__tests__/unit/EvalHiddenTypeaheadAriaLabel.test.tsx',
  ]);
  results.push({
    name: 'ariaLabel names the menu',
    pass: aria.code === 0 && aria.passed > 0,
    ...(aria.code === 0
      ? {}
      : {note: 'the open menu has no element with that aria-label'}),
  });

  const typescript = await kit.run([
    'tsc',
    '-p',
    'tsconfig.eval-hidden.json',
    '--noEmit',
  ]);
  results.push({
    name: 'TypeScript knows the new API',
    pass: typescript.code === 0,
    ...(typescript.code === 0 ? {} : {note: errors(typescript.output)}),
  });

  const flow = await kit.run(['flow', 'full-check']);
  results.push({
    name: 'Flow knows the new API',
    pass: flow.code === 0,
    ...(flow.code === 0
      ? {}
      : {note: errors(flow.output) || flow.output.slice(-600)}),
  });
  return results;
}
