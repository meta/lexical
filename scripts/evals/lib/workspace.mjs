/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Processes, paths and copies the evaluation shares.

import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/** The root of the Lexical repository this harness lives in. */
export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

/** The shared folders for temporary files, by the paths a session can use. */
export const TEMP_ROOTS = [os.tmpdir(), '/tmp', '/var/tmp'];

/**
 * Where an evaluation writes its runs unless `--out` names a folder: in the
 * system's folder for temporary files that outlive a restart. macOS empties
 * `os.tmpdir()` and `/tmp` at every start, one file at a time and before
 * anyone can log in, and some Linux systems hold `/tmp` in memory.
 */
export const RUNS_ROOT =
  process.getuid === undefined
    ? path.join(os.tmpdir(), 'lexical-evals')
    : `/var/tmp/lexical-evals-${process.getuid()}`;

/**
 * @typedef {object} RunResult
 * @property {number | null} code
 * @property {string} output stdout and stderr, interleaved, the last 200 KB
 * @property {boolean} timedOut
 * @property {number} ms
 * @property {unknown} message the first message the command sent over IPC,
 *   when `ipc` was asked for
 */

/** Every child process running now, so that the harness can stop them all. */
const children = new Set();

/**
 * Stops every child process the harness started, and everything they
 * started, at once.
 */
export function stopChildren() {
  for (const child of children) {
    killGroup(child);
  }
  children.clear();
}

/**
 * Starts a process in a group of its own and keeps it in the set
 * `stopChildren` stops.
 * @param {string[]} command
 * @param {import('node:child_process').SpawnOptions} options
 */
export function spawnTracked(command, options) {
  const child = spawn(command[0], command.slice(1), {
    ...options,
    detached: true,
  });
  children.add(child);
  child.on('close', () => children.delete(child));
  child.on('error', () => children.delete(child));
  return child;
}

/**
 * Runs a command without a shell, in a process group of its own, so that a
 * timeout also stops whatever the command started.
 * @param {string[]} command
 * @param {{cwd: string, timeoutMs?: number, env?: NodeJS.ProcessEnv, replaceEnv?: boolean, ipc?: boolean}} options
 * `replaceEnv` gives the command `env` alone instead of adding it to this
 * process's environment. `ipc` opens a channel the command can send one
 * message over (a node program, with `process.send`).
 * @returns {Promise<RunResult>}
 */
export function run(command, {cwd, timeoutMs = 300_000, env, replaceEnv, ipc}) {
  const started = Date.now();
  return new Promise(resolve => {
    const child = spawnTracked(command, {
      cwd,
      env: replaceEnv ? env : {...process.env, ...env},
      stdio: ipc
        ? ['ignore', 'pipe', 'pipe', 'ipc']
        : ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    /** @type {unknown} */
    let message;
    /** @param {Buffer} chunk */
    const append = chunk => {
      output += String(chunk);
      if (output.length > 200_000) {
        output = output.slice(-200_000);
      }
    };
    if (child.stdout !== null && child.stderr !== null) {
      child.stdout.on('data', append);
      child.stderr.on('data', append);
    }
    child.once('message', received => {
      message = received;
    });
    let timedOut = false;
    let settled = false;
    /** @param {number | null} code */
    const finish = code => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({code, message, ms: Date.now() - started, output, timedOut});
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
      finish(null);
    }, timeoutMs);
    child.on('close', code => finish(code));
    child.on('error', error => {
      output += String(error);
      finish(null);
    });
  });
}

/**
 * Stops a detached child and every process it started.
 * @param {import('node:child_process').ChildProcess} child
 */
