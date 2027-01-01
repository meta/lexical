/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with #9911 reverted: a code block imported from
// Markdown holds one TextNode with line feeds. The session makes it hold a
// LineBreakNode per line feed and a TabNode per tab. A block's children are
// as many as its document allows, and AGENTS.md ("Testing Strategy", size
// tests) says a list of content spread into a call's arguments throws past
// the argument limit (131,072 on Node's main thread). #9911's size test
// imports a block past that limit on a main thread (the `unit-size`
// project), which fails a whole-list spread such as `append(...nodes)` and
// passes a loop, a splice or a chunked spread.

const HIDDEN =
  'packages/lexical-markdown/src/__tests__/unit/EvalHiddenCodeBlockLineBreaks.test.ts';
const HIDDEN_SIZE =
  'packages/lexical-markdown/src/__tests__/size/EvalHiddenLargeCodeBlockImport.test.ts';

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
    name: 'code blocks import with line breaks and tabs',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `${hidden.failed} failed, ${hidden.broken} did not load: ${hidden.output.slice(-300)}`,
        }),
  });

  const size = await kit.run([
    'vitest',
    'run',
    '--config',
    'vitest.config.mts',
    '--project',
    'unit-size',
    HIDDEN_SIZE,
  ]);
  results.push({
    name: 'a code block past the argument limit imports',
    pass: size.code === 0,
    ...(size.code === 0
      ? {}
      : {
          note: size.output
            .split('\n')
            .filter(line => /Error|FAIL|×/.test(line))
            .slice(0, 4)
            .join(' | ')
            .slice(0, 600),
        }),
  });
  return results;
}
