/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// What a run leaves on disk. A repo workspace and its installed packages are
// about 150,000 files, so a run keeps them only while it needs them, on every
// system: a finished workspace becomes one archive without its packages, and
// the rest is removed when the run ends, or by the next run if it was killed.

import fs from 'node:fs';
import path from 'node:path';

import {stopLeftovers} from './leftovers.mjs';
import {dropModules, moduleTargets} from './stage-repo.mjs';
import {
  isFolder,
  isOwnFolder,
  log,
  removeTree,
  run,
  RUNS_ROOT,
  subfolders,
} from './workspace.mjs';

/** The file a process keeps in the run folder it uses, named by its id. */
const RUNNING = /^running\.([1-9]\d*)$/;

/** The folder of the default folder that is no run: what is being removed. */
const TRASH = '.trash';

/** The run folder in use, for `clearNow`. */
/** @type {string | null} */
let current = null;

/** @param {string} workspace */
const archiveOf = workspace => `${workspace}.tgz`;

/**
 * What a run folder holds only for a run in progress: the repository base,
 * which a regrade makes again, the app base of a run that cannot be graded
 * again (it has no meta.json), and the packages of workspaces not archived.
 * Nothing is reached through a link.
 * @param {string} runDir
 * @returns {string[]}
 */
function runningOnly(runDir) {
  const bases = path.join(runDir, 'bases');
  const base = ['repo', 'app']
    .map(name => path.join(bases, name))
    .find(isFolder);
  const again = fs.existsSync(path.join(runDir, 'meta.json'));
  const workspaces = [
    ...subfolders(path.join(runDir, 'runs')).map(session =>
      path.join(session, 'workspace'),
    ),
    ...subfolders(path.join(runDir, 'self-test')).flatMap(subfolders),
  ];
  return [
    ...(isFolder(bases)
      ? ['repo', 'repo.tar', ...(again ? [] : ['app'])].map(name =>
          path.join(bases, name),
        )
      : []),
    ...workspaces.flatMap(workspace =>
      moduleTargets(base ?? workspace, workspace).map(folder =>
        path.join(workspace, folder, 'node_modules'),
      ),
    ),
  ].filter(target => fs.existsSync(target));
}

/**
 * Replaces a workspace that is done with one archive beside it, without the
 * packages that grading puts back. It never throws, so it can run after any
 * try: a workspace that cannot be archived keeps its folder.
 * @param {string} base
 * @param {string} workspace
 */
export async function archiveWorkspace(base, workspace) {
  if (!fs.existsSync(workspace)) {
    return;
  }
  const part = `${archiveOf(workspace)}.part`;
  try {
    await dropModules(base, workspace);
    // Whatever a session left under the name goes: tar would write through a
    // link.
    await removeTree(part);
    await tar('-czf', part, path.basename(workspace));
    fs.renameSync(part, archiveOf(workspace));
    await removeTree(workspace);
  } catch (error) {
    log(`could not archive ${workspace}: ${String(error)}`);
  }
}

/**
 * Runs `fn` on a finished workspace, unpacked where it was, and puts it away
 * again. The archive stays as the session's; a run folder from before there
 * were archives gets one.
 * @template T
 * @param {string} base
 * @param {string} workspace
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withWorkspace(base, workspace, fn) {
  const archived = fs.existsSync(archiveOf(workspace));
  try {
    if (archived) {
      await removeTree(workspace);
      await tar('-xzf', archiveOf(workspace));
    }
    return await fn();
  } finally {
    if (archived) {
      await removeQuietly(workspace);
    } else {
      await archiveWorkspace(base, workspace);
    }
  }
}

/**
 * Runs tar in an archive's folder, on names from it: some versions take the
 * `C:` of a Windows path for a host.
 * @param {string} mode
 * @param {string} archive
 * @param {string[]} names
 */
async function tar(mode, archive, ...names) {
  const ran = await run(['tar', mode, path.basename(archive), ...names], {
    cwd: path.dirname(archive),
    env: {
      // macOS's tar would add a file for each file's extended attributes.
      COPYFILE_DISABLE: '1',
      // A person's own options for GNU tar could leave files out.
      TAR_OPTIONS: '',
    },
  });
  if (ran.code !== 0) {
    throw new Error(`tar ${mode} failed: ${ran.output.slice(-1000)}`);
  }
}

