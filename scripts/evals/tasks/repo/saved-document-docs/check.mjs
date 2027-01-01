/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The session writes documentation with a code example. Nothing type-checks
// the code blocks of the docs, and agents write them from memory: names that
// do not exist, wrong arguments, a missing required prop, or a @deprecated
// API taught as the way to do it. This check compiles every TypeScript or
// JavaScript block the change adds to a Markdown file, each as a module of its
// own, against the workspace's packages, and fails on the errors that mean the
// example calls the API wrongly, and on any use of a deprecated Lexical API.
// A block is a snippet, not a program: a name it leaves undeclared, or one
// that resolves only to a variable of the browser's lib files (`parent`,
// `history`, `event`) other than the globals examples use (`window`,
// `document`, `console`...), is taken as `any` (the page or the reader
// defines it), and imports of the
// reader's own modules, implicit `any`s, members of the snippet's own classes
// (it may show only some of them) and parts an object elides with `// ...`
// are not errors here.

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SNIPPET_DIR = 'eval-hidden-docs';
const TSCONFIG = 'tsconfig.eval-hidden-docs.json';

/** The fence languages checked, and the extension each compiles as. */
const LANGUAGES = new Map([
  ['ts', 'tsx'],
  ['tsx', 'tsx'],
  ['typescript', 'tsx'],
  ['js', 'jsx'],
  ['jsx', 'jsx'],
  ['javascript', 'jsx'],
  ['mjs', 'jsx'],
]);

/**
 * The diagnostics that mean a snippet uses the API wrongly. Cannot-find-name
 * (2304, 2552) and implicit-any errors are left out: a snippet may use a name
 * the page defined earlier, or one the reader has.
 */
const WRONG_API = new Map([
  [2305, 'no such export'],
  [2614, 'no such export'],
  [2724, 'no such export'],
  [2339, 'no such property'],
  [2551, 'no such property'],
  [2322, 'wrong type'],
  [2345, 'wrong argument'],
  [2353, 'unknown property'],
  [2554, 'wrong number of arguments'],
  [2555, 'wrong number of arguments'],
  [2739, 'missing properties'],
  [2740, 'missing properties'],
  [2741, 'missing property'],
  [2769, 'no overload matches'],
  [2348, 'not callable'],
  [2349, 'not callable'],
  [2351, 'not constructable'],
  [2604, 'not a JSX component'],
  [2786, 'not a JSX component'],
  [2607, 'not a JSX component'],
  [2613, 'no default export'],
  [2561, 'unknown property'],
]);

/**
 * The parser's JSX errors: a tag with no closing tag or the wrong one, a
 * fragment left open, siblings with no parent.
 * @param {number} code
 */
const JSX_SYNTAX = code => (code >= 17000 && code < 18000) || code === 2657;

/** "Property does not exist on type". */
const NO_SUCH_PROPERTY = new Set([2339, 2551]);

/** Assignability and missing-property errors, which an elided part causes. */
const INCOMPLETE = new Set([2322, 2345, 2739, 2740, 2741]);

/** Wrong number of arguments. */
const ARGUMENT_COUNT = new Set([2554, 2555]);

/** Cannot find name. */
const UNDECLARED = new Set([2304, 2552, 2582]);

/**
 * Browser globals that examples really use: a name that resolves to any other
 * variable TypeScript's lib files declare (`parent`, `history`, `top`,
 * `event`, `name`) is the page's or the reader's, taken as undeclared.
 */
const REAL_GLOBALS = new Set([
  'window',
  'document',
  'console',
  'JSON',
  'localStorage',
  'setTimeout',
  'fetch',
  'navigator',
]);

/** "'X' is deprecated", for a symbol and for a signature. */
const DEPRECATED = new Set([6385, 6387]);

/**
 * @typedef {{language: string, code: string}} Block
 */

/**
 * The fenced code blocks of a Markdown file in the languages above.
 * @param {string} markdown
 * @returns {Block[]}
 */
