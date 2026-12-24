/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// How a session is kept inside its workspace. Two modes:
//
// - `sandbox`: Claude Code's own OS sandbox confines its shell to the
//   session's folders, with no network. The system enforces it. Offered on
//   macOS only.
// - `audit`: no sandbox; the transcript audit (audit.mjs) fails any run whose
//   tools reached outside the session's folders. Needed where this process
//   already runs inside another macOS sandbox, which a nested one cannot enter
//   (some agent runners start their tools that way).
//
// The audit runs in both modes.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {TEMP_ROOTS} from './workspace.mjs';

/** The systems the sandbox mode is offered on. */
export const SANDBOX_SYSTEMS = ['darwin'];

/** @type {boolean | null} */
let insideCache = null;

/**
 * Whether this process already runs inside a macOS sandbox, where a nested
 * one cannot start: `sandbox-exec` itself is refused there.
 */
export function insideOuterSandbox() {
  if (insideCache !== null) {
    return insideCache;
  }
  insideCache = false;
  if (process.platform === 'darwin') {
    try {
      execFileSync(
        '/usr/bin/sandbox-exec',
        ['-p', '(version 1)(allow default)', '/usr/bin/true'],
        {stdio: ['ignore', 'ignore', 'pipe']},
      );
    } catch (error) {
      const stderr = String(
        /** @type {{stderr?: unknown}} */ (error).stderr ?? '',
      );
      insideCache = /Operation not permitted/.test(stderr);
    }
  }
  return insideCache;
}

/**
 * The folders the programs a session runs are installed in: node's
 * installation prefix (the folder above its bin), and for each link in the
 * session's bin, the package folder its real file is in.
 * @param {string} bin
 * @returns {string[]}
 */
export function installations(bin) {
  const prefix = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  /** @type {string[]} */
  const found = [prefix];
  if (fs.existsSync(bin)) {
    for (const name of fs.readdirSync(bin)) {
      const target = fs.realpathSync(path.join(bin, name));
      // The package folder: up from the file to the folder with package.json.
      let dir = path.dirname(target);
      while (
        dir !== path.dirname(dir) &&
        !fs.existsSync(path.join(dir, 'package.json'))
      ) {
        dir = path.dirname(dir);
      }
      found.push(dir === path.dirname(dir) ? path.dirname(target) : dir);
    }
  }
  return [...new Set(found)];
}

/**
 * Why the sandbox mode cannot run here, or null when it can.
 * @param {string} [platform]
 * @param {boolean} [inside] whether this process runs inside another sandbox
 * @returns {string | null}
 */
export function sandboxUnavailable(
  platform = process.platform,
  inside = insideOuterSandbox(),
) {
  if (!SANDBOX_SYSTEMS.includes(platform)) {
    return (
      `the sandbox mode is offered on ${SANDBOX_SYSTEMS.join(', ')} only, and this is ${platform}.\n` +
      '    Fix: pass --confine=audit.'
    );
  }
  if (inside) {
    return (
      "this process runs inside another sandbox, and the agent's sandbox cannot start\n" +
      '    inside it: every shell command would fail.\n' +
      '    Fix: run where nothing sandboxes this process, or pass --confine=audit to rely on the transcript audit.'
    );
  }
  return null;
}

/**
 * The places a sandboxed shell may not read: the users' homes (the repository
 * is in one) and the temp folders (the other runs are there). The workspace and
 * the session's own folders are given back by `sandboxSettings`.
 * @param {string} repoRoot
 */
export function closedPlaces(repoRoot) {
  const home = os.homedir();
  const homes = path.dirname(home) === '/' ? home : path.dirname(home);
  const places = [homes, repoRoot, ...TEMP_ROOTS]
    .filter(place => fs.existsSync(place))
    .map(place => fs.realpathSync(place));
  // A place inside another closed place is closed already.
  return [...new Set(places)].filter(
    place =>
      !places.some(
        other => other !== place && place.startsWith(other + path.sep),
      ),
  );
}

/**
 * The agent's settings for one session. In `sandbox` mode the shell is
 * confined to the workspace and the session's own folders, with no network; a
 * session ends at once where the sandbox cannot start. In `audit` mode the
 * sandbox is off.
 * @param {{mode: 'sandbox' | 'audit', workspace: string, tmp: string, home: string, repoRoot: string}} given
 */
export function agentSettings({mode, workspace, tmp, home, repoRoot}) {
  if (mode === 'audit') {
    return {sandbox: {enabled: false}};
  }
  /** @param {string} place */
  const real = place => (fs.existsSync(place) ? fs.realpathSync(place) : place);
  const denied = closedPlaces(repoRoot).map(real);
  const open = [real(workspace), real(tmp), real(home)];
  // The installations of the programs a session runs (node, and the npm, npx
  // and pnpm linked into its bin), where they sit under a closed place: nvm,
  // fnm, volta and asdf install under the home folder, and npm's real file is
  // in the installation's lib, not its bin.
  for (const installation of installations(path.join(home, 'bin'))) {
    if (
      denied.some(
        place =>
          installation === place || installation.startsWith(place + path.sep),
      )
    ) {
      open.push(installation);
    }
  }
  return {
    sandbox: {
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: true,
      enabled: true,
      failIfUnavailable: true,
      filesystem: {allowRead: open, denyRead: [...new Set(denied)]},
    },
  };
}
