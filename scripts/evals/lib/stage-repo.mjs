/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The repo harness: a session works in a copy of this repository, as a
// contributor's agent does, and is graded on the change it leaves.

import fs from 'node:fs';
import path from 'node:path';

import {
  copyTree,
  isFolder,
  removeTree,
  REPO_ROOT,
  run,
  subfolders,
} from './workspace.mjs';

/**
 * What the snapshot leaves out: the evaluation itself, whose tasks hold the
 * reference answers and the graders.
 */
export const LEFT_OUT = [
  'scripts/evals',
  'scripts/__tests__/unit/evals.test.ts',
];

/** The folders whose folders pnpm installs packages in, besides the root. */
const MODULE_PARENTS = ['packages', 'dev-examples'];

/** The same identity for every commit the harness makes. */
const GIT = [
  'git',
  '-c',
  'user.name=Lexical',
  '-c',
  'user.email=lexical@users.noreply.github.com',
];

/**
 * The commit a revision names, or an error if this repository has none.
 * @param {string} rev
 */
export function commitOf(rev) {
  return git(['rev-parse', '--verify', `${rev}^{commit}`], REPO_ROOT);
}

/**
 * Makes the base every repo workspace is copied from: the files of a commit
 * (HEAD, or the one a run to grade again was made from) with no history,
 * without the evaluation, and with the dependencies installed from the
 * lockfile.
 * @param {{runDir: string, log: (message: string) => void, rev?: string}} given
 * @returns {Promise<{base: string, snapshot: string}>} `snapshot` is the
 *   commit the base was copied from
 */
export async function prepareRepoBase({runDir, log, rev = 'HEAD'}) {
  const base = path.join(runDir, 'bases', 'repo');
  const tarball = path.join(runDir, 'bases', 'repo.tar');
  const commit = await commitOf(rev);
  if (fs.existsSync(path.dirname(base)) && !isFolder(path.dirname(base))) {
    throw new Error(`a link, not a folder: ${path.dirname(base)}`);
  }
  await removeTree(base);
  fs.mkdirSync(base, {recursive: true});
  log(`copying the repository at ${commit.slice(0, 9)}`);
  await must(
    ['git', 'archive', '--format=tar', '-o', tarball, commit],
    REPO_ROOT,
  );
  await must(['tar', '-xf', tarball, '-C', base], base);
  fs.rmSync(tarball);
  for (const entry of LEFT_OUT) {
    fs.rmSync(path.join(base, entry), {force: true, recursive: true});
  }
  scrubMentions(base);
  log('installing the repository base');
  await must(
    ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline'],
    base,
    1_800_000,
  );
  return {base, snapshot: commit};
}

/**
 * Takes the evaluation's own lines out of the files that name it (its script
 * in package.json, its folders in the lint and type-check configuration), so
 * nothing in the copy tells a session it is being evaluated.
 * @param {string} base
 */
export function scrubMentions(base) {
  const manifest = path.join(base, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  delete pkg.scripts.eval;
  fs.writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
  for (const file of ['eslint.config.mjs', 'tsconfig.scripts.json']) {
    const full = path.join(base, file);
    const text = fs.readFileSync(full, 'utf8');
    fs.writeFileSync(
      full,
      text
        .split('\n')
        .filter(
          line =>
            !line.includes('scripts/evals') &&
            !/^\s*\/\/ (?:The evaluation's app|the agent's project, checked by the evaluation)/.test(
              line,
            ),
        )
        .join('\n')
        // A JSON list whose last entries left keeps no trailing comma.
        .replace(file.endsWith('.json') ? /,(\s*\])/g : /$^/, '$1'),
    );
  }
}

/**
 * A workspace of a task: a copy of the base, the task's setup applied, and a
 * commit of that start, so the change a session leaves is what differs from it.
 * `origin/main` names the same commit, for the commands of AGENTS.md that
 * compare a change with it.
 * @param {string} base
 * @param {import('./tasks.mjs').Task} task
 * @param {string} workspace
 */
export async function startRepoWorkspace(base, task, workspace) {
  await copyTree(base, workspace);
  movePnpmState(base, workspace);
  if (task.setup !== null) {
    await applyPatch(task.setup, workspace, 'setup.patch');
  }
  await must(['git', 'init', '-q'], workspace);
  await must(['git', 'add', '-A'], workspace);
  await must(
    [...GIT, 'commit', '-q', '--no-verify', '-m', 'Snapshot'],
    workspace,
  );
  await must(
    ['git', 'update-ref', 'refs/remotes/origin/main', 'HEAD'],
    workspace,
  );
}

/**
 * Applies a patch to a workspace; a patch that no longer applies says the task
 * must be brought up to date with the repository.
 * @param {string} patch
 * @param {string} workspace
 * @param {string} label
 */
export async function applyPatch(patch, workspace, label) {
  const applied = await run(['git', 'apply', '--whitespace=nowarn', patch], {
    cwd: workspace,
  });
  if (applied.code !== 0) {
    throw new Error(
      `${label} of ${path.basename(path.dirname(patch))} no longer applies to this commit:\n${applied.output.slice(-2000)}\n    Fix: regenerate the task's patches against this commit.`,
    );
  }
}

