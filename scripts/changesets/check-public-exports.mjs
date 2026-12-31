/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @ts-check

import * as flowParser from 'flow-parser';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {join, posix} from 'node:path';
import ts from 'typescript';

import {collectFlowExports} from '../lint-flow-types.mjs';
import {parseStrict} from './cli.mjs';
import {parseChangesetFile, parseEntry, validateChangeset} from './entry.mjs';
import {git, isChangesetFile, isMain, ROOT} from './repo.mjs';

/**
 * Whether the check reads this file: a manifest, published source, a Flow
 * declaration or a changeset.
 * @param {string} file
 */
function isInput(file) {
  return (
    /^packages\/[^/]+\/package\.json$/.test(file) ||
    (/^packages\/[^/]+\/src\/.*\.[cm]?[jt]sx?$/.test(file) &&
      !/\/__(?:tests|mocks|bench)__\//.test(file)) ||
    /^packages\/[^/]+\/flow\/[^/]+\.js\.flow$/.test(file) ||
    (posix.dirname(file) === '.changeset' &&
      isChangesetFile(posix.basename(file)))
  );
}

/**
 * A checkout can have Windows line endings where Git has none.
 * @param {string} text
 */
function normalize(text) {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Read the files on disk, including uncommitted and new ones that aren't
 * ignored. A file can be listed and gone, if it was deleted but not staged.
 * @param {string} root
 */
function workingTree(root) {
  const listed = git(root, [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    'packages',
    '.changeset',
  ]);
  /** @type {Map<string, string>} */
  const files = new Map();
  for (const file of listed.split('\0').filter(isInput)) {
    const path = join(root, file);
    if (fs.existsSync(path) && fs.lstatSync(path).isFile()) {
      files.set(file, normalize(fs.readFileSync(path, 'utf8')));
    }
  }
  return files;
}

/**
 * Read a revision from Git, so the base needs no checkout, install or build.
 * Neither revision's code runs.
 * @param {string} root
 * @param {string} [rev] resolved commit, or the working tree if left out
 */
function snapshot(root, rev) {
  if (!rev) {
    return workingTree(root);
  }
  const tree = git(root, [
    'ls-tree',
    '-rz',
    rev,
    '--',
    'packages',
    '.changeset',
  ]);
  const files = [];
  const ids = [];
  for (const row of tree.split('\0')) {
    const tab = row.indexOf('\t');
    const file = row.slice(tab + 1);
    if (tab < 0 || !row.startsWith('100')) {
      continue;
    }
    if (isInput(file)) {
      files.push(file);
      ids.push(row.slice(0, tab).split(' ')[2]);
    }
  }
  const blobs = execFileSync('git', ['cat-file', '--batch=%(objectsize)'], {
    cwd: root,
    input: ids.map(id => `${id}\n`).join(''),
    maxBuffer: 64 * 1024 * 1024,
  });
  // Each response is a byte count, LF, that many raw bytes and another LF.
  let offset = 0;
  return new Map(
    files.map(file => {
      const start = blobs.indexOf(10, offset) + 1;
      const size = Number(blobs.toString('ascii', offset, start - 1));
      if (!Number.isSafeInteger(size) || blobs[start + size] !== 10) {
        throw new Error(`Cannot read ${file} at ${rev}`);
      }
      offset = start + size + 1;
      return [file, normalize(blobs.toString('utf8', start, start + size))];
    }),
  );
}

// The license at the top of a file belongs to the first declaration under it.
const LICENSE =
  /Copyright \(c\)[\s\S]*?LICENSE file in the root directory of this source tree\./g;

// Tags that say something about a name and may have its description after them.
const MODIFIERS = new Set([
  'alpha',
  'beta',
  'experimental',
  'internal',
  'public',
]);

/**
 * Whether a doc comment has a description, or a `@deprecated Use newName.`,
 * which says all there is to say.
 * @param {string} description
 * @param {{name: string, text: string}[]} tags
 */
function says(description, tags) {
  return (
    tags.some(({name}) => name === 'deprecated') ||
    [
      description,
      ...tags.filter(({name}) => MODIFIERS.has(name)).map(({text}) => text),
    ]
      .join('')
      .replace(LICENSE, '')
      .trim() !== ''
  );
}

/**
 * @param {ts.Symbol | ts.Signature} documented
 * @param {ts.TypeChecker} checker
 */
function isDescribed(documented, checker) {
  /** @param {ts.SymbolDisplayPart[]} [parts] */
  const textOf = (parts = []) => parts.map(({text}) => text).join('');
  return says(
    textOf(documented.getDocumentationComment(checker)),
    documented
      // Only a symbol takes it.
      .getJsDocTags(/** @type {any} */ (checker))
      .map(({name, text}) => ({name, text: textOf(text)})),
  );
}

/**
 * The comment above `export {a} from './a'`, which TypeScript gives to no name.
 * @param {ts.Symbol} symbol
 */
function isStatementDescribed(symbol) {
  return (symbol.declarations || []).some(declaration => {
    const statement = ts.findAncestor(declaration, ts.isExportDeclaration);
    return (
      statement !== undefined &&
      ts
        .getJSDocCommentsAndTags(statement)
        .filter(ts.isJSDoc)
        .some(({comment, tags = []}) =>
          says(
            ts.getTextOfJSDocComment(comment) || '',
            Array.from(tags, tag => ({
              name: tag.tagName.text,
              text: ts.getTextOfJSDocComment(tag.comment) || '',
            })),
          ),
        )
    );
  });
}

/**
 * The file of an export that has no description, or null. The description can
 * be where a name is declared or where it is exported. An export that comes
 * from outside the repository has no file here.
 * @param {ts.Symbol} symbol
 * @param {ts.TypeChecker} checker
 */
function undescribed(symbol, checker) {
  const target =
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  if (
    !target.declarations ||
    (target !== symbol &&
      (isDescribed(symbol, checker) || isStatementDescribed(symbol)))
  ) {
    return null;
  }
  // A deprecated overload says nothing about the others.
  const functions = target.declarations.filter(ts.isFunctionDeclaration);
  const signatures = functions.flatMap(
    declaration => checker.getSignatureFromDeclaration(declaration) || [],
  );
  const isDeprecated = (/** @type {ts.Declaration} */ declaration) =>
    ts.getJSDocDeprecatedTag(declaration) !== undefined;
  const hasDescription =
    functions.some(isDeprecated) &&
    !functions.every(
      declaration => declaration.body || isDeprecated(declaration),
    )
      ? signatures.some(
          signature =>
            !isDeprecated(signature.getDeclaration()) &&
            isDescribed(signature, checker),
        )
      : isDescribed(target, checker);
  return hasDescription
    ? null
    : target.declarations[0].getSourceFile().fileName.slice(1);
}

/**
 * Compare the names available at each import path, not the files that
 * implement them. Ask TypeScript to follow aliases and export-star barrels,
 * including those that forward another workspace package's exports. Each name
 * comes with the file that should describe it and doesn't, or null.
 * @param {Map<string, string>} files
 */
function publicAPI(files) {
  /** @type {Map<string, Map<string, Map<string, string | null>>>} */
  const packages = new Map();
  /** @type {Map<string, {entries: Map<string, Map<string, string | null>>, source: string}>} */
  const modules = new Map();
  /** @type {Record<string, string[]>} */
  const paths = {};
  for (const [file, text] of files) {
    if (!/^packages\/[^/]+\/package\.json$/.test(file)) {
      continue;
    }
    const manifest = JSON.parse(text);
    const pkg = String(manifest.name);
    if (manifest.private) {
      continue;
    }
    for (const [key, entry] of Object.entries(manifest.exports || {})) {
      if (entry && typeof entry.source === 'string') {
        paths[pkg + key.slice(1)] = [
          posix.resolve('/', posix.dirname(file), entry.source),
        ];
      }
    }
    /** @type {Map<string, Map<string, string | null>>} */
    const entries = new Map();
    packages.set(pkg, entries);
    // @lexical/internal is published for resolution, not as a public API.
    if (pkg === '@lexical/internal') {
      continue;
    }
    for (const [key, entry] of Object.entries(manifest.exports || {})) {
      const name = pkg + key.slice(1);
      if (!entry || typeof entry.source !== 'string') {
        throw new Error(`Missing source condition for ${name} in ${file}`);
      }
      const source = posix.resolve('/', posix.dirname(file), entry.source);
      modules.set(name, {entries, source});
    }
  }
  const options = {
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noLib: true,
    paths,
    types: [],
  };
  /** @type {ts.CompilerHost} */
  const host = {
    fileExists: file => files.has(file.slice(1)),
    getCanonicalFileName: file => file,
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => 'lib.d.ts',
    getNewLine: () => '\n',
    getSourceFile(file, version) {
      const text = files.get(file.slice(1));
      return text === undefined
        ? undefined
        : ts.createSourceFile(file, text, version);
    },
    readFile: file => files.get(file.slice(1)),
    realpath: file => file,
    useCaseSensitiveFileNames: () => true,
    writeFile: () => {},
  };
  const program = ts.createProgram(
    Array.from(modules.values(), m => m.source),
    options,
    host,
  );
  const checker = program.getTypeChecker();
  for (const [name, {entries, source}] of modules) {
    const file = program.getSourceFile(source);
    if (!file) {
      throw new Error(`Missing source for ${name}: ${source}`);
    }
    const symbol = checker.getSymbolAtLocation(file);
    const exports = symbol ? checker.getExportsOfModule(symbol) : [];
    entries.set(
      name,
      new Map(
        exports
          .filter(s => !s.name.startsWith('INTERNAL_'))
          .map(s => [s.name, undescribed(s, checker)]),
      ),
    );
  }
  return packages;
}

/**
 * Names that TypeScript and Flow don't both export, as messages. The keys leave
 * out the Flow file, so renaming it doesn't make an old mismatch look new.
 * @param {Map<string, string>} files
 */
function flowMismatches(files) {
  /** @type {Map<string, string>} */
  const flowFiles = new Map();
  for (const [file, text] of files) {
    if (/^packages\/[^/]+\/package\.json$/.test(file)) {
      const manifest = JSON.parse(text);
      // Its Flow file is an empty placeholder.
      if (manifest.name === '@lexical/eslint-plugin') {
        continue;
      }
      for (const [key, entry] of Object.entries(manifest.exports || {})) {
        if (!key.endsWith('.js') && entry && entry.default) {
          flowFiles.set(
            manifest.name + key.slice(1),
            `${posix.dirname(file)}/flow/${posix.basename(entry.default)}.flow`,
          );
        }
      }
    }
  }
  const read = (/** @type {string} */ file) => files.get(file) || '';
  /** @type {Map<string, string>} */
  const mismatches = new Map();
  for (const entries of publicAPI(files).values()) {
    for (const [name, symbols] of entries) {
      const file = flowFiles.get(name);
      if (!file) {
        continue;
      }
      const flow = collectFlowExports(
        flowParser.parse(read(file), {
          enableExperimentalComponentSyntax: true,
          flow: 'all',
          sourceFilename: file,
          sourceType: 'module',
        }),
        (specifier, from) =>
          specifier.startsWith('.')
            ? posix
                .join(posix.dirname(from), specifier)
                .replace(/(?:\.js(?:\.flow)?)?$/, '.js.flow')
            : flowFiles.get(specifier) || null,
        new Set([file]),
        read,
      );
      for (const symbol of symbols.keys()) {
        if (!flow.has(symbol)) {
          mismatches.set(
            `${name} missing ${symbol}`,
            `${symbol} is missing from ${file}`,
          );
        }
      }
      for (const symbol of flow.keys()) {
        if (!symbols.has(symbol) && !symbol.startsWith('INTERNAL_')) {
          mismatches.set(
            `${name} extra ${symbol}`,
            `${symbol} is in ${file} but ${name} doesn't export it`,
          );
        }
      }
    }
  }
  return mismatches;
}

/**
 * Names this change leaves in only one of the TypeScript and Flow exports.
 * Mismatches that were there before don't count.
 * @param {string} root
 * @param {string} base
 * @param {string} [head] a commit, or the working tree if left out
 * @returns {string[]}
 */
export function checkFlowExports(root, base, head) {
  const range = changedRange(root, base, head);
  if (!range) {
    return [];
  }
  const before = flowMismatches(snapshot(root, range.from));
  const after = flowMismatches(snapshot(root, range.to));
  return [...after]
    .filter(([key]) => !before.has(key))
    .map(([, message]) => message)
    .sort();
}

/**
 * The main branch to compare with, or undefined if there is none that shares
 * history. In a fork that's its upstream: the change may be on the fork's main.
 * @param {string} root
 * @param {string} [head]
 */
function defaultBase(root, head = 'HEAD') {
  return ['upstream/main', 'origin/main'].find(ref => {
    try {
      return git(root, ['merge-base', `refs/remotes/${ref}`, head]);
    } catch {
      return false;
    }
  });
}

/**
 * The commits to compare, or null if no published export can have changed.
 * @param {string} root
 * @param {string} base
 * @param {string} [head] a commit, or the working tree if left out
 */
function changedRange(root, base, head) {
  /** @param {string} ref */
  const commit = ref =>
    git(root, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${ref}^{commit}`,
    ]).trim();
  const ends = [commit(head || 'HEAD')];
  if (!head) {
    // In an uncommitted merge, the files already have the other side's changes.
    try {
      ends.push(commit('MERGE_HEAD'));
    } catch {
      // No merge in progress.
    }
  }
  const from = git(root, ['merge-base', commit(base), ...ends]).trim();
  const to = head ? commit(head) : undefined;
  // --numstat rather than --name-only: in CI's blobless clone it makes Git
  // fetch every changed file at once, before snapshot() reads them one by one.
  const changed = git(root, [
    '-c',
    'diff.autoRefreshIndex=false',
    'diff',
    '--numstat',
    '-z',
    '--no-renames',
    from,
    ...(to ? [to] : []),
    '--',
    'packages',
    '.changeset',
  ]);
  const added = to
    ? ''
    : git(root, [
        'ls-files',
        '-z',
        '--others',
        '--exclude-standard',
        'packages',
      ]);
  if (
    !(changed + added)
      .split('\0')
      .some(row =>
        /(?:^|\t)packages\/[^/]+\/(?:package\.json$|src\/|flow\/)/.test(row),
      )
  ) {
    return null;
  }
  return {from, to};
}

/**
 * @param {string} root
 * @param {string} base
 * @param {string} [head] a commit, or the working tree if left out
 * @returns {string[]} unannounced removals
 */
export function checkPublicExports(root, base, head) {
  const range = changedRange(root, base, head);
  if (!range) {
    return [];
  }
  const before = snapshot(root, range.from);
  const after = snapshot(root, range.to);
  const previous = publicAPI(before);
  const current = publicAPI(after);
  const allPackages = new Set(current.keys());
  const ctx = {allPackages, publicPackages: allPackages};
  // The text of this change's breaking entries, by package. An entry announces
  // a removal by having the exact name alone in backticks. Looser matches
  // excuse too much: "on by default" isn't about a default export.
  /** @type {Map<string, string>} */
  const announced = new Map();
  const pending = new Set(before.values());
  for (const [file, text] of after) {
    if (!file.startsWith('.changeset/') || pending.has(text)) {
      continue;
    }
    const parsed = parseChangesetFile(text);
    if (
      parsed &&
      parseEntry(parsed.body).category === 'breaking' &&
      !validateChangeset(file, text, ctx).errors.length
    ) {
      for (const name of Object.keys(parsed.releases)) {
        announced.set(name, `${announced.get(name) || ''}\n${parsed.body}`);
      }
    }
  }
  const problems = [];
  for (const [pkg, entries] of previous) {
    // The changeset coverage check already handles deleted packages.
    const next = current.get(pkg);
    if (!next) {
      continue;
    }
    const text = announced.get(pkg) || '';
    /** @param {string} name */
    const named = name => text.includes(`\`${name}\``);
    for (const [name, symbols] of entries) {
      const kept = next.get(name);
      if (!kept) {
        // Naming `pkg/entry` covers `pkg/entry.js` when both are gone.
        const short = name.replace(/\.js$/, '');
        if (!named(name) && (next.has(short) || !named(short))) {
          problems.push(`${name}: entry point removed`);
        }
      } else {
        const missing = [...symbols.keys()]
          .filter(symbol => !kept.has(symbol) && !named(symbol))
          .sort();
        if (missing.length) {
          problems.push(`${name}: ${missing.join(', ')}`);
        }
      }
    }
  }
  return problems.sort();
}

/**
 * The exports this change adds without a description. The API reference and an
 * editor's hint are made from it. A name that only moved doesn't count.
 * @param {string} root
 * @param {string} base
 * @param {string} [head] a commit, or the working tree if left out
 * @returns {string[]}
 */
export function checkDescriptions(root, base, head) {
  const range = changedRange(root, base, head);
  if (!range) {
    return [];
  }
  /** @param {ReturnType<typeof publicAPI>} packages */
  const list = packages =>
    [...packages.values()].flatMap(entries =>
      [...entries].flatMap(([entry, symbols]) =>
        Array.from(symbols, ([name, file]) => ({
          entry,
          name,
          problem: file && `${name} in ${file}`,
        })),
      ),
    );
  const before = list(publicAPI(snapshot(root, range.from)));
  const after = list(publicAPI(snapshot(root, range.to)));
  const pathOf = (/** @type {{entry: string, name: string}} */ {entry, name}) =>
    `${entry} ${name}`;
  const paths = new Set(before.map(pathOf));
  const pathsNow = new Set(after.map(pathOf));
  // Two packages can have a name each, so a name has moved only if it is gone
  // from where it was.
  const moved = new Set(
    before.filter(old => !pathsNow.has(pathOf(old))).map(({name}) => name),
  );
  const known = new Set(before.map(({problem}) => problem));
  return Array.from(
    new Set(
      after
        .filter(now => !paths.has(pathOf(now)) && !moved.has(now.name))
        .flatMap(({problem}) =>
          problem && !known.has(problem) ? [problem] : [],
        ),
    ),
  ).sort();
}

if (isMain(import.meta.url)) {
  const args = parseStrict(process.argv.slice(2), {
    base: {type: 'string'},
    head: {type: 'string'},
    root: {default: ROOT, type: 'string'},
  });
  if ('error' in args) {
    console.error(
      'usage: pnpm run check-public-exports [--base <ref>] [--head <ref>] [--root <dir>]',
    );
    process.exitCode = 2;
  } else if (!args.values.base && process.env.GITHUB_ACTIONS) {
    // A pull request there can be against any branch, so CI passes the base.
    console.log('Skipped the public export check: pass --base <ref> in CI.');
  } else {
    run(args.values);
  }
}

/** @param {{base?: string, head?: string, root: string}} options */
function run({base: ref, head, root}) {
  const base = ref || defaultBase(root, head);
  if (!base) {
    console.log(
      'Skipped the public export check: this clone has no shared history with upstream/main or origin/main. Pass --base <ref>.',
    );
  } else {
    console.log(
      `Comparing ${head || 'the working tree'} with ${base}.${ref ? '' : ' Fetch it first if it may be old, or pass --base <ref>.'}`,
    );
    const removed = checkPublicExports(root, base, head);
    if (removed.length) {
      console.error('Removed public exports without a breaking changeset:');
      removed.forEach(problem => console.error(`  ${problem}`));
      console.error(
        'Put them back, so that code that imports them keeps working. After a rename, export the old name too, with a `@deprecated` comment that names the new one, and add a [deprecation] changeset. If a name really has to go, see "Removing public exports" in .changeset/README.md.',
      );
      process.exitCode = 1;
    } else {
      console.log('No unannounced public export removals.');
    }
    const mismatched = checkFlowExports(root, base, head);
    if (mismatched.length) {
      console.error('This change leaves TypeScript and Flow out of step:');
      mismatched.forEach(problem => console.error(`  ${problem}`));
      console.error(
        'Flow declarations are written by hand. Update the .js.flow file to export the same names as TypeScript.',
      );
      process.exitCode = 1;
    } else {
      console.log('No new differences between TypeScript and Flow exports.');
    }
    const silent = checkDescriptions(root, base, head);
    if (silent.length) {
      console.error('This change exports names without a description:');
      silent.forEach(problem => console.error(`  ${problem}`));
      console.error(
        'Say in a doc comment what each is for. The API reference on lexical.dev and the hints of an editor show it.',
      );
      process.exitCode = 1;
    } else {
      console.log('Every new export has a description.');
    }
  }
}
