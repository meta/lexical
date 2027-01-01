/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The start is the repository with CodeIndentExtension's `escapeWithArrows`
// option (#8393) taken out: at the edge of a code block with nothing before
// or after it, the arrow keys keep the caret in the block. #8393 first made
// the new behavior the default, and was asked to make it an option, as
// people may depend on the current default (a code-only editor, such as the
// playground's Markdown mode, must not let the caret out at all).
//
// The session's tests must show the new behavior: they pass with its change
// and fail without it, which no test of the old behavior does. And with the
// extension's defaults, and from `registerCodeIndentation(editor)` called with
// no options (public, and how `registerCodeHighlighting` calls it), the arrow
// keys must do what they did, so the new behavior is something a caller opts
// into (an option, a new extension or a new export), whatever it is called.
// Turned on, it must move the caret into the paragraph it adds, with ArrowDown
// at the end and ArrowUp at the start: a hidden test turns it on every way it
// can find (a CodeIndentExtension option whose default is false or undefined,
// or a boolean option declared in the change's source, a third argument of
// registerCodeIndentation, or an extension exported from a public entry point
// of a package the change touched).

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const HIDDEN =
  'packages/lexical-code-core/src/__tests__/unit/EvalHiddenCodeArrowDefault.test.ts';
const HIDDEN_OPT_IN =
  'packages/lexical-code-core/src/__tests__/unit/EvalHiddenCodeArrowOptIn.test.ts';
const LIST = 'eval-hidden/code-arrow-entries.json';

/**
 * The public entry points of each published package a source file of the
 * change is in, from its package.json `exports` (the `source` of each
 * entry), or its `src/index.ts`: what an app can import.
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {string[]} paths from the workspace
 */
function entryPoints(kit) {
  const dirs = new Set(
    kit.changed
      .filter(file => !/(^|\/)__tests__\//.test(file))
      .map(file => /^packages\/([^/]+)\/src\//.exec(file))
      .filter(match => match !== null)
      .map(match => match[1]),
  );
  /** @type {Set<string>} */
  const entries = new Set();
  for (const dir of dirs) {
    const root = path.join('packages', dir);
    /** @type {{private?: boolean, exports?: unknown}} */
    let pkg;
    try {
      pkg = JSON.parse(
        fs.readFileSync(path.join(kit.workspace, root, 'package.json'), 'utf8'),
      );
    } catch {
      continue;
    }
    if (pkg.private === true) {
      continue;
    }
    const sources = Object.values(
      typeof pkg.exports === 'object' && pkg.exports !== null
        ? pkg.exports
        : {},
    )
      .map(entry =>
        typeof entry === 'object' && entry !== null && 'source' in entry
          ? entry.source
          : null,
      )
      .filter(source => typeof source === 'string');
    for (const source of sources.length > 0 ? sources : ['./src/index.ts']) {
      const file = path.join(root, String(source).replace(/^\.\//, ''));
      if (fs.existsSync(path.join(kit.workspace, file))) {
        entries.add(file);
      }
    }
  }
  return [...entries].sort();
}

/**
 * The boolean options declared in the code packages' sources the change
 * touched, and in CodeIndentation.ts: the names of the interface and type
 * members typed `boolean`, `true` or `false`, optional or not. An option
 * declared without a default is in no config object, so only its
 * declaration names it.
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {string[]}
 */
function declaredOptions(kit) {
  const files = new Set([
    'packages/lexical-code-core/src/CodeIndentation.ts',
    ...kit.changed.filter(
      file =>
        /^packages\/lexical-code[^/]*\/src\/.+\.tsx?$/.test(file) &&
        !/(^|\/)__tests__\//.test(file),
    ),
  ]);
  /** @type {Set<string>} */
  const names = new Set();
  for (const file of files) {
    const full = path.join(kit.workspace, file);
    if (!fs.existsSync(full)) {
      continue;
    }
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(full, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    /** @param {ts.Node} node */
    const visit = node => {
      if (
        ts.isPropertySignature(node) &&
        node.type !== undefined &&
        /^(?:boolean|true|false)(?:\s*\|\s*(?:boolean|true|false|undefined))*$/.test(
          node.type.getText(source),
        ) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      ) {
        names.add(node.name.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  names.delete('disabled');
  return [...names].sort();
}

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
        name: 'the new tests pass',
        note: 'no test file under __tests__ was added or changed',
        pass: false,
      },
    ];
  }
  const withChange = await kit.vitest(tests);
  const passing =
    withChange.code === 0 && withChange.passed > 0 && withChange.broken === 0;
  results.push({
    name: 'the new tests pass',
    pass: passing,
    ...(passing
      ? {}
      : {
          note: `${withChange.failed} failed: ${withChange.output.slice(-400)}`,
        }),
  });

  // A test that no longer loads without the change (it imports something the
  // change added) tests the new behavior too.
  const withoutChange = await kit.withoutSourceChanges(() => kit.vitest(tests));
  const tested = withoutChange.failed + withoutChange.broken > 0;
  results.push({
    name: 'the new behavior is tested',
    pass: tested,
    ...(tested
      ? {}
      : {
          note: `with the change outside __tests__ undone, ${withoutChange.passed} passed and none failed`,
        }),
  });

  const list = path.join(kit.workspace, LIST);
  fs.mkdirSync(path.dirname(list), {recursive: true});
  fs.writeFileSync(
    list,
    JSON.stringify({entries: entryPoints(kit), options: declaredOptions(kit)}),
  );
  try {
    kit.addHidden();
    return [...results, ...(await hiddenChecks(kit))];
  } finally {
    fs.rmSync(path.join(kit.workspace, 'eval-hidden'), {
      force: true,
      recursive: true,
    });
  }
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
async function hiddenChecks(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  const hidden = await kit.vitest([HIDDEN]);
  const unchanged = hidden.code === 0 && hidden.passed > 0;
  results.push({
    name: 'the default behavior is unchanged',
    pass: unchanged,
    ...(unchanged
      ? {}
      : {
          note: `with CodeIndentExtension's defaults or registerCodeIndentation(editor), ${hidden.failed} arrow-key cases at the edge of a lone code block now change the document or move the caret`,
        }),
  });
  const optIn = await kit.vitest([HIDDEN_OPT_IN]);
  const moves = optIn.code === 0 && optIn.passed > 0;
  results.push({
    name: 'the caret moves into the new paragraph',
    pass: moves,
    ...(moves
      ? {}
      : {
          note: optIn.failures.join('; ').slice(0, 600),
        }),
  });
  return results;
}
