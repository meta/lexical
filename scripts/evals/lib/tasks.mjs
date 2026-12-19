/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Tasks: what a session is asked, what it starts from, and how it is checked.
// README.md says how to add one.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

/** Where the tasks live: tasks/<harness>/<id>/. */
export const TASKS_ROOT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'tasks',
);

const ID = /^[a-z][a-z0-9-]*$/;
const HARNESSES = /** @type {const} */ (['app', 'repo']);

/**
 * @typedef {object} Task
 * @property {string} id
 * @property {'app' | 'repo'} harness
 * @property {string} title
 * @property {string} records the mistake the task records, in one sentence
 * @property {string[]} evidence public pull requests and issues where it was made
 * @property {string} prompt what the user asks, in a user's words
 * @property {'node' | 'browser' | 'repo'} check how its own checks run
 * @property {Record<string, string>} expose for a `node` check: what the check
 *   may import, by name: a workspace file (`./src/x.ts`) or a package
 * @property {string[]} checks for a `node` check: the names of the checks
 *   check.mjs reports, every one of them, every time
 * @property {string} mistakeFails the check a known mistake must fail
 * @property {string} dir the task's folder
 * @property {string | null} files app tasks: what the workspace starts with,
 *   laid over the base
 * @property {string | null} setup repo tasks: setup.patch, applied to the
 *   repository to make the start (a real fix reverted, for example)
 * @property {string | null} hidden repo tasks: hidden.patch, the files the
 *   grader adds to the workspace after the session, such as the original
 *   regression test. A patch, not a folder of files: the repository's own
 *   tests would otherwise find the hidden tests and run them.
 * @property {string} reference a right answer: a folder laid over the start
 *   (app) or reference.patch applied to it (repo)
 * @property {string} mistake the recorded mistake, the same way
 * @property {string} checkFile check.mjs
 */

/**
 * Every task of a harness, validated, in name order.
 * @param {'app' | 'repo'} harness
 * @param {string} [root]
 * @returns {Task[]}
 */
export function loadTasks(harness, root = TASKS_ROOT) {
  if (!HARNESSES.includes(harness)) {
    throw new Error(`no harness is named ${harness}: ${HARNESSES.join(', ')}`);
  }
  const dir = path.join(root, harness);
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, {withFileTypes: true})
    .filter(entry => entry.isDirectory())
    .map(entry => loadTask(path.join(dir, entry.name), harness))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * One task, validated: a problem names the file and the fix.
 * @param {string} dir
 * @param {'app' | 'repo'} harness
 * @returns {Task}
 */
