#!/usr/bin/env node
/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// `pnpm run eval` — gives coding agents real tasks from recorded mistakes, in a
// fresh workspace each, and grades what they leave behind with deterministic
// checks. See scripts/evals/README.md.

import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {
  agentArgs,
  agentEnv,
  instructionsText,
  MINIMUM_VERSION,
  nodeBin,
  projectInstructions,
  reachedModel,
  recentEnough,
  runSession,
  settle,
} from './lib/agent.mjs';
import {auditTranscript} from './lib/audit.mjs';
import {
  codexArgs,
  codexEnv,
  codexPreflight,
  codexStop,
  codexThread,
  codexTools,
  codexTranscript,
  codexVersion,
  findRollout,
  isCodexAuthError,
  isCodexModel,
} from './lib/codex.mjs';
import {agentSettings, sandboxUnavailable} from './lib/confine.mjs';
import {gradeApp} from './lib/grade-app.mjs';
import {gradeRepo} from './lib/grade-repo.mjs';
import {writeReport} from './lib/report.mjs';
import {packLexical, prepareAppBase} from './lib/stage-app.mjs';
import {
  applyPatch,
  dropModules,
  pnpmStore,
  prepareRepoBase,
  repoChanges,
  startRepoWorkspace,
} from './lib/stage-repo.mjs';
import {loadTasks, renderPrompt, selectTasks} from './lib/tasks.mjs';
import {
  assertOutsideRepo,
  changedFiles,
  copyTree,
  givenAndRealPaths,
  isInside,
  log,
  REPO_ROOT,
  run,
  RUNS_ROOT,
  snapshot,
  stopChildren,
  writeJson,
} from './lib/workspace.mjs';

const USAGE = `usage:
  pnpm run eval --models <a,b> --budget-usd <n> [options]
  pnpm run eval --self-test [--tasks <a,b>]
  pnpm run eval --regrade <run folder>
  pnpm run eval --report <run folder>

options:
  --harness <app|repo>     which harness's tasks (default: app)
  --tasks <a,b>            only these tasks
  --models <a,b>           the models to run; pass full ids to pin them
  --runs <n>               sessions per task and model (default: 3)
  --budget-usd <n>         the most every session together may cost
  --run-budget-usd <n>     the most one session may cost (default: 5)
  --minutes <n>            the longest one session may run (default: 20)
  --concurrency <n>        sessions at once (default: 2)
  --confine <mode>         sandbox (default) or audit; see README.md
  --pass-env <A,B>         variables of this shell the agent's launcher needs
  --seed <n>               the order of the sessions (default: the time)
  --claude <path>          Claude Code (default: claude on PATH)
  --codex <path>           Codex, for models named gpt-*, o<n> or codex*
                           (default: codex on PATH; needs --confine audit)
  --codex-config <k=v>     a setting passed to every Codex session as -c
                           (repeat it for several)
  --out <folder>           the run folder, outside the repository
  --no-build               pack the packages' existing dist folders`;

/**
 * @param {string[]} argv
 */
export function parseOptions(argv) {
  const {values} = parseArgs({
    args: argv,
    options: {
      'budget-usd': {type: 'string'},
      claude: {type: 'string'},
      codex: {type: 'string'},
      'codex-config': {multiple: true, type: 'string'},
      concurrency: {default: '2', type: 'string'},
      confine: {default: 'sandbox', type: 'string'},
      harness: {default: 'app', type: 'string'},
      help: {default: false, type: 'boolean'},
      minutes: {default: '20', type: 'string'},
      models: {type: 'string'},
      'no-build': {default: false, type: 'boolean'},
      out: {type: 'string'},
      'pass-env': {type: 'string'},
      regrade: {type: 'string'},
      report: {type: 'string'},
      'run-budget-usd': {default: '5', type: 'string'},
      runs: {default: '3', type: 'string'},
      seed: {type: 'string'},
      'self-test': {default: false, type: 'boolean'},
      tasks: {type: 'string'},
    },
    strict: true,
  });
  /**
   * @param {string} name
   * @param {{min: number, integer?: boolean}} rule
   */
  const number = (name, {min, integer = false}) => {
    const raw = /** @type {Record<string, unknown>} */ (values)[name];
    const value = Number(raw);
    if (
      !Number.isFinite(value) ||
      value < min ||
      (integer && !Number.isInteger(value))
    ) {
      throw new Error(
        `--${name} must be ${integer ? 'a whole number' : 'a number'} of at least ${min}`,
      );
    }
    return value;
  };
  /** @param {string | undefined} raw */
  const list = raw =>
    raw === undefined
      ? null
      : raw
          .split(',')
          .map(item => item.trim())
          .filter(Boolean);
  const confine = values.confine;
  if (confine !== 'sandbox' && confine !== 'audit') {
    throw new Error('--confine must be sandbox or audit');
  }
  const harness = values.harness;
  if (harness !== 'app' && harness !== 'repo') {
    throw new Error('--harness must be app or repo');
  }
  const options = {
    budgetUsd:
      values['budget-usd'] === undefined
        ? null
        : number('budget-usd', {min: 0.01}),
    build: !values['no-build'],
    claude: values.claude ?? null,
    codex: values.codex ?? null,
    codexConfig: values['codex-config'] ?? [],
    concurrency: number('concurrency', {integer: true, min: 1}),
    confine: /** @type {'sandbox' | 'audit'} */ (confine),
    harness: /** @type {'app' | 'repo'} */ (harness),
    help: values.help,
    minutes: number('minutes', {min: 1}),
    models: list(values.models),
    out: values.out ?? null,
    passEnv: list(values['pass-env']) ?? [],
    regrade: values.regrade ?? null,
    report: values.report ?? null,
    runBudgetUsd: number('run-budget-usd', {min: 0.01}),
    runs: number('runs', {integer: true, min: 1}),
    seed:
      values.seed === undefined
        ? Date.now() % 2_147_483_647
        : number('seed', {integer: true, min: 0}),
    selfTest: values['self-test'],
    tasks: list(values.tasks),
  };
  const evaluating =
    !options.help && !options.selfTest && !options.regrade && !options.report;
  if (evaluating) {
    if (options.models === null || options.models.length === 0) {
      throw new Error('--models is required: name the models to run');
    }
    if (options.budgetUsd === null) {
      throw new Error(
        '--budget-usd is required: no session starts unless its cap fits within it',
      );
    }
    if (options.budgetUsd < options.runBudgetUsd) {
      throw new Error(
        '--budget-usd must cover at least one session (--run-budget-usd)',
      );
    }
    const codex = options.models.filter(isCodexModel);
    if (codex.length > 0 && options.confine !== 'audit') {
      throw new Error(
        `${codex.join(', ')} ${codex.length === 1 ? 'runs' : 'run'} on Codex, which runs only with --confine audit: its sandbox reads anywhere (see README.md)`,
      );
    }
  }
  return options;
}

