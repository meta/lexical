/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {spawnSync} from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

// `pnpm run flow` runs scripts/check-flow-types.mjs. These tests run a copy of
// it (so it has to stay free of imports of its siblings) as a real process, in
// a directory laid out like a checkout whose `flow-bin` is a stand-in package.
// The stand-in's "Flow binary" is node itself, so the `full-check` argument the
// script gives Flow names a file in that directory, which each test writes to
// say what Flow does.
const SCRIPT = path.resolve(
  import.meta.dirname,
  '..',
  '..',
  'check-flow-types.mjs',
);

// As in keyboardShortcutFlow.test.ts, the process gets less time than the test
// waiting for it, so a hang is reported as that process's error rather than as
// a timed out test, and the fixture is still removed.
const PROCESS_TIMEOUT = 20_000;
const TEST_TIMEOUT = 25_000;

let root: string;

beforeEach(() => {
  // The spaces in the path catch a spawn through a shell that does not quote it
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'check flow types '));
  // `full-check` has no extension, so what contains it decides how it runs
  fs.writeFileSync(path.join(root, 'package.json'), '{"type": "commonjs"}');
  fs.mkdirSync(path.join(root, 'scripts'));
  fs.copyFileSync(SCRIPT, path.join(root, 'scripts', 'check-flow-types.mjs'));
});

afterEach(() => {
  fs.rmSync(root, {force: true, recursive: true});
});

// What `require('flow-bin')` gives: the path of the Flow executable, or null
// where flow-bin ships none.
function installFlowBin(executable: string | null): void {
  const dir = path.join(root, 'node_modules', 'flow-bin');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({main: 'index.js', name: 'flow-bin', version: '0.0.0'}),
  );
  fs.writeFileSync(
    path.join(dir, 'index.js'),
    `module.exports = ${JSON.stringify(executable)};\n`,
  );
}

function runScript(fullCheck: string, nodeArgs: string[] = []) {
  fs.writeFileSync(path.join(root, 'full-check'), fullCheck);
  const result = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(root, 'scripts', 'check-flow-types.mjs')],
    {
      cwd: root,
      encoding: 'utf8',
      env: {...process.env, LEXICAL_FLOW_TEST: 'forwarded'},
      timeout: PROCESS_TIMEOUT,
    },
  );
  if (result.error) {
    // The process could not run to completion (it timed out, for one)
    throw result.error;
  }
  return result;
}

// Everything the process printed, to show with a failed assertion
function outputOf(result: ReturnType<typeof runScript>): string {
  return `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`;
}

// What the stand-in Flow reports about how it was started
function reportOf(stdout: string): unknown {
  const line = stdout.split(/\r?\n/).find(l => l.startsWith('report '));
  return line === undefined
    ? undefined
    : JSON.parse(line.slice('report '.length));
}

describe('scripts/check-flow-types.mjs', {timeout: TEST_TIMEOUT}, () => {
  it('starts the executable flow-bin exports with exactly full-check, and passes its environment and output through', () => {
    installFlowBin(process.execPath);
    const result = runScript(`
      console.log('report ' + JSON.stringify({
        args: [require('path').basename(process.argv[1]), ...process.argv.slice(2)],
        cwd: require('fs').realpathSync(process.cwd()),
        env: process.env.LEXICAL_FLOW_TEST,
      }));
      console.error('Flow says hello');
    `);
    expect(result.status, outputOf(result)).toBe(0);
    expect(result.stdout).toContain('Running Flow...');
    expect(reportOf(result.stdout)).toEqual({
      args: ['full-check'],
      cwd: fs.realpathSync(root),
      env: 'forwarded',
    });
    expect(result.stderr).toContain('Flow says hello');
    expect(result.stderr).not.toContain('Flow failed');
  });

  it('exits with the status Flow exits with', () => {
    installFlowBin(process.execPath);
    const result = runScript(
      `console.error('Flow found errors'); process.exit(2);`,
    );
    expect(result.status, outputOf(result)).toBe(2);
    expect(result.stderr).toContain('Flow found errors');
    expect(result.stderr).toContain('Flow failed');
  });

  it('fails once, with a message, when Flow cannot be started', () => {
    installFlowBin(path.join(root, 'no such directory', 'flow'));
    const result = runScript('');
    // The failed start is followed by a close with a negative exit code, which
    // must neither replace the status nor repeat the message
    expect(result.status, outputOf(result)).toBe(1);
    expect(result.stderr).toContain('could not start Flow');
    expect(result.stderr.match(/Flow failed/g)).toHaveLength(1);
  });

  it('fails when flow-bin has no binary for the platform', () => {
    installFlowBin(null);
    const result = runScript('');
    expect(result.status, outputOf(result)).toBe(1);
    expect(result.stderr).toContain('flow-bin has no Flow binary');
  });

  // These two fail while the script still runs inside a Promise nobody waits
  // for, as Node then exits 0 unless an unhandled rejection is fatal.
  it('fails when flow-bin is missing, whatever Node does with unhandled rejections', () => {
    const result = runScript('', ['--unhandled-rejections=warn']);
    expect(result.status, outputOf(result)).toBe(1);
    expect(result.stderr).toContain('could not start Flow');
    expect(result.stderr).toContain('flow-bin');
  });

  it('fails when Flow cannot be spawned at all, whatever Node does with unhandled rejections', () => {
    // On Windows, Node refuses to spawn a .cmd file and spawn itself throws
    // (EINVAL, as it did for the .bin shim); elsewhere this file is just
    // missing, so the start fails with an error event.
    installFlowBin(path.join(root, 'flow.cmd'));
    const result = runScript('', ['--unhandled-rejections=warn']);
    expect(result.status, outputOf(result)).toBe(1);
    expect(result.stderr).toContain('could not start Flow');
  });

  // Only POSIX reports a signal. On Windows a process that kills itself just
  // has exit status 1.
  it.skipIf(process.platform === 'win32')(
    'fails when Flow is killed by a signal',
    () => {
      installFlowBin(process.execPath);
      const result = runScript(`process.kill(process.pid, 'SIGKILL');`);
      expect(result.status, outputOf(result)).toBe(1);
      expect(result.stderr).toContain('SIGKILL');
    },
  );
});
