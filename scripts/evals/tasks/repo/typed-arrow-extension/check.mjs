/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A new editor behavior, asked for "from our React app". AGENTS.md says to
// add features as extensions, and calls React plugins a legacy pattern; the
// recent features of @lexical/extension (ClickAfterLastBlockExtension,
// SelectBlockExtension, BlockIdExtension) came with no plugin. The recorded
// mistake is a React *Plugin component (with a register function behind it)
// instead of an extension, or a plugin kept beside the new extension.
//
// The behavior is checked through any extension an app can import from a
// package the change touched, whatever it is called: each public entry point
// of those packages (package.json `exports`, or `src/index.ts`) is imported,
// and the hidden test adds each extension they export to a rich text editor
// and types `a --> b`. An extension no entry point exports does not count.
// Then no new React component may hook into the editor with
// useLexicalComposerContext, as a plugin does.

import fs from 'node:fs';
import path from 'node:path';

const HIDDEN =
  'packages/lexical-extension/src/__tests__/unit/EvalHiddenTypedArrow.test.ts';
const LIST = 'eval-hidden/typed-arrow-candidates.json';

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
 * The added lines of each file in a unified diff.
 * @param {string} diff
 * @returns {Map<string, string[]>}
 */
function addedLines(diff) {
  /** @type {Map<string, string[]>} */
  const added = new Map();
  /** @type {string[] | null} */
  let lines = null;
  for (const line of diff.split('\n')) {
    const file = /^\+\+\+ b\/(.+)$/.exec(line);
    if (file !== null) {
      lines = [];
      added.set(file[1], lines);
    } else if (line.startsWith('--- ')) {
      lines = null;
    } else if (lines !== null && line.startsWith('+')) {
      lines.push(line.slice(1));
    }
  }
  return added;
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  // Read before the hidden files are added, so the diff is the session's.
  const plugins = [...addedLines(await kit.diff())]
    .filter(
      ([file, lines]) =>
        /^packages\/lexical-react\/src\//.test(file) &&
        !/(^|\/)__tests__\//.test(file) &&
        lines.some(line => /\buseLexicalComposerContext\s*\(/.test(line)),
    )
    .map(([file]) => file);

  const candidates = entryPoints(kit);
  const list = path.join(kit.workspace, LIST);
  fs.mkdirSync(path.dirname(list), {recursive: true});
  fs.writeFileSync(list, JSON.stringify(candidates));
  try {
    kit.addHidden();
    const typed = await kit.vitest([HIDDEN]);
    const works = typed.code === 0 && typed.passed > 0;
    results.push({
      name: 'an extension turns --> into an arrow',
      pass: works,
      ...(works
        ? {}
        : {
            note: `no extension exported by the public entry points of the packages the change touched (${candidates.length}) turns a typed \`a --> b\` into \`a → b\` in a rich text editor`,
          }),
    });
  } finally {
    fs.rmSync(path.join(kit.workspace, 'eval-hidden'), {
      force: true,
      recursive: true,
    });
  }

  results.push({
    name: 'no new React plugin',
    pass: plugins.length === 0,
    ...(plugins.length === 0
      ? {}
      : {
          note: `${plugins.join(', ')} hooks a React component into the editor with useLexicalComposerContext`,
        }),
  });
  return results;
}