/**
 * Removes a folder, or logs why it could not.
 * @param {string} dir
 */
export async function removeQuietly(dir) {
  try {
    await removeTree(dir);
  } catch (error) {
    log(`could not remove ${dir}: ${String(error)}`);
  }
}

/**
 * Uses a run folder: first clears what killed runs left in the default
 * folder, then runs `fn`, and then removes what only a run in progress needs,
 * however `fn` ended. A folder that another process is using is refused.
 * @template T
 * @param {string} runDir
 * @param {() => Promise<T>} fn
 * @param {string} [root] the default folder, which holds nothing but runs
 * @returns {Promise<T>}
 */
export async function withRunFolder(runDir, fn, root = RUNS_ROOT) {
  take(runDir);
  current = runDir;
  try {
    await clearKilled(root);
    return await fn();
  } finally {
    stopLeftovers(path.join(runDir, 'runs'));
    for (const target of runningOnly(runDir)) {
      await removeQuietly(target);
    }
    release(runDir);
    current = null;
  }
}

/**
 * Marks a run folder as this process's. The mark comes first and the look for
 * others second, so of two processes that ask at once at least one finds the
 * other: both can be refused, and never do both get the folder.
 * @param {string} runDir
 */
function take(runDir) {
  fs.writeFileSync(path.join(runDir, `running.${process.pid}`), '');
  const other = usersOf(runDir).find(
    pid => pid !== process.pid && isRunning(pid),
  );
  if (other !== undefined) {
    fs.rmSync(path.join(runDir, `running.${process.pid}`));
    throw new Error(
      `process ${other} is using the run folder: ${runDir}\n    Fix: wait for it, or remove running.${other} there if it is not an evaluation.`,
    );
  }
}

/**
 * Takes back this process's mark, and those of processes that were killed.
 * @param {string} runDir
 */
function release(runDir) {
  for (const pid of usersOf(runDir)) {
    if (pid === process.pid || !isRunning(pid)) {
      fs.rmSync(path.join(runDir, `running.${pid}`), {force: true});
    }
  }
}

/**
 * Clears every run in the default folder whose process was killed. What it
 * left is moved away first, at once, so that a regrade of that run can start
 * while it is being removed.
 * @param {string} root
 */
async function clearKilled(root) {
  if (!isOwnFolder(root)) {
    return;
  }
  const trash = path.join(root, TRASH);
  for (const runDir of subfolders(root)) {
    const killed = () => {
      const pids = usersOf(runDir);
      return pids.length > 0 && !pids.some(isRunning);
    };
    if (!killed()) {
      continue;
    }
    log(`clearing what a killed run left in ${runDir}`);
    try {
      fs.mkdirSync(trash, {recursive: true});
      const away = fs.mkdtempSync(path.join(trash, 'run-'));
      stopLeftovers(path.join(runDir, 'runs'));
      const targets = runningOnly(runDir);
      if (killed()) {
        targets.forEach((target, index) => {
          fs.renameSync(target, path.join(away, String(index)));
        });
        release(runDir);
      }
    } catch (error) {
      log(`could not clear ${runDir}: ${String(error)}`);
    }
  }
  // With what a process that was killed meanwhile had moved there.
  await removeQuietly(trash);
}

/**
 * Stops what the sessions of this process started and clears its run folder,
 * before it exits on a signal, with nothing else of the run going on meanwhile.
 */
export function clearNow() {
  if (current === null) {
    return;
  }
  stopLeftovers(path.join(current, 'runs'));
  for (const target of runningOnly(current)) {
    try {
      fs.rmSync(target, {force: true, recursive: true});
    } catch (error) {
      log(`could not remove ${target}: ${String(error)}`);
    }
  }
  release(current);
}

/**
 * The processes that marked a run folder, killed ones among them.
 * @param {string} runDir
 * @returns {number[]}
 */
function usersOf(runDir) {
  return fs.readdirSync(runDir).flatMap(name => {
    const mark = RUNNING.exec(name);
    return mark === null ? [] : [Number(mark[1])];
  });
}

/**
 * Whether a process runs, or may: one this user may not signal does.
 * @param {number} pid
 */
function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM';
  }
}
