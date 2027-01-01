/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Processes that outlive the session that started them. An agent runs each of
// its commands in a process group of its own, so stopping the agent does not
// stop them.

import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

import {isFolder, isInside, log} from './workspace.mjs';

/**
 * Stops whatever sessions started that outlived them (a daemon such as a Flow
 * server, or a command backgrounded in a process group of its own): every
 * process whose command line names a folder of theirs, or whose working folder
 * is inside it, with its whole process group. This process waits for it, so
 * that it can run on a signal, when nothing else may go on.
 * @param {string} folder a session's run folder, or the folder of them all
 */
export function stopLeftovers(folder) {
  // Not through a link: what works in the folder behind it is no session's.
  if (!isFolder(folder)) {
    return;
  }
  const root = fs.realpathSync(folder);
  /** @type {Set<number>} */
  const pids = new Set();
  const escaped = `${root}/`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const line of output('/usr/bin/pgrep', ['-f', escaped], 30_000)) {
    if (/^\d+$/.test(line.trim())) {
      pids.add(Number(line.trim()));
    }
  }
  const cwds = output('lsof', ['-a', '-d', 'cwd', '-Fpn'], 60_000);
  if (cwds.length === 0) {
    log(
      `could not run lsof, so processes left working in ${folder} were not looked for`,
    );
  }
  let pid = 0;
  for (const line of cwds) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('n') && isInside(line.slice(1), root)) {
      pids.add(pid);
    }
  }
  // This process and what started it: a script can name the folder too.
  for (let own = process.pid; own > 1; own = field(own, 'ppid') ?? 0) {
    pids.delete(own);
  }
  const ownGroup = field(process.pid, 'pgid');
  for (const target of pids) {
    // A process with a terminal is a person's (a shell that went into the run
    // folder to read it): left alone.
    if (hasTerminal(target)) {
      continue;
    }
    const group = field(target, 'pgid');
    try {
      if (group !== null && group !== ownGroup) {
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
 * The lines a command prints; none when it cannot run or takes too long.
 * @param {string} command
 * @param {string[]} args
 * @param {number} timeout
 * @returns {string[]}
 */
function output(command, args, timeout) {
  const ran = spawnSync(command, args, {
    cwd: os.tmpdir(),
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${process.env.PATH ?? ''}:/usr/sbin:/usr/bin`,
    },
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout,
  });
  return (ran.stdout ?? '').split('\n').filter(Boolean);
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
 * A process's group or parent, or null when it is gone.
 * @param {number} pid
 * @param {'pgid' | 'ppid'} name
 */
function field(pid, name) {
  try {
    const value = Number(
      execFileSync('/bin/ps', ['-o', `${name}=`, '-p', String(pid)], {
        encoding: 'utf8',
      }).trim(),
    );
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}