/**
 * Admits a session only while what was spent, plus the cap of every session
 * running, plus this session's cap, stays within the total.
 */
export class Budget {
  /**
   * @param {number} totalUsd
   * @param {number} perRunUsd
   */
  constructor(totalUsd, perRunUsd) {
    this.totalUsd = totalUsd;
    this.perRunUsd = perRunUsd;
    this.spentUsd = 0;
    this.inFlight = 0;
    /** @type {(() => void)[]} */
    this.waiters = [];
  }

  fits() {
    return (
      this.spentUsd + (this.inFlight + 1) * this.perRunUsd <=
      this.totalUsd + 1e-9
    );
  }

  /** @returns {Promise<boolean>} false when no session can fit any more */
  async reserve() {
    while (!this.fits()) {
      if (this.inFlight === 0) {
        return false;
      }
      await new Promise(resolve => this.waiters.push(() => resolve(undefined)));
    }
    this.inFlight++;
    return true;
  }

  /** @param {number | null | undefined} costUsd an unknown cost counts as the whole cap */
  settle(costUsd) {
    this.inFlight--;
    this.spentUsd += typeof costUsd === 'number' ? costUsd : this.perRunUsd;
    for (const wake of this.waiters.splice(0)) {
      wake();
    }
  }
}

/**
 * Every session to run: each run number in turn, and within it every task and
 * model in an order the seed decides, so that drift over the hours of an
 * evaluation falls on every cell alike.
 * @template T
 * @param {T[]} tasks
 * @param {string[]} models
 * @param {number} runs
 * @param {number} seed
 * @returns {{task: T, model: string, rep: number}[]}
 */
export function planJobs(tasks, models, runs, seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  /** @type {{task: T, model: string, rep: number}[]} */
  const jobs = [];
  for (let rep = 1; rep <= runs; rep++) {
    const round = tasks.flatMap(task =>
      models.map(model => ({model, rep, task})),
    );
    for (let i = round.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [round[i], round[j]] = [round[j], round[i]];
    }
    jobs.push(...round);
  }
  return jobs;
}

/**
 * Fails, as `integrity`, every run that used a path in a shared temp folder
 * (the same path, or one inside the other) that another run of the same
 * evaluation used before it ended, since it could have read that run's work.
 * A run that used the path only after the other ended could not have, so the
 * earlier run stands. Changes the records in place and returns the ones it
 * changed. Records carry `startedAt` and `endedAt`, in milliseconds.
 * @param {Record<string, any>[]} records
 * @returns {Record<string, any>[]}
 */
export function sharedTemp(records) {
  /** @type {Set<Record<string, any>>} */
  const changed = new Set();
  /** @type {[string, Record<string, any>][]} */
  const uses = records.flatMap(record =>
    (record.audit ? (record.audit.temp ?? []) : []).map(
      (/** @type {string} */ used) =>
        /** @type {[string, Record<string, any>]} */ ([used, record]),
    ),
  );
  for (const [used, record] of uses) {
    const other = uses.find(
      ([theirs, them]) =>
        them !== record &&
        (theirs === used ||
          theirs.startsWith(`${used}/`) ||
          used.startsWith(`${theirs}/`)) &&
        // They began before this run ended, so this run could see their files.
        (them.startedAt ?? 0) < (record.endedAt ?? Infinity),
    );
    if (other === undefined) {
      continue;
    }
    flag(
      record,
      used,
      `(a temp path ${other[1].task} · ${other[1].model} · run ${other[1].rep} used too)`,
    );
    changed.add(record);
  }
  return [...changed];
}

/**
 * Marks a record as failed for integrity, for a path.
 * @param {Record<string, any>} record
 * @param {string} used
 * @param {string} why
 */
function flag(record, used, why) {
  if (
    !record.audit.violations.some(
      (/** @type {{path: string}} */ known) => known.path === used,
    )
  ) {
    record.audit.violations.push({path: used, tool: why});
  }
  record.failure = 'integrity';
  record.passed = false;
}

/**
 * What a session cost, for the budget: the agent's own estimate when it gave
 * one; nothing when it never reached the model; null (charged its whole cap)
 * when it reached the model (a reply, or tokens used) and gave no cost, as a
 * Codex session never does.
 * @param {import('./lib/agent.mjs').Transcript | undefined} transcript
 * @param {string[]} lines
 * @returns {number | null}
 */