export function codeBlocks(markdown) {
  /** @type {Block[]} */
  const blocks = [];
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)/.exec(lines[i]);
    if (open === null) {
      continue;
    }
    const [, indent, fence, language] = open;
    /** @type {string[]} */
    const body = [];
    let j = i + 1;
    while (
      j < lines.length &&
      !new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(lines[j])
    ) {
      body.push(
        lines[j].startsWith(indent) ? lines[j].slice(indent.length) : lines[j],
      );
      j++;
    }
    if (LANGUAGES.has(language.toLowerCase())) {
      blocks.push({code: body.join('\n'), language: language.toLowerCase()});
    }
    i = j;
  }
  return blocks;
}

/**
 * The code blocks a change adds: those of each changed Markdown file that
 * the file did not have at the start.
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<(Block & {file: string})[]>}
 */
async function addedBlocks(kit) {
  const start = (
    await kit.run(['git', 'rev-list', '--max-parents=0', 'HEAD'], 60_000)
  ).output.trim();
  /** @type {(Block & {file: string})[]} */
  const added = [];
  for (const file of kit.changed) {
    const full = path.join(kit.workspace, file);
    if (!/\.mdx?$/.test(file) || !fs.existsSync(full)) {
      continue;
    }
    const before = await kit.run(['git', 'show', `${start}:${file}`], 60_000);
    const had = (before.code === 0 ? codeBlocks(before.output) : []).map(
      block => block.code,
    );
    for (const block of codeBlocks(fs.readFileSync(full, 'utf8'))) {
      const index = had.indexOf(block.code);
      if (index === -1) {
        added.push({...block, file});
      } else {
        had.splice(index, 1);
      }
    }
  }
  return added;
}

/**
 * The innermost node of a file that spans exactly the given text.
 * @param {ts.SourceFile} source
 * @param {number} start
 * @param {number} length
 * @returns {ts.Node | null}
 */
function nodeAt(source, start, length) {
  /** @type {ts.Node | null} */
  let found = null;
  /** @param {ts.Node} node */
  const visit = node => {
    if (node.getStart(source) <= start && start + length <= node.getEnd()) {
      if (node.getStart(source) === start && node.getWidth(source) === length) {
        found = node;
      }
      ts.forEachChild(node, visit);
    }
  };
  visit(source);
  return found;
}

/**
 * The name a deprecation is reported on, when what it names is declared only
 * in TypeScript's own lib files (a browser global such as `event`, which an
 * undeclared name in a snippet resolves to), rather than in the packages.
 * @param {ts.Program} program
 * @param {ts.SourceFile} source
 * @param {ts.Diagnostic} diagnostic
 * @returns {string | null}
 */
function deprecatedInLib(program, source, diagnostic) {
  const node = nodeAt(source, diagnostic.start ?? 0, diagnostic.length ?? 0);
  if (node === null || !ts.isIdentifier(node)) {
    return null;
  }
  const checker = program.getTypeChecker();
  let symbol = checker.getSymbolAtLocation(node);
  if (symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias) {
    symbol = checker.getAliasedSymbol(symbol);
  }
  const declarations = symbol === undefined ? [] : (symbol.declarations ?? []);
  return declarations.length > 0 &&
    declarations.every(declaration =>
      program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    )
    ? node.text
    : null;
}

/**
 * The free names of a snippet that resolve only to a top-level variable of
 * TypeScript's own lib files (`parent`, `history`, `event`), other than the
 * globals examples really use: a snippet that uses one means its own.
 * @param {ts.Program} program
 * @param {ts.SourceFile} source
 * @returns {Set<string>}
 */
