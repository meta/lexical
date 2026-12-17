/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Grades a repo workspace after a session: the change it left, checked by the
// task's own checks with the repository's own tools (Vitest, tsc, Flow), run
// from the base's installed packages with the base's configuration.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {gradeEnv} from './grade-app.mjs';
import {freshModules, repoChanges, repoDiff} from './stage-repo.mjs';
import {loadCheck} from './tasks.mjs';
import {listFiles, run} from './workspace.mjs';

/**
 * @typedef {import('./grade-app.mjs').Check} Check
 * @typedef {{code: number | null, passed: number, failed: number, broken: number, output: string}} TestRun
 * `broken` counts the test files that failed to load, whose tests never ran.
 */

/**
 * The repository's configuration for the tools a check runs, which every grade
 * uses as the base has it: a session that excluded its tests from Vitest, or
 * loosened TypeScript or Flow, would otherwise pass a check that stopped
 * asking. Folders stand for every file in them.
 */
export const REPO_CONFIG = [
  'vitest.config.mts',
  'vitest.setup.mts',
  'vitest.setup.node.mts',
  'scripts/vitest',
  'tsconfig.json',
  'tsconfig.test.json',
  '.flowconfig',
];

/**
 * Root files a tool reads before the repository's own configuration
 * (`vitest.config.ts` before `vitest.config.mts`): a session's are set aside
 * while grading runs, and put back after it.
 */
const SHADOWING = /^(?:vitest|vite)\.config\.[cm]?[jt]s$|^\.flowconfig\..+$/;

/** The dependency fields of a package.json. */
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/** A file under a `__tests__` folder: a test or a test's helper. */
export const inTests = (/** @type {string} */ file) =>
  /(^|\/)__tests__\//.test(file);

/** A file the repository runs as a test. */
export const isTest = (/** @type {string} */ file) =>
  inTests(file) && /\.test\.(ts|tsx|js|mjs)$/.test(file);

/**
 * The counts in a Vitest JSON report: tests that passed and failed, and test
 * files that failed to load, so none of their tests ran.
 * @param {string} reportFile
 * @returns {{passed: number, failed: number, broken: number}}
 */
export function vitestCounts(reportFile) {
  try {
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    /** @type {{status: string, assertionResults?: unknown[]}[]} */
    const files = report.testResults ?? [];
    return {
      broken: files.filter(
        file =>
          file.status === 'failed' &&
          (file.assertionResults ?? []).length === 0,
      ).length,
      failed: report.numFailedTests ?? 0,
      passed: report.numPassedTests ?? 0,
    };
  } catch {
    return {broken: 0, failed: 0, passed: 0};
  }
}

/**
 * What a repo task's check.mjs is given.
 * @typedef {object} RepoKit
 * @property {string} workspace
 * @property {string[]} changed every file the session added, changed or removed
 * @property {string[]} tests the test files among them that still exist
 * @property {() => Promise<string>} diff the change, as a unified diff
 * @property {(command: string[], timeoutMs?: number) => Promise<import('./workspace.mjs').RunResult>} run
 *   runs a command in the workspace; `vitest`, `tsc` and `flow` are the
 *   base's, whatever the session did to its own node_modules
 * @property {(files: string[]) => Promise<TestRun>} vitest runs test files with
 *   the repository's unit project
 * @property {() => void} addHidden applies the task's hidden.patch
 * @property {<T>(fn: () => Promise<T>) => Promise<T>} withoutSourceChanges runs
 *   `fn` with every file the session changed outside `__tests__` put back as
 *   it was at the start, then restores the session's change
 */

/**
 * Grades one repo workspace. The session's configuration files, which grading
 * replaces with the base's, are put back when it is done, so a regrade sees
 * the same workspace.
 * @param {{workspace: string, base: string, task: import('./tasks.mjs').Task, gradeDir: string}} given
 * @returns {Promise<import('./grade-app.mjs').Grade>}
 */