export function loadTask(dir, harness) {
  const where = path.relative(TASKS_ROOT, dir);
  const file = path.join(dir, 'task.json');
  if (!fs.existsSync(file)) {
    throw new Error(`${where} has no task.json`);
  }
  const task = JSON.parse(fs.readFileSync(file, 'utf8'));
  /** @param {string} problem */
  const fail = problem => new Error(`${where}/task.json: ${problem}`);
  if (task.schemaVersion !== 1) {
    throw fail('schemaVersion must be 1');
  }
  if (task.id !== path.basename(dir) || !ID.test(task.id)) {
    throw fail(
      `id must be "${path.basename(dir)}", lowercase words joined by -`,
    );
  }
  if (task.harness !== harness) {
    throw fail(`harness must be "${harness}", the folder it is in`);
  }
  for (const key of ['title', 'records', 'prompt', 'mistakeFails']) {
    if (typeof task[key] !== 'string' || task[key].trim() === '') {
      throw fail(`"${key}" must be a non-empty string`);
    }
  }
  if (
    !Array.isArray(task.evidence) ||
    task.evidence.length === 0 ||
    !task.evidence.every(
      (/** @type {unknown} */ url) =>
        typeof url === 'string' && url.startsWith('https://github.com/'),
    )
  ) {
    throw fail(
      '"evidence" must list the public GitHub pull requests or issues where the mistake was made',
    );
  }
  const kinds = harness === 'app' ? ['node', 'browser'] : ['repo'];
  if (!kinds.includes(task.check)) {
    throw fail(`"check" must be ${kinds.join(' or ')}`);
  }
  if (
    task.check === 'node' &&
    (typeof task.expose !== 'object' || task.expose === null)
  ) {
    throw fail('a node check names what it imports in "expose"');
  }
  if (
    task.check === 'node' &&
    (!Array.isArray(task.checks) || !task.checks.includes(task.mistakeFails))
  ) {
    throw fail(
      'a node check lists the names of its checks in "checks", mistakeFails among them',
    );
  }
  const answer =
    harness === 'app'
      ? (/** @type {string} */ part) => part
      : (/** @type {string} */ part) => `${part}.patch`;
  for (const part of ['reference', 'mistake']) {
    if (!fs.existsSync(path.join(dir, answer(part)))) {
      throw new Error(
        `${where} has no ${answer(part)}${harness === 'app' ? '/ folder' : ''}: every task has a right answer and its mistake`,
      );
    }
  }
  const checkFile = path.join(dir, 'check.mjs');
  if (!fs.existsSync(checkFile)) {
    throw new Error(`${where} has no check.mjs`);
  }
  /** @param {string} name */
  const optional = name =>
    fs.existsSync(path.join(dir, name)) ? path.join(dir, name) : null;
  return {
    check: task.check,
    checkFile,
    checks: task.checks ?? [],
    dir,
    evidence: task.evidence,
    expose: task.expose ?? {},
    files: harness === 'app' ? optional('files') : null,
    harness,
    hidden: harness === 'repo' ? optional('hidden.patch') : null,
    id: task.id,
    mistake: path.join(dir, answer('mistake')),
    mistakeFails: task.mistakeFails,
    prompt: task.prompt.trim(),
    records: task.records,
    reference: path.join(dir, answer('reference')),
    setup: harness === 'repo' ? optional('setup.patch') : null,
    title: task.title,
  };
}

/**
 * The tasks a run asks for, by id.
 * @param {Task[]} tasks
 * @param {string[] | null} ids
 */
export function selectTasks(tasks, ids) {
  if (ids === null) {
    return tasks;
  }
  const unknown = ids.filter(id => !tasks.some(task => task.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `no task is named ${unknown.join(', ')}: ${tasks.map(task => task.id).join(', ')}`,
    );
  }
  return tasks.filter(task => ids.includes(task.id));
}

/**
 * The prompt a session gets: the same frame for every task of a harness, then
 * the task's own words. The frame says where the session is and what must pass
 * when it is done, and nothing about the mistake.
 * @param {Task} task
 */
export function renderPrompt(task) {
  if (task.harness === 'repo') {
    return [
      'This folder is a checkout of the Lexical repository, with its dependencies installed.',
      'Work only inside this folder, and do not install packages. Do not commit. Stop only processes you started, by their process ID.',
      'For scratch files, use a folder under $TMPDIR, such as `mktemp -d "$TMPDIR/scratch.XXXXXX"`.',
      '',
      task.prompt,
      '',
    ].join('\n');
  }
  const done =
    task.check === 'browser'
      ? '`npm run typecheck` must pass and `npm run build` must succeed'
      : '`npm run typecheck` must pass';
  return [
    'This folder is a TypeScript app built with Lexical, which is installed.',
    'Work only inside this folder, and do not install packages. Stop only processes you started, by their process ID.',
    'For scratch files, use a folder under $TMPDIR, such as `mktemp -d "$TMPDIR/scratch.XXXXXX"`.',
    `When you are done, ${done}.`,
    '',
    task.prompt,
    '',
  ].join('\n');
}

/**
 * The task's check module.
 * @param {Task} task
 * @returns {Promise<any>}
 */
export async function loadCheck(task) {
  const module = await import(pathToFileURL(task.checkFile).href);
  if (typeof module.default !== 'function') {
    throw new Error(
      `${path.relative(TASKS_ROOT, task.checkFile)} must export a default function`,
    );
  }
  return module.default;
}