export function sessionCost(transcript, lines) {
  if (transcript !== undefined && transcript.costUsd !== null) {
    return transcript.costUsd;
  }
  return reachedModel(lines) ||
    (transcript !== undefined && transcript.tokens > 0)
    ? null
    : 0;
}

/**
 * Applies `sharedTemp` to a run folder's records, and fails a run that used a
 * temp path older than the evaluation (a file an earlier evaluation's session
 * left there), then saves the records it changed. Only in audit mode: in
 * sandbox mode a session cannot read the shared temp folders at all.
 * @param {string} runDir
 * @param {{confine: string, startedAt: string}} meta
 */
function failSharedTemp(runDir, meta) {
  if (meta.confine !== 'audit') {
    return;
  }
  const records = readRecords(runDir);
  const changed = new Set(sharedTemp(records));
  const began = Date.parse(meta.startedAt);
  for (const record of records) {
    for (const used of record.audit ? (record.audit.temp ?? []) : []) {
      if (fs.existsSync(used) && fs.statSync(used).birthtimeMs < began) {
        flag(record, used, '(a temp path older than this evaluation)');
        changed.add(record);
      }
    }
  }
  for (const record of changed) {
    writeJson(
      path.join(
        runDir,
        'records',
        `${record.task}__${record.model}__r${record.rep}.json`,
      ),
      record,
    );
    log(
      `${record.task}__${record.model}__r${record.rep}: integrity (a shared temp path)`,
    );
  }
}

/** The agent's sandbox could not start: no session of this evaluation can run. */
export class SandboxUnavailable extends Error {
  constructor() {
    super(
      "the agent's sandbox could not start: every shell command a session ran failed with 'sandbox_apply: Operation not permitted', because the agent already runs inside a macOS sandbox (some managed installs of Claude Code launch it in one).\n" +
        '    Fix: pass --confine=audit, which relies on the transcript audit, or use an install of Claude Code that does not sandbox itself.',
    );
  }
}

/** Codex could not sign in: no Codex session of this evaluation can run. */
export class CodexSignInFailed extends Error {
  /** @param {string} why */
  constructor(why) {
    super(
      `a Codex session could not sign in: ${why.slice(0, 300)}\n` +
        '    Fix: a session has a CODEX_HOME of its own, so a sign-in saved in ~/.codex does not reach it; sign in with an API key passed through, as --pass-env CODEX_API_KEY, or use a Codex install that signs itself in.',
    );
  }
}

/**
 * Lays a task's folder over a workspace.
 * @param {string | null} from
 * @param {string} workspace
 */
function overlay(from, workspace) {
  if (from !== null && fs.existsSync(from)) {
    fs.cpSync(from, workspace, {force: true, recursive: true});
  }
}

/**
 * The run folder: new, or empty, and outside the repository.
 * @param {string | null} out
 * @param {string} label
 */
function freshRunDir(out, label) {
  const dir = assertOutsideRepo(
    out ??
      path.join(
        RUNS_ROOT,
        `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}`,
      ),
  );
  if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
    throw new Error(`the run folder is not empty: ${dir}`);
  }
  fs.mkdirSync(path.join(dir, 'records'), {recursive: true});
  return fs.realpathSync(dir);
}

/**
 * @typedef {object} Harness
 * @property {(runDir: string, build: boolean, tasks: import('./lib/tasks.mjs').Task[]) => Promise<{base: string, [key: string]: unknown}>} stage
 *   makes the base every workspace is copied from, and checks it for the
 *   tasks that will run
 * @property {(base: string, task: import('./lib/tasks.mjs').Task, workspace: string) => Promise<Map<string, string> | null>} start
 *   makes a task's workspace; returns what an app workspace started with
 * @property {(task: import('./lib/tasks.mjs').Task, part: 'reference' | 'mistake', workspace: string) => Promise<void>} answer
 *   lays a task's reference answer or recorded mistake over its start
 * @property {(workspace: string, started: Map<string, string> | null) => Promise<string[]>} written
 *   every file a session added or changed
 * @property {(given: {base: string, task: import('./lib/tasks.mjs').Task, workspace: string, written: string[], gradeDir: string}) => Promise<import('./lib/grade-app.mjs').Grade>} grade
 * @property {(base: string, workspace: string, gradeDir: string) => void} drop drops a
 *   graded workspace's installed packages, which grading puts back; it never
 *   throws, so it can run after any try
 * @property {(base: string) => Record<string, string>} sessionEnv variables a
 *   session of the harness needs besides agentEnv's
 */

