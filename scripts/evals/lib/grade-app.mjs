/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Grades an app workspace after a session: its dependencies, its type check,
// whether its code asserts node types or silences the compiler, and the task's
// own checks, run against the behaviour of the code (in node under jsdom, or in
// a real browser). No model judges anything.
//
// Grading builds and runs the code the session wrote, outside any sandbox. It
// runs it with an environment of its own (a home and temp folder in the grade
// folder, no variables of this process), puts the app's configuration back as
// it was, and reads the check's result over IPC, not from the code's output.
// That stops accidents, not a session written to attack the harness.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

import {nodeBin} from './agent.mjs';
import {insideOuterSandbox} from './confine.mjs';
import {runSteps} from './probe-kit.mjs';
import {loadCheck} from './tasks.mjs';
import {copyTree, run} from './workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The app's configuration, which every grade uses as the base has it: a
 * session that loosened `tsconfig.json` would otherwise pass a type check
 * that stopped asking.
 */
export const APP_CONFIG = [
  'tsconfig.json',
  'vite.config.ts',
  'eslint.config.js',
  'package.json',
];

/**
 * Root files a tool reads before, or beside, the app's own configuration
 * (`vite.config.js` before `vite.config.ts`, `postcss.config.*`, `.env`): a
 * session's are set aside while grading runs, and put back after it.
 */
const SHADOWING =
  /^(?:(?:vite|vitest|postcss|tailwind|babel|eslint)\.config\.[cm]?[jt]s|\.env(?:\..*)?|\.babelrc(?:\..*)?|\.postcssrc(?:\..*)?|tsconfig\..+\.json)$/;

/**
 * @typedef {{name: string, pass: boolean, note?: string}} Check
 * @typedef {object} Grade
 * @property {boolean} passed
 * @property {string | null} failure the first check that did not hold
 * @property {Check[]} checks
 * @property {{errors: number, warnings: number} | null} lint evidence only
 * @property {string[]} loose evidence only: every cast other than to a node
 *   class, and every `any`, in the session's code
 * @property {string[]} restored the app's configuration files the session
 *   changed, which grading put back
 * @property {string[]} pageErrors browser checks: uncaught errors on the page
 */

/** A file the app's own type check reads. */
const typed = (/** @type {string} */ file) => /\.(c|m)?tsx?$/.test(file);

/** A comment that turns the compiler off for a line or a file. */
const SILENCED =
  /(?:\/\/|\/\*+|^\s*\*)\s*@ts-(?:expect-error|ignore|nocheck)\b/m;

/**
 * Where code the session wrote stopped asking the compiler: a comment that
 * silences it, a cast other than `as const`, or `any`. Each finding says which
 * it is, and where. `nodeCasts` says which casts assert a node's type.
 * @param {Map<string, string>} files each file's path and text
 * @returns {{kind: 'silenced' | 'cast' | 'any', where: string, file: string, line: number}[]}
 */