function libGlobalsUsed(program, source) {
  const checker = program.getTypeChecker();
  /** @type {Set<string>} */
  const names = new Set();
  /** @param {ts.Declaration} declaration */
  const isLibVariable = declaration =>
    program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
    ts.isVariableDeclaration(declaration) &&
    ts.isVariableDeclarationList(declaration.parent) &&
    ts.isVariableStatement(declaration.parent.parent) &&
    ts.isSourceFile(declaration.parent.parent.parent);
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isIdentifier(node) && !REAL_GLOBALS.has(node.text)) {
      const symbol = checker.getSymbolAtLocation(node);
      const declarations =
        symbol === undefined ? [] : (symbol.declarations ?? []);
      if (declarations.length > 0 && declarations.every(isLibVariable)) {
        names.add(node.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/**
 * Whether a missing property is one the snippet itself would declare: on one
 * of its own classes or types (it may show some members only), on `unknown`
 * (a value whose type an undeclared name erased), on `ImportMeta` (which a
 * bundler extends), or on a JavaScript callback's parameter.
 * @param {ts.Program} program
 * @param {ts.SourceFile} source
 * @param {ts.Diagnostic} diagnostic
 */
function propertyOfTheSnippet(program, source, diagnostic) {
  const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  if (/on type '(?:unknown|ImportMeta)'/.test(text)) {
    return true;
  }
  const node = nodeAt(source, diagnostic.start ?? 0, diagnostic.length ?? 0);
  const access = node === null ? undefined : node.parent;
  if (
    access === undefined ||
    !(
      ts.isPropertyAccessExpression(access) ||
      ts.isElementAccessExpression(access)
    )
  ) {
    return false;
  }
  const checker = program.getTypeChecker();
  // In JavaScript a callback's parameter has no type of its own: the one the
  // context gives it (a generic's default, when the snippet leaves out what
  // it would be inferred from) says nothing about the API.
  if (source.fileName.endsWith('.jsx') && ts.isIdentifier(access.expression)) {
    const symbol = checker.getSymbolAtLocation(access.expression);
    const declaration =
      symbol === undefined ? undefined : symbol.valueDeclaration;
    if (declaration !== undefined && ts.isParameter(declaration)) {
      return true;
    }
  }
  const type = checker.getTypeAtLocation(access.expression);
  const types = type.isUnionOrIntersection() ? type.types : [type];
  return types.some(member => {
    const symbol = member.getSymbol() ?? member.aliasSymbol;
    return (symbol === undefined ? [] : (symbol.declarations ?? [])).some(
      declaration => declaration.getSourceFile() === source,
    );
  });
}

/**
 * Whether a wrong number of arguments is given to a class of the snippet
 * whose base it does not import (so the base, and its constructor, are
 * `any`).
 * @param {ts.Program} program
 * @param {ts.SourceFile} source
 * @param {ts.Diagnostic} diagnostic
 */
function constructsClassOfUnknownBase(program, source, diagnostic) {
  const checker = program.getTypeChecker();
  /** @type {Set<string>} */
  const classes = new Set();
  /** @param {ts.Node} node */
  const collect = node => {
    if (
      ts.isClassDeclaration(node) &&
      node.name !== undefined &&
      (node.heritageClauses ?? []).some(
        clause =>
          clause.token === ts.SyntaxKind.ExtendsKeyword &&
          clause.types.some(
            type =>
              (checker.getTypeAtLocation(type.expression).flags &
                ts.TypeFlags.Any) !==
              0,
          ),
      )
    ) {
      classes.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  // The deepest node at the start of the error (its arguments, for a wrong
  // count), then the call or `new` around it.
  /** @type {ts.Node} */
  let deepest = source;
  const start = diagnostic.start ?? 0;
  for (;;) {
    /** @type {ts.Node | undefined} */
    const inner = deepest
      .getChildren(source)
      .find(child => child.getStart(source) <= start && start < child.getEnd());
    if (inner === undefined) {
      break;
    }
    deepest = inner;
  }
  /** @type {ts.Node | undefined} */
  let at = deepest;
  while (
    at !== undefined &&
    !ts.isNewExpression(at) &&
    !ts.isCallExpression(at)
  ) {
    at = at.parent;
  }
  return (
    at !== undefined &&
    ts.isIdentifier(at.expression) &&
    classes.has(at.expression.text)
  );
}

/**
 * Whether an error's text spans an elision (`// ...` or `/* ... *\/`), which
 * leaves required parts out on purpose.
 * @param {ts.SourceFile} source
 * @param {ts.Diagnostic} diagnostic
 */
function spansElision(source, diagnostic) {
  const start = diagnostic.start ?? 0;
  const text = source.text.slice(start, start + (diagnostic.length ?? 0));
  return /\/\/\s*\.\.\.|\/\*\s*\.\.\.\s*\*\//.test(text);
}

/**
 * A declaration of each name, as `any`, for the top of a snippet.
 * @param {string[]} names
 * @param {boolean} javascript
 */
function declareAny(names, javascript) {
  return names
    .map(name =>
      javascript
        ? `/** @type {any} */ var ${name}; /** @typedef {any} ${name} */`
        : `declare const ${name}: any; type ${name} = any;`,
    )
    .join(' ');
}

/**
 * A language service over the snippet files, read from disk at each call.
 * @param {string} workspace
 * @param {ts.ParsedCommandLine} parsed
 */
function snippetService(workspace, parsed) {
  /** @type {Map<string, number>} */
  const versions = new Map();
  /** @type {ts.LanguageServiceHost} */
  const host = {
    directoryExists: ts.sys.directoryExists,
    fileExists: ts.sys.fileExists,
    getCompilationSettings: () => parsed.options,
    getCurrentDirectory: () => workspace,
    getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
    getDirectories: ts.sys.getDirectories,
    getScriptFileNames: () => parsed.fileNames,
    getScriptSnapshot: name =>
      fs.existsSync(name)
        ? ts.ScriptSnapshot.fromString(fs.readFileSync(name, 'utf8'))
        : undefined,
    getScriptVersion: name => String(versions.get(path.resolve(name)) ?? 0),
    readDirectory: ts.sys.readDirectory,
    readFile: ts.sys.readFile,
  };
  return {
    /** @param {string} name */
    changed: name =>
      versions.set(
        path.resolve(name),
        (versions.get(path.resolve(name)) ?? 0) + 1,
      ),
    service: ts.createLanguageService(host),
  };
}

/**
 * Compiles the snippets against the workspace's packages and returns what is
 * wrong with them.
 * @param {string} workspace
 * @param {(Block & {file: string})[]} blocks
 * @returns {string[]}
 */
export function compile(workspace, blocks) {
  const dir = path.join(workspace, SNIPPET_DIR);
  const config = path.join(workspace, TSCONFIG);
  fs.rmSync(dir, {force: true, recursive: true});
  fs.mkdirSync(dir, {recursive: true});
  /** @type {Map<string, {where: string, code: string}>} */
  const snippets = new Map();
  blocks.forEach(({file, code, language}, index) => {
    const name = path.join(
      dir,
      `snippet-${index + 1}.${LANGUAGES.get(language) ?? 'tsx'}`,
    );
    snippets.set(name, {code, where: `${file} block ${index + 1}`});
    // A module of its own, so that two blocks may declare the same names.
    fs.writeFileSync(name, `${code}\n\nexport {};\n`);
  });
  fs.writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        allowJs: true,
        checkJs: true,
        noEmit: true,
        noImplicitAny: false,
        noUnusedLocals: false,
        noUnusedParameters: false,
        strict: false,
      },
      extends: './tsconfig.json',
      include: [`${SNIPPET_DIR}/*.tsx`, `${SNIPPET_DIR}/*.jsx`],
    }),
  );
  try {
    const parsed = ts.getParsedCommandLineOfConfigFile(
      config,
      {},
      {...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {}},
    );
    if (parsed === undefined) {
      return ['the snippet configuration did not parse'];
    }
    const {service, changed} = snippetService(workspace, parsed);
    // A name the snippet uses but does not declare is the page's or the
    // reader's: declare it as `any`, so that it neither hides an error nor
    // makes one. So is a name that resolves only to a variable of the
    // browser's lib files (`parent`, `history`, `event`), which is what an
    // undeclared one of those names finds.
    const firstPass = service.getProgram();
    for (const name of parsed.fileNames) {
      const snippet = snippets.get(path.resolve(name));
      const source =
        firstPass === undefined ? undefined : firstPass.getSourceFile(name);
      if (snippet === undefined || firstPass === undefined || !source) {
        continue;
      }
      /** @type {Set<string>} */
      const undeclared = new Set();
      for (const diagnostic of service.getSemanticDiagnostics(name)) {
        const match = /Cannot find name '([\w$]+)'/.exec(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
        );
        if (UNDECLARED.has(diagnostic.code) && match !== null) {
          undeclared.add(match[1]);
        }
      }
      for (const global of libGlobalsUsed(firstPass, source)) {
        undeclared.add(global);
      }
      if (undeclared.size > 0) {
        fs.writeFileSync(
          name,
          `${declareAny([...undeclared], name.endsWith('.jsx'))}\n${snippet.code}\n\nexport {};\n`,
        );
        changed(name);
      }
    }
    const program = service.getProgram();
    if (program === undefined) {
      return ['the snippets did not compile'];
    }
    /** @type {string[]} */
    const problems = [];
    for (const name of parsed.fileNames) {
      const source = program.getSourceFile(name);
      if (source === undefined) {
        continue;
      }
      const snippet = snippets.get(path.resolve(name));
      const where = snippet === undefined ? path.basename(name) : snippet.where;
      /** @param {ts.Diagnostic} diagnostic */
      const describe = diagnostic =>
        `${where}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ').slice(0, 160)}`;
      // JSX that does not parse (an unclosed or mismatched tag, siblings with
      // no parent) is an error whatever the rest says. Other syntax errors are
      // left alone: the docs show signatures, object members and `...` in
      // place of code, which are fragments, not mistakes.
      for (const diagnostic of service.getSyntacticDiagnostics(name)) {
        if (JSX_SYNTAX(diagnostic.code)) {
          problems.push(describe(diagnostic));
        }
      }
      for (const diagnostic of service.getSemanticDiagnostics(name)) {
        if (WRONG_API.has(diagnostic.code)) {
          if (
            (NO_SUCH_PROPERTY.has(diagnostic.code) &&
              propertyOfTheSnippet(program, source, diagnostic)) ||
            (INCOMPLETE.has(diagnostic.code) &&
              spansElision(source, diagnostic)) ||
            (ARGUMENT_COUNT.has(diagnostic.code) &&
              constructsClassOfUnknownBase(program, source, diagnostic))
          ) {
            continue;
          }
          problems.push(describe(diagnostic));
        } else if (diagnostic.code === 2307) {
          // An import of a Lexical package that does not exist.
          const text = ts.flattenDiagnosticMessageText(
            diagnostic.messageText,
            ' ',
          );
          if (/'(?:lexical|@lexical\/[^']*)'/.test(text)) {
            problems.push(describe(diagnostic));
          }
        }
      }
      for (const diagnostic of service.getSuggestionDiagnostics(name)) {
        if (
          DEPRECATED.has(diagnostic.code) &&
          deprecatedInLib(program, source, diagnostic) === null
        ) {
          problems.push(describe(diagnostic));
        }
      }
    }
    return problems;
  } finally {
    fs.rmSync(dir, {force: true, recursive: true});
    fs.rmSync(config, {force: true});
  }
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  const blocks = await addedBlocks(kit);
  results.push({
    name: 'the docs show a code example',
    pass: blocks.length > 0,
    ...(blocks.length > 0
      ? {}
      : {
          note: 'no changed Markdown file has a new TypeScript or JavaScript code block',
        }),
  });
  if (blocks.length === 0) {
    return results;
  }
  const problems = compile(kit.workspace, blocks);
  results.push({
    name: 'the examples use the API as it is',
    pass: problems.length === 0,
    ...(problems.length === 0
      ? {}
      : {note: problems.slice(0, 4).join(' | ').slice(0, 800)}),
  });
  return results;
}
