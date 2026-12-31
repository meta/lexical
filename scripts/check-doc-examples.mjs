/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @ts-check

// Type-checks the code examples in the guides, the package READMEs and the doc
// comments against the source of this checkout, so that an API change that
// breaks one fails here.
//
//   pnpm run check-doc-examples            # fail on an example that is wrong
//   pnpm run check-doc-examples --update   # drop what no longer needs skipping

import {globSync} from 'glob';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import ts from 'typescript';

import {isMain, ROOT} from './changesets/repo.mjs';

/**
 * @typedef {object} Example
 * @property {string} code
 * @property {string} file from the root of the repository
 * @property {string} lang the extension it is checked with
 * @property {number} line of its fence
 */

/** @typedef {{file: string, id: string, starts: string}} Skipped */

const SKIPPED = path.join(ROOT, 'scripts/doc-examples-skipped.json');

/** @type {Record<string, string>} */
const EXTENSIONS = {
  javascript: 'jsx',
  js: 'jsx',
  jsx: 'jsx',
  ts: 'ts',
  tsx: 'tsx',
  typescript: 'ts',
};

const FENCE = /^(\s*)(`{3,})([^\s`]*)[^`]*$/;

/**
 * The examples of a Markdown file, or of the doc comments of a source file.
 * @param {string} file
 * @param {string} text
 * @returns {Example[]}
 */
export function examplesIn(file, text) {
  const isMarkdown = /\.mdx?$/.test(file);
  /** @type {Example[]} */
  const examples = [];
  /** @type {null | {fence: string, indent: number, lang?: string, line: number, lines: string[]}} */
  let open = null;
  text.split(/\r?\n/).forEach((source, index) => {
    const inComment = isMarkdown ? null : /^\s*\* ?(.*)$/.exec(source);
    if (!isMarkdown && !inComment) {
      open = null;
      return;
    }
    const line = inComment ? inComment[1] : source;
    if (open && line.trim() === open.fence) {
      if (open.lang) {
        examples.push({
          code: open.lines.join('\n'),
          file,
          lang: open.lang,
          line: open.line,
        });
      }
      open = null;
    } else if (open) {
      const indent = line.length - line.trimStart().length;
      open.lines.push(line.slice(Math.min(indent, open.indent)));
    } else {
      const match = FENCE.exec(line);
      if (match) {
        open = {
          fence: match[2],
          indent: match[1].length,
          lang: EXTENSIONS[match[3]],
          line: index + 1,
          lines: [],
        };
      }
    }
  });
  return examples;
}

function allExamples() {
  const markdown = globSync(
    ['packages/lexical-website/docs/**/*.{md,mdx}', 'packages/*/README.md'],
    {cwd: ROOT, posix: true},
  );
  const source = globSync('packages/*/src/**/*.{ts,tsx}', {
    cwd: ROOT,
    ignore: [
      '**/__{tests,bench,mocks}__/**',
      'packages/lexical-{devtools,playground}/**',
      'packages/{lexical-website*,shared}/**',
    ],
    posix: true,
  });
  return [...markdown, ...source]
    .sort()
    .flatMap(file =>
      examplesIn(file, fs.readFileSync(path.join(ROOT, file), 'utf8')),
    );
}

// What an example may leave out: a name it does not declare or import.
const UNDECLARED = new Set([
  2304, 2503, 2552, 2580, 2582, 2591, 2592, 2593, 2686, 2867, 2868, 18004,
]);

// What says nothing about whether it is right.
const IGNORED = new Set([
  1108, // `return` outside a function: the body of a component
  2347, // type arguments for a name that is declared as `any`
  2531, // possibly `null` or `undefined`: an example need not guard for it
  2532,
  2533,
  7016, // a package without types
  18047,
  18048,
  18049,
]);

/** Names an example can use without saying where they come from. */
const AMBIENT = new Map([
  ['editor', "import('lexical').LexicalEditorWithDispose"],
  ['editorState', "import('lexical').EditorState"],
]);

const message = (/** @type {ts.Diagnostic} */ diagnostic) =>
  ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');

/** @returns {ts.CompilerOptions} */
function compilerOptions() {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(ROOT, 'tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: diagnostic => {
        throw new Error(message(diagnostic));
      },
    },
  );
  if (!config) {
    throw new Error('Cannot read tsconfig.json');
  }
  return {
    ...config.options,
    checkJs: true,
    incremental: false,
    noImplicitAny: false,
    noImplicitThis: false,
    strictPropertyInitialization: false,
  };
}

/** The import paths of the published packages, `lexical` first. */
function publicEntries() {
  const names = globSync('packages/*/package.json', {cwd: ROOT}).flatMap(
    file => {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(ROOT, file), 'utf8'),
      );
      return manifest.private || manifest.name === '@lexical/internal'
        ? []
        : Object.keys(manifest.exports)
            .filter(key => !key.endsWith('.js'))
            .map(key => manifest.name + key.slice(1));
    },
  );
  const depth = (/** @type {string} */ name) => name.split('/').length;
  return names.sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
}

/**
 * Type-check each example as a module of its own. A name it uses and does not
 * declare is imported if a public entry point, or React, exports it, and is
 * `any` if not.
 * @param {Example[]} examples
 * @returns {string[][]} what is wrong with each
 */
export function checkExamples(examples) {
  const options = compilerOptions();
  const host = ts.createCompilerHost(options);
  const {fileExists, getSourceFile, readFile} = host;
  /** @type {Map<string, string>} */
  const written = new Map();
  /** @type {Map<string, ts.SourceFile | undefined>} */
  const parsed = new Map();
  host.fileExists = file => written.has(file) || fileExists(file);
  host.readFile = file => written.get(file) ?? readFile(file);
  host.getSourceFile = (file, version) => {
    const text = written.get(file);
    if (text !== undefined) {
      return ts.createSourceFile(file, text, version, true);
    }
    if (!parsed.has(file)) {
      parsed.set(file, getSourceFile(file, version));
    }
    return parsed.get(file);
  };

  // Next to where it is written, so that it finds the same packages.
  const root = ROOT.split(path.sep).join('/');
  const files = examples.map(({file, lang}, index) => {
    const dir = /^packages\/lexical-website\//.test(file)
      ? 'packages/lexical-website'
      : path.posix.dirname(file);
    return `${root}/${dir}/__example-${index}.${lang}`;
  });
  const index = `${root}/packages/lexical-website/__exports.ts`;
  written.set(
    `${root}/packages/lexical-website/__globals.d.ts`,
    'interface ImportMeta {hot?: any}\n',
  );
  written.set(
    index,
    [...publicEntries(), 'react']
      .map((name, i) => `import * as m${i} from '${name}';`)
      .join('\n'),
  );
  const write = (/** @type {number} */ i, before = '') =>
    // The code starts on the second line, as it does after its fence.
    written.set(files[i], `${before}\n${examples[i].code}\nexport {};\n`);
  examples.forEach((_, i) => write(i));

  let program = ts.createProgram([...written.keys()], options, host);
  const checker = program.getTypeChecker();
  /** @type {Map<string, string>} */
  const exported = new Map();
  const indexSource = /** @type {ts.SourceFile} */ (
    program.getSourceFile(index)
  );
  for (const statement of indexSource.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
      for (const {name} of symbol ? checker.getExportsOfModule(symbol) : []) {
        if (!exported.has(name)) {
          exported.set(name, statement.moduleSpecifier.text);
        }
      }
    }
  }

  /** @type {string[][]} */
  const problems = examples.map(() => []);
  examples.forEach(({lang}, i) => {
    const source = /** @type {ts.SourceFile} */ (
      program.getSourceFile(files[i])
    );
    if (program.getSyntacticDiagnostics(source).length > 0) {
      return;
    }
    const undeclared = new Set(
      program
        .getSemanticDiagnostics(source)
        .filter(({code}) => UNDECLARED.has(code))
        .map(diagnostic => message(diagnostic).split("'")[1]),
    );
    const before = Array.from(undeclared, name => {
      const from = exported.get(name);
      if (from && !AMBIENT.has(name)) {
        return `import {${name}} from '${from}';`;
      }
      const type = AMBIENT.get(name) ?? 'any';
      return lang === 'jsx'
        ? `/** @type {${type}} */ var ${name} = /** @type {any} */ (0);`
        : `declare const ${name}: ${type}; type ${name}<A = any, B = any, C = any> = any;`;
    });
    write(i, before.join(' '));
  });

  program = ts.createProgram([...written.keys()], options, host);
  examples.forEach(({file, line}, i) => {
    const source = /** @type {ts.SourceFile} */ (
      program.getSourceFile(files[i])
    );
    const syntax = program.getSyntacticDiagnostics(source);
    for (const diagnostic of syntax.length > 0
      ? syntax.slice(0, 1)
      : program.getSemanticDiagnostics(source)) {
      const text = message(diagnostic);
      const isOutside =
        diagnostic.code === 2307 && !/'(?:lexical|@lexical\/[^']*)'/.test(text);
      if (!IGNORED.has(diagnostic.code) && !isOutside) {
        const at = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
        problems[i].push(`${file}:${line + at.line} ${text}`);
      }
    }
  });
  return problems;
}

/** @param {Example} example */
const skipEntry = ({code, file}) => ({
  file,
  id: createHash('sha256').update(code).digest('hex').slice(0, 12),
  starts: code.trim().split('\n')[0].slice(0, 60),
});

const keyOf = (/** @type {{file: string, id: string}} */ {file, id}) =>
  `${file} ${id}`;

/**
 * Split the problems into those of examples that are skipped and the rest. An
 * example that is edited has another id, so it has to be right from then on.
 * @param {Example[]} examples
 * @param {string[][]} problems
 * @param {Skipped[]} skipped
 */
export function compare(examples, problems, skipped) {
  const wrong = new Map(
    examples.flatMap((example, i) =>
      problems[i].length > 0
        ? [
            [
              keyOf(skipEntry(example)),
              {entry: skipEntry(example), problems: problems[i]},
            ],
          ]
        : [],
    ),
  );
  const known = new Set(skipped.map(keyOf));
  return {
    failures: Array.from(wrong.values()).filter(
      ({entry}) => !known.has(keyOf(entry)),
    ),
    kept: skipped.filter(entry => wrong.has(keyOf(entry))),
  };
}

function main() {
  const {values} = parseArgs({options: {update: {type: 'boolean'}}});
  const examples = allExamples();
  /** @type {Skipped[]} */
  const skipped = JSON.parse(fs.readFileSync(SKIPPED, 'utf8'));
  const {failures, kept} = compare(examples, checkExamples(examples), skipped);
  for (const {entry, problems} of failures) {
    console.error(problems.join('\n'));
    console.error(`  to skip it: ${JSON.stringify(entry)}\n`);
  }
  if (failures.length > 0) {
    console.error(
      `${failures.length} examples don't match the source. Fix them. For one that can't be checked on its own, such as part of a class, add its line to scripts/doc-examples-skipped.json.`,
    );
    process.exitCode = 1;
  }
  if (kept.length < skipped.length) {
    if (values.update) {
      fs.writeFileSync(SKIPPED, `${JSON.stringify(kept, null, 2)}\n`);
    } else {
      console.error(
        `${skipped.length - kept.length} entries of scripts/doc-examples-skipped.json are no longer needed. Run: pnpm run check-doc-examples --update`,
      );
      process.exitCode = 1;
    }
  }
  console.log(
    `${examples.length} examples, ${kept.length} skipped, ${failures.length} wrong`,
  );
}

if (isMain(import.meta.url)) {
  main();
}