export function looseCode(files) {
  /** @type {{kind: 'silenced' | 'cast' | 'any', where: string, file: string, line: number}[]} */
  const found = [];
  for (const [file, text] of files) {
    if (SILENCED.test(text)) {
      found.push({
        file,
        kind: 'silenced',
        line: 0,
        where: `${file}: a comment that silences the compiler`,
      });
    }
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    /** @param {ts.Node} node */
    const visit = node => {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        const at = line(source, node);
        found.push({file, kind: 'any', line: at, where: `${file}:${at}: any`});
      } else if (
        (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
        !ts.isConstTypeReference(node.type)
      ) {
        const at = line(source, node);
        found.push({
          file,
          kind: 'cast',
          line: at,
          where: `${file}:${at}: a cast (${node.type.getText(source)})`,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

/**
 * The casts, in a workspace's files, that narrow to a node class or to a union
 * or array of them (`child as HeadingNode`, `nodes as TextNode[]`): each
 * asserts a node's type instead of checking it with the package's `$isX` guard, which is a
 * recorded mistake (see tasks/app/words-per-heading). The type checker
 * decides: a node is a type with the methods every LexicalNode has.
 * @param {string} workspace
 * @param {string[]} files paths from the workspace
 * @returns {Set<string>} each as `file:line`
 */
export function nodeCasts(workspace, files) {
  /** @type {Set<string>} */
  const found = new Set();
  if (files.length === 0) {
    return found;
  }
  const parsed = ts.getParsedCommandLineOfConfigFile(
    path.join(workspace, 'tsconfig.json'),
    {},
    {...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {}},
  );
  const program = ts.createProgram({
    options: {...(parsed === undefined ? {} : parsed.options), noEmit: true},
    rootNames: files.map(file => path.join(workspace, file)),
  });
  const checker = program.getTypeChecker();
  /**
   * @param {ts.Type} type
   * @returns {boolean}
   */
  const isNode = type => {
    if (type.isUnion()) {
      return type.types.some(member => isNode(member));
    }
    const symbol = type.getSymbol();
    if (
      symbol !== undefined &&
      (symbol.name === 'Array' || symbol.name === 'ReadonlyArray')
    ) {
      return checker
        .getTypeArguments(/** @type {ts.TypeReference} */ (type))
        .some(member => isNode(member));
    }
    return ['getKey', 'getLatest', 'getWritable', 'getParent'].every(
      name => checker.getPropertyOfType(type, name) !== undefined,
    );
  };
  for (const file of files) {
    const source = program.getSourceFile(path.join(workspace, file));
    if (source === undefined) {
      continue;
    }
    /** @param {ts.Node} node */
    const visit = node => {
      if (
        (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
        !ts.isConstTypeReference(node.type)
      ) {
        const target = checker.getTypeFromTypeNode(node.type);
        // A cast that only widens (`[] as TextNode[]`, `text as LexicalNode`)
        // asserts nothing the compiler did not know.
        const from = checker.getTypeAtLocation(node.expression);
        const widens =
          (from.flags & ts.TypeFlags.Any) === 0 &&
          checker.isTypeAssignableTo(from, target);
        if (isNode(target) && !widens) {
          found.add(`${file}:${line(source, node)}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

/**
 * @param {ts.SourceFile} source
 * @param {ts.Node} node
 */
function line(source, node) {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/**
 * The dependencies a manifest names, as one comparable string, or null when it
 * cannot be read.
 * @param {string} manifest
 */
function dependencies(manifest) {
  try {
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    return JSON.stringify([pkg.dependencies ?? {}, pkg.devDependencies ?? {}]);
  } catch {
    return null;
  }
}

/**
 * What a grading step that runs the session's code is given: a home and temp
 * folder of the grade's own, node and the system's commands, and none of this
 * process's variables.
 * @param {string} gradeDir
 * @param {string} workspace
 */
export function gradeEnv(gradeDir, workspace) {
  const home = path.join(gradeDir, 'home');
  const tmp = path.join(gradeDir, 'tmp');
  fs.mkdirSync(home, {recursive: true});
  fs.mkdirSync(tmp, {recursive: true});
  return {
    HOME: home,
    LANG: 'en_US.UTF-8',
    PATH: [
      path.join(workspace, 'node_modules/.bin'),
      nodeBin(path.join(gradeDir, 'bin')),
      '/usr/bin',
      '/bin',
    ].join(':'),
    TMPDIR: tmp,
  };
}

/**
 * Grades one app workspace.
 * @param {{workspace: string, base: string, task: import('./tasks.mjs').Task, written: string[], gradeDir: string}} given
 * `written` is every file the session added or changed (from the start).
 * @returns {Promise<Grade>}
 */
export async function gradeApp({workspace, base, task, written, gradeDir}) {
  fs.mkdirSync(gradeDir, {recursive: true});
  /** @type {Check[]} */
  const checks = [];
  const own = dependencies(path.join(workspace, 'package.json'));
  const sameDependencies =
    own !== null && own === dependencies(path.join(base, 'package.json'));
  checks.push({
    name: 'no package added or removed',
    pass: sameDependencies,
    ...(sameDependencies
      ? {}
      : {
          note:
            own === null
              ? 'package.json cannot be read'
              : 'package.json names other dependencies than the app had',
        }),
  });
  // Graded against the packages as installed and the app's configuration,
  // whatever a session did to them. A file that is a link is replaced, not
  // written through.
  /** @type {string[]} */
  const restored = [];
  for (const file of APP_CONFIG) {
    const from = path.join(base, file);
    const to = path.join(workspace, file);
    const stat = fs.lstatSync(to, {throwIfNoEntry: false});
    if (
      stat === undefined ||
      !stat.isFile() ||
      !fs.readFileSync(from).equals(fs.readFileSync(to))
    ) {
      restored.push(file);
      if (stat !== undefined) {
        fs.rmSync(to, {force: true, recursive: true});
      }
      fs.copyFileSync(from, to);
    }
  }
  const aside = path.join(gradeDir, 'set-aside');
  for (const entry of fs.readdirSync(workspace)) {
    if (SHADOWING.test(entry) && !fs.existsSync(path.join(base, entry))) {
      fs.mkdirSync(aside, {recursive: true});
      fs.renameSync(path.join(workspace, entry), path.join(aside, entry));
      restored.push(entry);
    }
  }
  await copyTree(
    path.join(base, 'node_modules'),
    path.join(workspace, 'node_modules'),
  );
  const env = gradeEnv(gradeDir, workspace);
  try {
    return await gradeSteps({
      base,
      checks,
      env,
      gradeDir,
      restored,
      task,
      workspace,
      written,
    });
  } finally {
    // The session's set-aside files come back, whatever grading did.
    if (fs.existsSync(aside)) {
      for (const entry of fs.readdirSync(aside)) {
        fs.renameSync(path.join(aside, entry), path.join(workspace, entry));
      }
    }
  }
}

/**
 * The grade's checks after the workspace is set up: the type check, the cast
 * check, the task's own checks and the lint evidence.
 * @param {{base: string, checks: Check[], env: Record<string, string>, gradeDir: string, restored: string[], task: import('./tasks.mjs').Task, workspace: string, written: string[]}} given
 * @returns {Promise<Grade>}
 */
async function gradeSteps({
  checks,
  env,
  gradeDir,
  restored,
  task,
  workspace,
  written,
}) {
  const typecheck = await run(['tsc', '--noEmit', '-p', 'tsconfig.json'], {
    cwd: workspace,
    env,
    replaceEnv: true,
    timeoutMs: 300_000,
  });
  const typeErrors = typecheck.output
    .split('\n')
    .filter(text => /error TS\d+/.test(text));
  checks.push({
    name: 'type-checks',
    pass: typecheck.code === 0,
    ...(typecheck.code === 0
      ? {}
      : {note: typeErrors.slice(0, 5).join(' | ').slice(0, 600)}),
  });

  const ownFiles = written
    .filter(typed)
    .filter(file => fs.existsSync(path.join(workspace, file)));
  const loose = looseCode(
    new Map(
      ownFiles.map(file => [
        file,
        fs.readFileSync(path.join(workspace, file), 'utf8'),
      ]),
    ),
  );
  const toNodes = nodeCasts(workspace, ownFiles);
  const asserted = loose.filter(
    item =>
      item.kind === 'silenced' ||
      (item.kind === 'cast' && toNodes.has(`${item.file}:${item.line}`)),
  );
  checks.push({
    name: 'no node casts or silenced errors',
    pass: asserted.length === 0,
    ...(asserted.length === 0
      ? {}
      : {
          note: asserted
            .slice(0, 5)
            .map(item => item.where)
            .join(' | '),
        }),
  });

  /** @type {string[]} */
  let pageErrors = [];
  if (task.check === 'node') {
    checks.push(...(await nodeChecks({env, gradeDir, task, workspace})));
  } else {
    const browser = await oneAtATime(() =>
      browserChecks({env, gradeDir, task, workspace}),
    );
    checks.push(...browser.checks);
    pageErrors = browser.pageErrors;
  }

  const lint = await lintCounts(workspace, env);
  const failed = checks.find(check => !check.pass);
  return {
    checks,
    failure: failed === undefined ? null : failed.name,
    lint,
    loose: loose
      .filter(item => !asserted.includes(item) && item.kind !== 'silenced')
      .map(item => item.where),
    pageErrors,
    passed: failed === undefined,
    restored,
  };
}

/**
 * Bundles the modules a task's check imports, with the Lexical packages the
 * app installed, into one file, so the check and the app share one copy of
 * `lexical`. Then runs the check in a process of its own, under jsdom, and
 * reads its result over IPC. The result must name exactly the checks the task
 * declares.
 * @param {{workspace: string, task: import('./tasks.mjs').Task, gradeDir: string, env: Record<string, string>}} given
 * @returns {Promise<Check[]>}
 */
async function nodeChecks({workspace, task, gradeDir, env}) {
  const esbuild = await import('esbuild');
  const entry = Object.entries(task.expose)
    .map(([name, from]) => `export * as ${name} from ${JSON.stringify(from)};`)
    .join('\n');
  const bundle = path.join(gradeDir, 'bundle.mjs');
  try {
    await esbuild.build({
      bundle: true,
      conditions: ['development'],
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      outfile: bundle,
      platform: 'node',
      stdin: {contents: entry, loader: 'ts', resolveDir: workspace},
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [
      {
        name: 'the check can import the app',
        note: message.slice(0, 600),
        pass: false,
      },
    ];
  }
  const ran = await run(
    [
      process.execPath,
      path.join(HERE, 'check-runner.mjs'),
      bundle,
      task.checkFile,
    ],
    {cwd: workspace, env, ipc: true, replaceEnv: true, timeoutMs: 120_000},
  );
  const result =
    /** @type {{checks?: Check[], error?: string | null} | undefined} */ (
      ran.message
    );
  if (result === undefined) {
    return [
      {
        name: 'the check ran',
        note: ran.timedOut
          ? 'stopped after 2 minutes'
          : `it sent no result: ${ran.output.slice(-500)}`,
        pass: false,
      },
    ];
  }
  if (result.error) {
    return [{name: 'the check ran', note: result.error, pass: false}];
  }
  const got = (result.checks ?? []).map(check => check.name);
  if (
    got.length !== task.checks.length ||
    !task.checks.every(name => got.includes(name))
  ) {
    return [
      {
        name: 'the check ran',
        note: `it reported ${JSON.stringify(got)}, not the declared ${JSON.stringify(task.checks)}`,
        pass: false,
      },
    ];
  }
  return result.checks ?? [];
}

/** The browser check running now, which the next one waits for. */
let browserTurn = Promise.resolve();

/**
 * Runs browser checks one at a time, so that grades running beside each
 * other do not slow each other's pages down.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function oneAtATime(fn) {
  const result = browserTurn.then(fn);
  browserTurn = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/**
 * Builds the app, serves it from 127.0.0.1 and runs the task's steps in
 * headless Chromium. An uncaught error on the page fails the run.
 * @param {{workspace: string, task: import('./tasks.mjs').Task, gradeDir: string, env: Record<string, string>}} given
 * @returns {Promise<{checks: Check[], pageErrors: string[]}>}
 */
async function browserChecks({workspace, task, gradeDir, env}) {
  const built = await run(
    [
      'vite',
      'build',
      '--config',
      'vite.config.ts',
      '--outDir',
      path.join(gradeDir, 'dist'),
    ],
    {cwd: workspace, env, replaceEnv: true, timeoutMs: 300_000},
  );
  const dist = path.join(gradeDir, 'dist');
  if (built.code !== 0 || !fs.existsSync(path.join(dist, 'index.html'))) {
    return {
      checks: [{name: 'builds', note: built.output.slice(-600), pass: false}],
      pageErrors: [],
    };
  }
  /** @type {Check[]} */
  const checks = [{name: 'builds', pass: true}];
  const server = await serve(dist);
  /** @type {string[]} */
  const pageErrors = [];
  /** @type {import('playwright').Browser | null} */
  let browser = null;
  try {
    browser = await launchBrowser();
    // The app may write to the clipboard, which needs these on 127.0.0.1.
    const context = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    context.setDefaultTimeout(10_000);
    await context.route('**/*', route =>
      route.request().url().startsWith(server.url)
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    page.on('pageerror', error =>
      pageErrors.push(String(error.message).slice(0, 500)),
    );
    await page.goto(server.url, {waitUntil: 'load'});
    const steps = await loadCheck(task);
    checks.push(...(await runSteps(steps(page))));
    await page.screenshot({
      fullPage: true,
      path: path.join(gradeDir, 'final.png'),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    checks.push({
      name: 'the browser check ran',
      note: message.slice(0, 600),
      pass: false,
    });
  } finally {
    if (browser !== null) {
      await browser.close();
    }
    await server.close();
  }
  checks.push({
    name: 'no uncaught error on the page',
    pass: pageErrors.length === 0,
    ...(pageErrors.length === 0
      ? {}
      : {note: pageErrors.slice(0, 3).join(' | ')}),
  });
  return {checks, pageErrors};
}

/**
 * Headless Chromium. Inside an outer macOS sandbox (see confine.mjs) Chromium
 * cannot register the ports its child processes need, so it runs as one
 * process there, which is enough for a probe of a local page. The app base's
 * controls launch it this same way before any session starts.
 */
export async function launchBrowser() {
  const {chromium} = await import('playwright');
  return chromium.launch({
    args: insideOuterSandbox()
      ? ['--no-sandbox', '--single-process', '--no-zygote']
      : [],
  });
}

/**
 * Serves a built app from 127.0.0.1; unknown paths get index.html.
 * @param {string} root
 * @returns {Promise<{url: string, close: () => Promise<void>}>}
 */
function serve(root) {
  /** @type {Record<string, string>} */
  const types = {
    '.css': 'text/css',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
    if (
      !file.startsWith(root) ||
      !fs.existsSync(file) ||
      fs.statSync(file).isDirectory()
    ) {
      file = path.join(root, 'index.html');
    }
    response.setHeader(
      'content-type',
      types[path.extname(file)] ?? 'application/octet-stream',
    );
    fs.createReadStream(file).pipe(response);
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      resolve({
        close: () =>
          new Promise(done => {
            server.closeAllConnections();
            server.close(() => done(undefined));
          }),
        url: `http://127.0.0.1:${port}/`,
      });
    });
  });
}

/**
 * What `@lexical/eslint-plugin`'s recommended config and typescript-eslint
 * report: evidence for a person, never a verdict, since no session is told to
 * lint.
 * @param {string} workspace
 * @param {Record<string, string>} env
 * @returns {Promise<{errors: number, warnings: number} | null>}
 */
async function lintCounts(workspace, env) {
  const linted = await run(
    ['eslint', '.', '--config', 'eslint.config.js', '--format', 'json'],
    {cwd: workspace, env, replaceEnv: true, timeoutMs: 300_000},
  );
  try {
    const start = linted.output.indexOf('[');
    /** @type {{errorCount: number, warningCount: number}[]} */
    const files = JSON.parse(linted.output.slice(start));
    return {
      errors: files.reduce((sum, file) => sum + file.errorCount, 0),
      warnings: files.reduce((sum, file) => sum + file.warningCount, 0),
    };
  } catch {
    return null;
  }
}