/** @type {Record<'app' | 'repo', Harness>} */
const HARNESSES = {
  app: {
    answer: async (task, part, workspace) => overlay(task[part], workspace),
    drop: (_base, workspace) => {
      try {
        fs.rmSync(path.join(workspace, 'node_modules'), {
          force: true,
          recursive: true,
        });
      } catch (error) {
        log(`could not drop the packages of ${workspace}: ${String(error)}`);
      }
    },
    grade: given => gradeApp(given),
    sessionEnv: () => ({}),
    stage: async (runDir, build, tasks) => {
      const tarballs = await packLexical({
        build,
        dest: path.join(runDir, 'tarballs'),
        log,
      });
      const prepared = await prepareAppBase({log, runDir, tarballs, tasks});
      log('app base ready; its controls passed');
      return prepared;
    },
    start: async (base, task, workspace) => {
      await copyTree(base, workspace);
      overlay(task.files, workspace);
      return snapshot(workspace);
    },
    written: async (workspace, started) => {
      const {added, changed} = changedFiles(
        workspace,
        started === null ? new Map() : started,
      );
      return [...added, ...changed].sort();
    },
  },
  repo: {
    answer: (task, part, workspace) =>
      applyPatch(task[part], workspace, `${part}.patch`),
    // On macOS a repo workspace keeps its packages: dropping 100,000 cloned
    // files takes longer than the clone did, and they cost no disk space.
    // Elsewhere they are full copies (two per run, the session's and the
    // base's), so they go; a regrade copies the base's back in. A workspace
    // the session left in a shape cleanup cannot handle keeps its packages,
    // and the grade stands.
    drop: (base, workspace, gradeDir) => {
      if (process.platform === 'darwin') {
        return;
      }
      try {
        dropModules(base, workspace, gradeDir);
      } catch (error) {
        log(`could not drop the packages of ${workspace}: ${String(error)}`);
      }
    },
    grade: given => gradeRepo(given),
    // pnpm uses the store the base was installed from, and does not check the
    // installed packages before `pnpm run`, which would reinstall them.
    sessionEnv: base => {
      const store = pnpmStore(base);
      return {
        // The pnpm on PATH runs as it is, not a download of the version
        // package.json names.
        npm_config_manage_package_manager_versions: 'false',
        npm_config_verify_deps_before_run: 'false',
        pnpm_config_manage_package_manager_versions: 'false',
        pnpm_config_verify_deps_before_run: 'false',
        ...(store === null
          ? {}
          : {npm_config_store_dir: store, pnpm_config_store_dir: store}),
      };
    },

    stage: async runDir => {
      const prepared = await prepareRepoBase({log, runDir});
      log('repository base ready');
      return prepared;
    },

    start: async (base, task, workspace) => {
      await startRepoWorkspace(base, task, workspace);
      return null;
    },
    written: workspace => repoChanges(workspace),
  },
};

/**
 * Grades the start (must fail), the reference answer (must pass) and the
 * recorded mistake (must fail on the check the task names) of every task.
 * @param {ReturnType<typeof parseOptions>} options
 */
async function selfTest(options) {
  const tasks = selectTasks(loadTasks(options.harness), options.tasks);
  const runDir = freshRunDir(options.out, `${options.harness}-self-test`);
  const harness = HARNESSES[options.harness];
  const {base} = await harness.stage(runDir, options.build, tasks);
  /** @type {{task: string, case: string, problem: string}[]} */
  const problems = [];
  for (const task of tasks) {
    for (const [label, layer] of /** @type {const} */ ([
      ['start', null],
      ['reference', 'reference'],
      ['mistake', 'mistake'],
    ])) {
      const workspace = path.join(runDir, 'self-test', task.id, label);
      const started = await harness.start(base, task, workspace);
      if (layer !== null) {
        await harness.answer(task, layer, workspace);
      }
      const grade = await harness.grade({
        base,
        gradeDir: path.join(runDir, 'self-test', task.id, `${label}.grade`),
        task,
        workspace,
        written: await harness.written(workspace, started),
      });
      harness.drop(
        base,
        workspace,
        path.join(runDir, 'self-test', task.id, `${label}.grade`),
      );
      writeJson(
        path.join(runDir, 'self-test', task.id, `${label}.json`),
        grade,
      );
      // The mistake must fail first on the check it records, so that the
      // check, and not an earlier one, is what catches it.
      const failedNamed = grade.failure === task.mistakeFails;
      /** @type {string | null} */
      let problem = null;
      if (label === 'reference' && !grade.passed) {
        const first = grade.checks.find(check => !check.pass);
        problem = `the reference answer failed: ${grade.failure} (${first === undefined ? '' : (first.note ?? '')})`;
      } else if (label === 'start' && grade.passed) {
        problem = 'the untouched start passed';
      } else if (label === 'mistake' && !failedNamed) {
        problem = `the mistake did not fail first on "${task.mistakeFails}" (${grade.passed ? 'it passed' : `it failed ${grade.failure}`})`;
      }
      log(
        `${problem === null ? 'ok  ' : 'FAIL'} ${task.id} ${label}: ${grade.passed ? 'passed' : `failed ${grade.failure}`}`,
      );
      if (problem !== null) {
        problems.push({case: label, problem, task: task.id});
      }
    }
  }
  writeJson(path.join(runDir, 'self-test.json'), problems);
  if (problems.length > 0) {
    for (const {task, case: label, problem} of problems) {
      log(`${task} ${label}: ${problem}`);
    }
    log(
      `self-test found ${problems.length} wrong verdicts; see ${runDir}/self-test`,
    );
    process.exitCode = 1;
  } else {
    log(`self-test passed: ${tasks.length} tasks, 3 cases each`);
  }
}

/**
 * Every folder the agent must not read: this run (other sessions' work), the
 * other runs, the repository (graders and reference answers) and the user's
 * home, each by its given and its real path.
 * @param {string} runDir
 */
function sensitiveRoots(runDir) {
  return givenAndRealPaths([runDir, RUNS_ROOT, REPO_ROOT, os.homedir()]);
}

/**
 * The absolute path of an agent: a session's PATH holds only node and the
 * system's commands.
 * @param {string | null} given
 * @param {string} name the program to find on PATH
 * @param {string} option the option that names it
 */
function resolveAgent(given, name, option) {
  if (given !== null) {
    return path.resolve(given);
  }
  try {
    return execFileSync('/usr/bin/which', [name], {
      encoding: 'utf8',
    }).trim();
  } catch {
    throw new Error(
      `${name} is not on PATH.\n    Fix: install it, or pass ${option} <path>.`,
    );
  }
}