/**
 * Every file a session added, changed or removed since the start commit,
 * committed or not. A moved file is both: its old path and its new one
 * (`--no-renames`), so undoing a change restores the old file too.
 * @param {string} workspace
 * @returns {Promise<string[]>}
 */
export async function repoChanges(workspace) {
  await must(['git', 'add', '-A'], workspace);
  const start = await git(['rev-list', '--max-parents=0', 'HEAD'], workspace);
  const names = await git(
    ['diff', '--cached', '--no-renames', '--name-only', start],
    workspace,
  );
  return names.split('\n').filter(Boolean).sort();
}

/**
 * The text of the change a session left, from the start commit. A moved file
 * shows as a rename, not as its whole text removed and added again, which for
 * a large file runs past what the command runner keeps of an output and leaves
 * only the end of the diff.
 * @param {string} workspace
 */
export async function repoDiff(workspace) {
  await must(['git', 'add', '-A'], workspace);
  const start = await git(['rev-list', '--max-parents=0', 'HEAD'], workspace);
  return git(['diff', '--cached', start], workspace);
}

/**
 * Points pnpm's record of the installed workspace at the copy. pnpm records
 * each project of the workspace by its absolute path when it installs; in a
 * copy at another path it finds none of them, decides the packages are out of
 * date, and on the next `pnpm run` reinstalls, which offline removes them.
 * @param {string} base
 * @param {string} workspace
 */
export function movePnpmState(base, workspace) {
  const file = path.join(
    workspace,
    'node_modules',
    '.pnpm-workspace-state-v1.json',
  );
  if (!fs.existsSync(file)) {
    return;
  }
  const real = fs.realpathSync(workspace);
  let text = fs.readFileSync(file, 'utf8');
  for (const from of new Set([base, fs.realpathSync(base)])) {
    text = text.split(JSON.stringify(from).slice(1, -1)).join(real);
  }
  const state = JSON.parse(text);
  // Newer than every file the copy and its setup touch.
  state.lastValidatedTimestamp = Date.now() + 60_000;
  fs.writeFileSync(file, JSON.stringify(state));
}

/**
 * The pnpm store the base was installed from, which a session's pnpm must use
 * too, or it takes the installed packages for another store's and removes
 * them.
 * @param {string} base
 * @returns {string | null}
 */
export function pnpmStore(base) {
  const file = path.join(base, 'node_modules', '.modules.yaml');
  if (!fs.existsSync(file)) {
    return null;
  }
  const match = /"storeDir":\s*"([^"]+)"/.exec(fs.readFileSync(file, 'utf8'));
  return match === null ? null : match[1];
}

/**
 * Gives a graded workspace the base's installed packages, whatever the
 * session did to its own: each of its node_modules folders is removed and the
 * base's is cloned in its place. Only the folders of moduleTargets are
 * touched, so nothing is written through a link the session made.
 * @param {string} base
 * @param {string} workspace
 */
export async function freshModules(base, workspace) {
  if (!isFolder(workspace)) {
    throw new Error(`the session replaced its workspace: ${workspace}`);
  }
  for (const folder of moduleTargets(base, workspace)) {
    const target = path.join(workspace, folder, 'node_modules');
    await removeTree(target);
    await copyTree(path.join(base, folder, 'node_modules'), target);
  }
  movePnpmState(base, workspace);
}

/**
 * Removes the packages of a workspace that `freshModules` gives it back.
 * @param {string} base
 * @param {string} workspace
 */
export async function dropModules(base, workspace) {
  for (const folder of moduleTargets(base, workspace)) {
    await removeTree(path.join(workspace, folder, 'node_modules'));
  }
}

/**
 * The folders of a workspace whose node_modules grading replaces:
 * the base's, which the harness made, each kept only where every folder on
 * its way in the workspace is a real folder. A folder the session made a link,
 * replaced with a file or removed is left alone, so a link into the base or
 * anywhere else is never followed.
 * @param {string} base
 * @param {string} workspace
 * @returns {string[]}
 */
export function moduleTargets(base, workspace) {
  return moduleFolders(base).filter(folder =>
    ['.', path.dirname(folder), folder].every(part =>
      isFolder(path.join(workspace, part)),
    ),
  );
}

/**
 * The folders of the base that hold a node_modules folder, from the base.
 * @param {string} base
 * @returns {string[]}
 */
function moduleFolders(base) {
  return [
    '.',
    ...MODULE_PARENTS.flatMap(parent =>
      subfolders(path.join(base, parent)).map(folder =>
        path.relative(base, folder),
      ),
    ),
  ].filter(folder => fs.existsSync(path.join(base, folder, 'node_modules')));
}

/**
 * @param {string[]} args
 * @param {string} cwd
 */
async function git(args, cwd) {
  const ran = await run(['git', ...args], {cwd});
  if (ran.code !== 0) {
    throw new Error(
      `git ${args.join(' ')} failed in ${cwd}:\n${ran.output.slice(-2000)}`,
    );
  }
  return ran.output.trim();
}

/**
 * @param {string[]} command
 * @param {string} cwd
 * @param {number} [timeoutMs]
 */
async function must(command, cwd, timeoutMs = 300_000) {
  const ran = await run(command, {cwd, timeoutMs});
  if (ran.code !== 0) {
    throw new Error(
      `${command.join(' ')} failed in ${cwd}:\n${ran.output.slice(-3000)}`,
    );
  }
  return ran.output;
}