export function killGroup(child) {
  if (child.pid === undefined) {
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

/**
 * Whether `candidate` is `root` or a path below it.
 * @param {string} candidate
 * @param {string} root
 */
export function isInside(candidate, root) {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

/**
 * Each folder by its given path and its real path: a link (the macOS temp
 * folder is one) gives one folder two names, and a path in a transcript can use
 * either.
 * @param {string[]} roots
 */
export function givenAndRealPaths(roots) {
  return [
    ...new Set(
      roots.flatMap(root => [
        path.resolve(root),
        fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root),
      ]),
    ),
  ];
}

/**
 * A run folder must sit outside the repository: an agent in it must not reach
 * the graders, the reference answers or the other runs by a relative path.
 * @param {string} dir
 */
export function assertOutsideRepo(dir) {
  const resolved = path.resolve(dir);
  if (isInside(resolved, REPO_ROOT) || isInside(REPO_ROOT, resolved)) {
    throw new Error(
      `the run folder must be outside the repository: ${resolved}\n` +
        '    Fix: pass --out with a folder outside it, or leave --out out.',
    );
  }
  return resolved;
}

/**
 * Whether a path is a folder itself, not a link to one. One in a closed folder
 * is taken for none.
 * @param {string} file
 */
export function isFolder(file) {
  try {
    return fs.lstatSync(file).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The folders in a folder, links aside; none when it is no folder, or closed.
 * @param {string} dir
 * @returns {string[]}
 */
export function subfolders(dir) {
  try {
    return isFolder(dir)
      ? fs
          .readdirSync(dir, {withFileTypes: true})
          .filter(entry => entry.isDirectory())
          .map(entry => path.join(dir, entry.name))
      : [];
  } catch {
    return [];
  }
}

/**
 * Whether a path is a folder of this user's, not a link or another user's:
 * others can write in `/var/tmp` too.
 * @param {string} dir
 */
export function isOwnFolder(dir) {
  return (
    isFolder(dir) &&
    (process.getuid === undefined || fs.statSync(dir).uid === process.getuid())
  );
}

/**
 * Makes a folder that only this user can open, or closes one that is there.
 * @param {string} dir
 */
export function ownFolder(dir) {
  fs.mkdirSync(dir, {mode: 0o700, recursive: true});
  if (!isOwnFolder(dir)) {
    throw new Error(`not a folder of this user's: ${dir}`);
  }
  fs.chmodSync(dir, 0o700);
}

/** The last removal asked for, which the next one waits for. */
let lastRemoval = Promise.resolve();

/**
 * Removes a folder with everything in it, links as links, without holding up
 * the sessions this process reads meanwhile. One removal runs at a time: it
 * already uses several threads, and packages are over 100,000 files.
 * @param {string} dir
 * @returns {Promise<void>}
 */
export function removeTree(dir) {
  const removal = lastRemoval.then(() =>
    fs.promises.rm(dir, {force: true, recursive: true}),
  );
  lastRemoval = removal.catch(() => {});
  return removal;
}

/** Calls macOS's clonefile(2) on a source and a destination. */
const CLONEFILE = [
  'import ctypes, sys',
  "libc = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)",
  'sys.exit(0 if libc.clonefile(sys.argv[1].encode(), sys.argv[2].encode(), 0) == 0 else 1)',
].join('\n');

/**
 * Copies a folder. On macOS the copy is a clone, so a copy of a whole
 * `node_modules` costs metadata, not bytes. Links are copied as links.
 * @param {string} from
 * @param {string} to
 */
export async function copyTree(from, to) {
  fs.rmSync(to, {force: true, recursive: true});
  fs.mkdirSync(path.dirname(to), {recursive: true});
  if (process.platform === 'darwin') {
    // clonefile(2) clones a whole folder in one call, in seconds even for the
    // repository with its node_modules; `cp -c` clones file by file.
    const cloned = await run(['python3', '-c', CLONEFILE, from, to], {
      cwd: path.dirname(to),
      timeoutMs: 900_000,
    });
    if (cloned.code === 0) {
      return;
    }
    fs.rmSync(to, {force: true, recursive: true});
    const copied = await run(['cp', '-c', '-R', from, to], {
      cwd: path.dirname(to),
      timeoutMs: 900_000,
    });
    if (copied.code === 0) {
      return;
    }
  }
  fs.cpSync(from, to, {recursive: true, verbatimSymlinks: true});
}

/**
 * Every file under a folder, as paths from it, sorted, without
 * `node_modules`, `.git` and build output.
 * @param {string} root
 * @param {string[]} [skip]
 * @returns {string[]}
 */
export function listFiles(root, skip = ['node_modules', '.git', 'dist']) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = dir => {
    for (const entry of fs
      .readdirSync(dir, {withFileTypes: true})
      .sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (skip.includes(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        found.push(path.relative(root, full));
      }
    }
  };
  if (fs.existsSync(root)) {
    walk(root);
  }
  return found;
}

/**
 * A fingerprint of a folder's files and their contents.
 * @param {string} root
 * @param {string[]} [skip]
 */
export function hashTree(root, skip) {
  const hash = crypto.createHash('sha256');
  for (const file of listFiles(root, skip)) {
    hash.update(file).update('\0');
    hash.update(fs.readFileSync(path.join(root, file))).update('\0');
  }
  return hash.digest('hex');
}

/**
 * The files of a folder that a session added or changed, compared with a list
 * of what the folder started with.
 * @param {string} root
 * @param {Map<string, string>} started each starting file and a hash of it
 * @returns {{added: string[], changed: string[], removed: string[]}}
 */
export function changedFiles(root, started) {
  const now = new Map(
    listFiles(root).map(file => [file, hashFile(path.join(root, file))]),
  );
  return {
    added: [...now.keys()].filter(file => !started.has(file)),
    changed: [...now.keys()].filter(
      file => started.has(file) && started.get(file) !== now.get(file),
    ),
    removed: [...started.keys()].filter(file => !now.has(file)),
  };
}

/**
 * Each file of a folder and a hash of it.
 * @param {string} root
 */
export function snapshot(root) {
  return new Map(
    listFiles(root).map(file => [file, hashFile(path.join(root, file))]),
  );
}

/** @param {string} file */
function hashFile(file) {
  return crypto
    .createHash('sha256')
    .update(fs.readFileSync(file))
    .digest('hex');
}

/**
 * Writes JSON with a final newline.
 * @param {string} file
 * @param {unknown} value
 */
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * A line on stderr, with the time.
 * @param {string} message
 */
export function log(message) {
  process.stderr.write(
    `[eval ${new Date().toISOString().slice(11, 19)}] ${message}\n`,
  );
}