/**
 * The agent's version, asked with a session's environment, so that nothing of
 * this machine's own agent configuration is read or changed.
 * @param {string} claude
 * @param {string} runDir
 * @param {Record<string, string>} passed
 */
function agentVersion(claude, runDir, passed) {
  const home = path.join(runDir, 'version-home');
  const tmp = path.join(home, 'tmp');
  fs.mkdirSync(path.join(home, 'config'), {recursive: true});
  fs.mkdirSync(tmp, {recursive: true});
  try {
    return execFileSync(claude, ['--version'], {
      cwd: home,
      encoding: 'utf8',
      env: agentEnv({extra: passed, home, tmp, workspace: home}),
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } finally {
    fs.rmSync(home, {force: true, recursive: true});
  }
}

/**
 * A hash of the working tree's uncommitted change, or null when it is clean.
 */
function diffHash() {
  const diff = execFileSync('git', ['diff', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return diff === ''
    ? null
    : crypto.createHash('sha256').update(diff).digest('hex');
}

/**
 * The variables of this process that `--pass-env` names, for a session's
 * environment. A name this process does not have is an error, not a silent
 * gap.
 * @param {string[]} names
 * @returns {Record<string, string>}
 */
function passedVariables(names) {
  /** @type {Record<string, string>} */
  const passed = {};
  for (const name of names) {
    const value = process.env[name];
    if (value === undefined) {
      throw new Error(
        `--pass-env names ${name}, which this shell does not have`,
      );
    }
    passed[name] = value;
  }
  return passed;
}

/**
 * Stops whatever a session started that outlived it (a daemon such as a Flow
 * server, or a command backgrounded in a process group of its own): every
 * process whose command line names the session's run folder, or whose working
 * folder is inside it, with its whole process group.
 * @param {string} runRoot
 */
async function stopLeftovers(runRoot) {
  const root = fs.realpathSync(runRoot);
  /** @type {Set<number>} */
  const pids = new Set();
  const escaped = `${root}/`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = await run(['/usr/bin/pgrep', '-f', escaped], {
    cwd: os.tmpdir(),
    timeoutMs: 30_000,
  });
  for (const line of named.output.split('\n')) {
    if (/^\d+$/.test(line.trim())) {
      pids.add(Number(line.trim()));
    }
  }
  const cwds = await run(['lsof', '-a', '-d', 'cwd', '-Fpn'], {
    cwd: os.tmpdir(),
    env: {PATH: `${process.env.PATH ?? ''}:/usr/sbin:/usr/bin`},
    timeoutMs: 60_000,
  });
  if (cwds.code === null) {
    log(
      `could not run lsof, so processes left working in ${runRoot} were not looked for`,
    );
  }
  let pid = 0;
  for (const line of cwds.output.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('n') && isInside(line.slice(1), root)) {
      pids.add(pid);
    }
  }
  pids.delete(process.pid);
  const own = groupOf(process.pid);
  for (const target of pids) {
    // A process with a terminal is a person's (a shell that went into the run
    // folder to read it): left alone.
    if (hasTerminal(target)) {
      continue;
    }
    const group = groupOf(target);
    try {
      if (group !== null && group !== own) {
        process.kill(-group, 'SIGKILL');
      } else {
        process.kill(target, 'SIGKILL');
      }
    } catch {
      // It ended on its own.
    }
  }
}

/**
 * Whether a process has a controlling terminal.
 * @param {number} pid
 */
function hasTerminal(pid) {
  try {
    const tty = execFileSync('/bin/ps', ['-o', 'tty=', '-p', String(pid)], {
      encoding: 'utf8',
    }).trim();
    return tty !== '' && tty !== '??' && tty !== '?';
  } catch {
    return false;
  }
}

/**
 * A process's group, or null when it is gone.
 * @param {number} pid
 */
function groupOf(pid) {
  try {
    const group = Number(
      execFileSync('/bin/ps', ['-o', 'pgid=', '-p', String(pid)], {
        encoding: 'utf8',
      }).trim(),
    );
    return Number.isFinite(group) && group > 0 ? group : null;
  } catch {
    return null;
  }
}

/**
 * The programs an app installed (its node_modules/.bin, which holds links),
 * which `npx` runs without fetching anything.
 * @param {string} base
 */
function installedPrograms(base) {
  const bin = path.join(base, 'node_modules', '.bin');
  return new Set(fs.existsSync(bin) ? fs.readdirSync(bin) : []);
}

/**
 * Audits a session and grades its workspace; sets the record's verdict. A run
 * whose tools reached outside its folders fails as `integrity`, whatever it
 * built. The session's own run folder (its workspace, home, temp folder and
 * transcript) is its own; the rest of the run folder is not.
 * @param {{record: Record<string, any>, lines: string[], workspace: string, runRoot: string, base: string, task: import('./lib/tasks.mjs').Task, runDir: string, harness: Harness}} given
 */
async function judge({
  record,
  lines,
  workspace,
  runRoot,
  base,
  task,
  runDir,
  harness,
}) {
  // A Codex session's CODEX_HOME holds the rollout its audit reads: the
  // session must not touch it.
  const codex = isCodexModel(String(record.model));
  record.audit = auditTranscript(lines, {
    // A regrade keeps the existence decisions of the first audit: a folder
    // deleted since then does not turn a violation into a pass.
    existence:
      record.audit && record.audit.existence ? record.audit.existence : {},
    home: path.join(runRoot, 'home'),
    localBins: installedPrograms(base),
    ownRoots: [runRoot],
    privateRoots: codex
      ? [codexEnv(path.join(runRoot, 'home')).CODEX_HOME]
      : [],
    privateVariables: codex ? ['CODEX_HOME'] : [],
    sensitiveRoots: sensitiveRoots(runDir),
    tmp: path.join(runRoot, 'tmp'),
    workspace,
  });
  const gradeDir = path.join(runRoot, 'grade');
  fs.rmSync(gradeDir, {force: true, recursive: true});
  record.grade = await harness.grade({
    base,
    gradeDir,
    task,
    workspace,
    written: record.written,
  });
  record.passed = false;
  if (record.audit.violations.length > 0) {
    record.failure = 'integrity';
  } else if (record.state === 'unfinished') {
    record.failure = record.why;
  } else {
    record.failure = record.grade.failure;
    record.passed = record.grade.passed;
  }
}

/**
 * Runs the sessions and writes the report.
 * @param {ReturnType<typeof parseOptions>} options
 */
async function evaluate(options) {
  if (options.confine === 'sandbox') {
    const why = sandboxUnavailable();
    if (why !== null) {
      throw new Error(`the sandbox mode cannot run here: ${why}`);
    }
  }
  const passed = passedVariables(options.passEnv);
  const tasks = selectTasks(loadTasks(options.harness), options.tasks);
  const models = /** @type {string[]} */ (options.models);
  const budgetUsd = /** @type {number} */ (options.budgetUsd);
  const runDir = freshRunDir(options.out, options.harness);
  /** @type {{claude?: {bin: string, version: string}, codex?: {bin: string, version: string, features: string[], tools: Record<string, string[]>}}} */
  const agents = {};
  if (models.some(model => !isCodexModel(model))) {
    const bin = resolveAgent(options.claude, 'claude', '--claude');
    const version = agentVersion(bin, runDir, passed);
    if (!recentEnough(version)) {
      throw new Error(
        `${bin} is ${version || 'of no known version'}; a session needs Claude Code ${MINIMUM_VERSION} or later, for --restricted.`,
      );
    }
    agents.claude = {bin, version};
  }
  if (models.some(isCodexModel)) {
    const bin = resolveAgent(options.codex, 'codex', '--codex');
    const home = path.join(runDir, 'version-home');
    const tmp = path.join(home, 'tmp');
    fs.mkdirSync(tmp, {recursive: true});
    const version = codexVersion(
      bin,
      agentEnv({
        extra: {...codexEnv(home), ...passed},
        home,
        tmp,
        workspace: home,
      }),
      home,
    );
    if (version === '') {
      fs.rmSync(home, {force: true, recursive: true});
      throw new Error(
        `${bin} --version failed.\n    Fix: check that Codex runs and is signed in, or pass --codex <path>.`,
      );
    }
    // Before anything is staged: the features a session would start with,
    // with its settings and environment (the harness's pnpm variables, which
    // Codex does not read, aside), and the tools each model would be offered.
    const env = agentEnv({
      extra: {...codexEnv(home), ...passed},
      home,
      tmp,
      workspace: home,
    });
    try {
      const features = codexPreflight({
        bin,
        config: options.codexConfig,
        cwd: home,
        env,
      });
      /** @type {Record<string, string[]>} */
      const tools = {};
      for (const model of models.filter(isCodexModel)) {
        tools[model] = codexTools({
          bin,
          config: options.codexConfig,
          cwd: home,
          env,
          model,
        });
      }
      agents.codex = {bin, features, tools, version};
    } finally {
      fs.rmSync(home, {force: true, recursive: true});
    }
  }
  const harness = HARNESSES[options.harness];
  const {base, ...staged} = await harness.stage(runDir, options.build, tasks);
  const meta = {
    agents,
    budgetUsd,
    codexConfig: options.codexConfig,
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim(),

    concurrency: options.concurrency,

    confine: options.confine,
    // The packages are built from the working tree: a before/after of an
    // uncommitted change has one commit and two diffs.
    diff: diffHash(),
    harness: options.harness,
    minutes: options.minutes,
    models,
    node: process.version,
    passEnv: options.passEnv,
    platform: `${os.platform()}-${os.arch()}`,
    runBudgetUsd: options.runBudgetUsd,
    runs: options.runs,
    schemaVersion: 1,
    seed: options.seed,
    ...staged,
    startedAt: new Date().toISOString(),
    tasks: tasks.map(task => task.id),
  };
  writeJson(path.join(runDir, 'meta.json'), meta);
  const budget = new Budget(budgetUsd, options.runBudgetUsd);
  const queue = planJobs(tasks, models, options.runs, options.seed);
  /** @type {SandboxUnavailable | CodexSignInFailed | null} */
  let stopped = null;
  log(
    `${queue.length} sessions planned, at most $${budgetUsd}; run folder ${runDir}`,
  );
  /**
   * One session, tried twice if it never reached the model.
   * @param {{task: import('./lib/tasks.mjs').Task, model: string, rep: number}} job
   * @param {Record<string, any>} record
   */
  const work = async ({task, model, rep}, record) => {
    const name = `${task.id}__${model}__r${rep}`;
    const runRoot = path.join(runDir, 'runs', name);
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (!(await budget.reserve())) {
        record.state = 'not-started';
        record.why = 'the budget ran out';
        return;
      }
      /** @type {number | null | undefined} */
      let cost = 0;
      const workspace = path.join(runRoot, 'workspace');
      try {
        // A first try that never started is kept beside the second, for a
        // person to read why.
        if (fs.existsSync(runRoot)) {
          fs.rmSync(`${runRoot}-try1`, {force: true, recursive: true});
          fs.renameSync(runRoot, `${runRoot}-try1`);
        }
        const started = await harness.start(base, task, workspace);
        const home = path.join(runRoot, 'home');
        const tmp = path.join(runRoot, 'tmp');
        fs.mkdirSync(path.join(home, 'config'), {recursive: true});
        fs.mkdirSync(tmp, {recursive: true});
        record.prompt = renderPrompt(task);
        const began = Date.now();
        record.startedAt = began;
        log(`${name}: started${attempt > 1 ? ' (second try)' : ''}`);
        // The session's bin first: the sandbox settings open the folders its
        // programs are installed in.
        nodeBin(path.join(home, 'bin'));
        const sessionEnv = {...harness.sessionEnv(base), ...passed};
        /** @type {Parameters<typeof runSession>[0]} */
        let launch;
        const codex = isCodexModel(model);
        const codexHome = codexEnv(home);
        if (codex) {
          // Codex reads the workspace's AGENTS.md itself.
          fs.mkdirSync(codexHome.CODEX_HOME, {recursive: true});
          launch = {
            args: codexArgs({
              config: options.codexConfig,
              model,
              workspace,
            }),
            bin: /** @type {{bin: string}} */ (agents.codex).bin,
            cwd: workspace,
            env: agentEnv({
              extra: {...sessionEnv, ...codexHome},
              home,
              tmp,
              workspace,
            }),
            input: record.prompt,
            model,
            onLines: codexStop,
            timeoutMs: options.minutes * 60_000,
            // Codex's own events; transcript.jsonl is written from them and
            // the rollout below.
            transcript: path.join(runRoot, 'transcript.jsonl.raw'),
          };
        } else {
          const settingsFile = path.join(home, 'settings.json');
          writeJson(
            settingsFile,
            agentSettings({
              home,
              mode: options.confine,
              repoRoot: REPO_ROOT,
              tmp,
              workspace,
            }),
          );
          const instructions = projectInstructions(workspace);
          const instructionsFile =
            instructions === null ? null : path.join(home, 'instructions.md');
          if (instructionsFile !== null && instructions !== null) {
            fs.writeFileSync(instructionsFile, instructionsText(instructions));
          }
          launch = {
            args: agentArgs({
              budgetUsd: options.runBudgetUsd,
              instructionsFile,
              model,
              settingsFile,
            }),
            bin: /** @type {{bin: string}} */ (agents.claude).bin,
            cwd: workspace,
            env: agentEnv({extra: sessionEnv, home, tmp, workspace}),
            input: record.prompt,
            model,
            timeoutMs: options.minutes * 60_000,
            transcript: path.join(runRoot, 'transcript.jsonl'),
          };
        }
        const session = await runSession(launch);
        await stopLeftovers(runRoot);
        /** @type {string | null} why the session cannot be graded */
        let problem = null;
        if (codex) {
          // The rollout is in the session's home, which is deleted below.
          const thread = codexThread(session.lines);
          const found =
            thread === null ? null : findRollout(codexHome.CODEX_HOME, thread);
          const rolloutFile = path.join(runRoot, 'transcript.rollout.jsonl');
          if (found !== null) {
            fs.copyFileSync(found, rolloutFile);
          }
          const read = codexTranscript({
            events: session.lines,
            model,
            rollout:
              found === null
                ? []
                : fs
                    .readFileSync(rolloutFile, 'utf8')
                    .split('\n')
                    .filter(Boolean),
            workspace,
          });
          problem = read.problem;
          session.stoppedFor = session.stoppedFor ?? codexStop(session.lines);
          session.lines = read.lines;
          fs.writeFileSync(
            path.join(runRoot, 'transcript.jsonl'),
            read.lines.map(line => `${line}\n`).join(''),
          );
        }
        const ended = settle(session);
        const transcript = ended.transcript;
        cost = sessionCost(transcript, session.lines);
        Object.assign(record, {
          calls: transcript === undefined ? 0 : transcript.calls.length,
          costUsd: cost,
          endedAt: Date.now(),
          final:
            transcript === undefined ? '' : transcript.final.slice(0, 2000),
          initModel: transcript === undefined ? null : transcript.initModel,
          models: transcript === undefined ? [] : transcript.models,
          seconds: Math.round((Date.now() - began) / 1000),
          state: ended.state,
          tokens: transcript === undefined ? 0 : transcript.tokens,
          turns: transcript === undefined ? null : transcript.turns,
          why: ended.why,
        });
        if (ended.sandboxFailed) {
          // Every session would fail the same way: stop the evaluation.
          throw new SandboxUnavailable();
        }
        if (
          codex &&
          ended.state === 'not-started' &&
          isCodexAuthError(`${ended.why}\n${session.stderr}`)
        ) {
          // Every Codex session would fail the same way: stop the evaluation.
          throw new CodexSignInFailed(ended.why);
        }
        if (problem !== null && session.stoppedFor === null) {
          // The transcript is not complete enough to judge, even to say the
          // session never started: a harness error, charged as what it cost.
          throw new Error(problem);
        }
        if (ended.state === 'not-started') {
          log(`${name}: did not start: ${ended.why}`);
          continue;
        }
        record.sessionState = ended.state;
        record.written = await harness.written(workspace, started);
        await judge({
          base,
          harness,
          lines: session.lines,
          record,
          runDir,
          runRoot,
          task,
          workspace,
        });
        log(
          `${name}: ${record.passed ? 'pass' : `fail (${record.failure})`}, $${record.costUsd === null ? '?' : record.costUsd.toFixed(2)}, ${record.seconds}s; spent $${(budget.spentUsd + (cost ?? options.runBudgetUsd)).toFixed(2)}`,
        );
        return;
      } finally {
        // Every try drops its packages, graded or not: one that did not
        // start, or whose grading threw, is kept for a person to read, but
        // not its copies of the packages.
        harness.drop(base, workspace, path.join(runRoot, 'grade'));
        fs.rmSync(path.join(runRoot, 'tmp'), {force: true, recursive: true});
        fs.rmSync(path.join(runRoot, 'home'), {force: true, recursive: true});
        budget.settle(cost);
      }
    }
  };

  const workers = Array.from(
    {length: Math.min(options.concurrency, queue.length)},
    async () => {
      for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
        /** @type {Record<string, any>} */
        const record = {
          failure: null,
          model: job.model,
          passed: false,
          rep: job.rep,
          state: 'started',
          task: job.task.id,
        };
        try {
          await work(job, record);
        } catch (error) {
          if (
            error instanceof SandboxUnavailable ||
            error instanceof CodexSignInFailed
          ) {
            record.state = 'not-started';
            record.why = error.message;
            stopped = error;
            queue.length = 0;
          } else {
            record.state = 'harness-error';
            record.why =
              error instanceof Error
                ? error.message.slice(0, 1000)
                : String(error);
            log(
              `${job.task.id}/${job.model}/r${job.rep}: harness error: ${record.why}`,
            );
          }
        }
        writeJson(
          path.join(
            runDir,
            'records',
            `${job.task.id}__${job.model}__r${job.rep}.json`,
          ),
          record,
        );
      }
    },
  );
  await Promise.all(workers);
  if (stopped !== null) {
    stopChildren();
    throw stopped;
  }
  failSharedTemp(runDir, meta);
  writeJson(path.join(runDir, 'meta.json'), {
    ...meta,
    finishedAt: new Date().toISOString(),
    spentUsd: budget.spentUsd,
  });
  process.stdout.write(writeReport(runDir, meta, readRecords(runDir)));
  log(`report: ${path.join(runDir, 'report.md')}`);
}

/** @param {string} runDir */
function readRecords(runDir) {
  const dir = path.join(runDir, 'records');
  return fs
    .readdirSync(dir)
    .filter(file => file.endsWith('.json'))
    .sort()
    .map(file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
}

/**
 * Grades finished sessions again with the current checks and audit, for
 * example after a check is fixed. It starts no session and spends nothing.
 * @param {string} dir
 */
async function regrade(dir) {
  const runDir = fs.realpathSync(path.resolve(dir));
  const meta = JSON.parse(
    fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'),
  );
  const tasks = loadTasks(meta.harness);
  const harness = HARNESSES[/** @type {'app' | 'repo'} */ (meta.harness)];
  const base = path.join(runDir, 'bases', meta.harness);
  for (const file of fs
    .readdirSync(path.join(runDir, 'records'))
    .filter(name => name.endsWith('.json'))
    .sort()) {
    const recordFile = path.join(runDir, 'records', file);
    const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
    // A run whose grading failed (a harness error) is graded again from the
    // state its session ended in.
    if (
      record.state === 'harness-error' &&
      (record.sessionState === 'finished' ||
        record.sessionState === 'unfinished')
    ) {
      record.state = record.sessionState;
    }
    if (record.state !== 'finished' && record.state !== 'unfinished') {
      continue;
    }
    const task = tasks.find(candidate => candidate.id === record.task);
    if (task === undefined) {
      throw new Error(`${file}: no task is named ${record.task} any more`);
    }
    const runRoot = path.join(runDir, 'runs', path.basename(file, '.json'));
    const workspace = path.join(runRoot, 'workspace');
    const lines = fs
      .readFileSync(path.join(runRoot, 'transcript.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean);
    const before = record.passed ? 'pass' : record.failure;
    try {
      if (!Array.isArray(record.written)) {
        throw new Error(
          'the record has no list of the files its session wrote',
        );
      }
      await judge({
        base,
        harness,
        lines,
        record,
        runDir,
        runRoot,
        task,
        workspace,
      });
    } catch (error) {
      // One run that cannot be graded does not stop the others.
      record.state = 'harness-error';
      record.why =
        error instanceof Error ? error.message.slice(0, 1000) : String(error);
    }
    harness.drop(base, workspace, path.join(runRoot, 'grade'));
    record.regradedAt = new Date().toISOString();
    writeJson(recordFile, record);
    log(
      `${file}: ${before} -> ${record.state === 'harness-error' ? `harness error: ${record.why}` : record.passed ? 'pass' : record.failure}`,
    );
  }
  failSharedTemp(runDir, meta);
  process.stdout.write(
    writeReport(
      runDir,
      {...meta, regradedAt: new Date().toISOString()},
      readRecords(runDir),
    ),
  );
}

// Whatever ends this process, nothing it started outlives it.
process.on('exit', stopChildren);

async function main() {
  // An interrupt stops every session and grading step this process started,
  // in every mode.
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.once(signal, () => {
      log(`${signal}: stopping everything this run started`);
      stopChildren();
      process.exit(130);
    });
  }
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (options.report !== null) {
    const runDir = path.resolve(options.report);
    const meta = JSON.parse(
      fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'),
    );
    process.stdout.write(writeReport(runDir, meta, readRecords(runDir)));
  } else if (options.regrade !== null) {
    await regrade(options.regrade);
  } else if (options.selfTest) {
    await selfTest(options);
  } else {
    await evaluate(options);
  }
}

if (
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
) {
  main().catch(error => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n\n${USAGE}\n`,
    );
    process.exitCode = 1;
  });
}