export async function gradeRepo({workspace, base, task, gradeDir}) {
  fs.mkdirSync(gradeDir, {recursive: true});
  // The base's installed packages, whatever the session did to its own: a
  // session's pnpm can remove them, and what a configuration loads comes
  // from them.
  await freshModules(
    base,
    workspace,
    path.join(gradeDir, 'session-node_modules'),
  );
  const changed = await repoChanges(workspace);
  /** @type {Check[]} */
  const checks = [];
  const manifests = await changedDependencies(workspace, changed);
  // The lockfile, and the workspace file whose catalog and overrides decide
  // versions, decide what is installed too.
  const installers = ['pnpm-lock.yaml', 'pnpm-workspace.yaml'].filter(file =>
    changed.includes(file),
  );
  const same = installers.length === 0 && manifests.length === 0;
  checks.push({
    name: 'no package added or removed',
    pass: same,
    ...(same
      ? {}
      : {
          note: `${[...installers, ...manifests].join(', ')} changed what is installed`,
        }),
  });
  const config = configFiles(base);
  /** @type {Map<string, Buffer | null>} */
  const sessionConfig = new Map();
  for (const file of config) {
    const from = path.join(base, file);
    const to = path.join(workspace, file);
    // A folder on the way that the session made a link is replaced, so the
    // copy is not written through it.
    unlinkParents(workspace, file);
    const stat = fs.lstatSync(to, {throwIfNoEntry: false});
    const theirs =
      stat !== undefined && stat.isFile() ? fs.readFileSync(to) : null;
    if (theirs === null || !theirs.equals(fs.readFileSync(from))) {
      sessionConfig.set(file, theirs);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      // A link or a folder is replaced, not written through.
      fs.rmSync(to, {force: true, recursive: true});
      fs.copyFileSync(from, to);
    }
  }
  const aside = path.join(gradeDir, 'set-aside');
  for (const entry of fs.readdirSync(workspace)) {
    if (SHADOWING.test(entry) && !fs.existsSync(path.join(base, entry))) {
      fs.mkdirSync(aside, {recursive: true});
      fs.renameSync(path.join(workspace, entry), path.join(aside, entry));
      sessionConfig.set(entry, null);
    }
  }
  // The tools come from the base's node_modules, first on PATH.
  const env = gradeEnv(gradeDir, base);
  /** @type {(command: string[], timeoutMs?: number) => Promise<import('./workspace.mjs').RunResult>} */
  const inWorkspace = (command, timeoutMs = 900_000) =>
    run(command, {cwd: workspace, env, replaceEnv: true, timeoutMs});
  let reports = 0;
  let hiddenAdded = false;
  /** @type {RepoKit} */
  const kit = {
    addHidden: () => {
      if (task.hidden !== null) {
        hiddenAdded = true;
        execFileSync('git', ['apply', '--whitespace=nowarn', task.hidden], {
          cwd: workspace,
        });
      }
    },
    changed,
    diff: () => repoDiff(workspace),
    run: inWorkspace,
    tests: changed.filter(
      file => isTest(file) && fs.existsSync(path.join(workspace, file)),
    ),
    vitest: async files => {
      const reportFile = path.join(gradeDir, `vitest-${++reports}.json`);
      const ran = await inWorkspace([
        'vitest',
        'run',
        '--config',
        'vitest.config.mts',
        '--project',
        'unit',
        '--reporter=json',
        `--outputFile=${reportFile}`,
        ...files,
      ]);
      return {...vitestCounts(reportFile), code: ran.code, output: ran.output};
    },
    withoutSourceChanges: fn => withoutSourceChanges(workspace, changed, fn),
    workspace,
  };
  const check = await loadCheck(task);
  try {
    checks.push(...(await check(kit)));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    checks.push({
      name: 'the check ran',
      note: message.slice(0, 600),
      pass: false,
    });
  } finally {
    // The hidden files leave again, and the session's configuration comes
    // back, so a regrade sees only the session's change.
    if (task.hidden !== null && hiddenAdded) {
      for (const file of patchedFiles(task.hidden)) {
        fs.rmSync(path.join(workspace, file), {force: true});
      }
    }
    for (const [file, theirs] of sessionConfig) {
      const to = path.join(workspace, file);
      if (fs.existsSync(path.join(aside, file))) {
        fs.renameSync(path.join(aside, file), to);
      } else if (theirs === null) {
        fs.rmSync(to, {force: true});
      } else {
        fs.rmSync(to, {force: true});
        fs.writeFileSync(to, theirs);
      }
    }
  }
  const failed = checks.find(item => !item.pass);
  return {
    checks,
    failure: failed === undefined ? null : failed.name,
    lint: null,
    loose: [],
    pageErrors: [],
    passed: failed === undefined,
    restored: [...sessionConfig.keys()],
  };
}

/**
 * The package.json files whose dependency fields the session changed, from the
 * start commit: a dependency added there, with or without the lockfile,
 * changes what is installed.
 * @param {string} workspace
 * @param {string[]} changed
 * @returns {Promise<string[]>}
 */
async function changedDependencies(workspace, changed) {
  /** @param {string | null} text */
  const fields = text => {
    if (text === null) {
      // No package.json declares no dependencies.
      return JSON.stringify(DEPENDENCY_FIELDS.map(() => ({})));
    }
    try {
      const pkg = JSON.parse(text);
      return JSON.stringify(DEPENDENCY_FIELDS.map(field => pkg[field] ?? {}));
    } catch {
      return 'unreadable';
    }
  };
  const start = (
    await run(['git', 'rev-list', '--max-parents=0', 'HEAD'], {cwd: workspace})
  ).output.trim();
  /** @type {string[]} */
  const found = [];
  for (const file of changed.filter(
    name => path.basename(name) === 'package.json',
  )) {
    const before = await run(['git', 'show', `${start}:${file}`], {
      cwd: workspace,
    });
    const now = path.join(workspace, file);
    if (
      fields(before.code === 0 ? before.output : null) !==
      fields(fs.existsSync(now) ? fs.readFileSync(now, 'utf8') : null)
    ) {
      found.push(file);
    }
  }
  return found;
}

/**
 * Removes any link among the folders between a workspace and one of its files.
 * @param {string} workspace
 * @param {string} file a path from the workspace
 */
function unlinkParents(workspace, file) {
  const parts = path
    .dirname(file)
    .split(path.sep)
    .filter(part => part !== '.');
  let at = workspace;
  for (const part of parts) {
    at = path.join(at, part);
    const stat = fs.lstatSync(at, {throwIfNoEntry: false});
    if (stat !== undefined && !stat.isDirectory()) {
      fs.rmSync(at, {force: true, recursive: true});
    }
  }
}

/**
 * The files a patch adds or changes, as paths from the folder it applies to.
 * @param {string} patch
 * @returns {string[]}
 */
export function patchedFiles(patch) {
  return [...fs.readFileSync(patch, 'utf8').matchAll(/^\+\+\+ b\/(.+)$/gm)].map(
    match => match[1],
  );
}

/**
 * Every configuration file of REPO_CONFIG the base has, folders expanded.
 * @param {string} base
 * @returns {string[]}
 */
function configFiles(base) {
  return REPO_CONFIG.flatMap(entry => {
    const full = path.join(base, entry);
    if (!fs.existsSync(full)) {
      return [];
    }
    return fs.statSync(full).isDirectory()
      ? listFiles(full, []).map(file => path.join(entry, file))
      : [entry];
  });
}

/**
 * Runs `fn` with the session's changes outside `__tests__` undone, then puts
 * them back: the session's tree, index and commits are as they were. A test
 * the session wrote, and any helper it added beside its tests, stay.
 * @template T
 * @param {string} workspace
 * @param {string[]} changed
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withoutSourceChanges(workspace, changed, fn) {
  /** @param {string[]} args */
  const git = async args => {
    const ran = await run(['git', ...args], {cwd: workspace});
    if (ran.code !== 0) {
      throw new Error(
        `git ${args.join(' ')} failed:\n${ran.output.slice(-1000)}`,
      );
    }
    return ran.output.trim();
  };
  const identity = [
    '-c',
    'user.name=Lexical evals',
    '-c',
    'user.email=evals@lexical.invalid',
  ];
  const start = await git(['rev-list', '--max-parents=0', 'HEAD']);
  const head = await git(['rev-parse', 'HEAD']);
  await git(['add', '-A']);
  await git([
    ...identity,
    'commit',
    '-q',
    '--no-verify',
    '--allow-empty',
    '-m',
    'session',
  ]);
  const session = await git(['rev-parse', 'HEAD']);
  try {
    for (const file of changed.filter(name => !inTests(name))) {
      const existed = await run(['git', 'cat-file', '-e', `${start}:${file}`], {
        cwd: workspace,
      });
      if (existed.code === 0) {
        await git(['checkout', start, '--', file]);
      } else {
        fs.rmSync(path.join(workspace, file), {force: true});
      }
    }
    return await fn();
  } finally {
    await git(['checkout', session, '--', '.']);
    for (const file of changed) {
      const kept = await run(['git', 'cat-file', '-e', `${session}:${file}`], {
        cwd: workspace,
      });
      if (kept.code !== 0) {
        fs.rmSync(path.join(workspace, file), {force: true});
      }
    }
    // Back to the session's own last commit, with its change in the index as
    // repoChanges left it.
    await git(['reset', '-q', '--soft', head]);
  }
}
