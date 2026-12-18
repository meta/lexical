/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The agent: Claude Code in its headless mode, one fresh session per run, with
// nothing of this machine's settings, memory, plugins or servers but what the
// machine enforces for every session.

import fs from 'node:fs';
import path from 'node:path';

import {killGroup, spawnTracked} from './workspace.mjs';

/** The tools a session has: an editor's and a shell. No web, no subagents. */
export const TOOLS = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash'];

/**
 * The agent's arguments for one session. `--restricted` leaves this machine's
 * local settings, memory files and plugins unread and confines the file tools
 * to the working folder; the settings file decides the shell's sandbox (see
 * confine.mjs). README.md says what each flag is for.
 *
 * Nothing of the task is on the command line: the prompt goes in on standard
 * input, and the settings and project instructions in files. A command line
 * is what `pkill -f vite` matches, and a session's own commands must not match
 * another session's agent.
 * @param {{model: string, budgetUsd: number, settingsFile: string, instructionsFile?: string | null}} given
 * `instructionsFile` holds the workspace's own project instructions (its
 * CLAUDE.md), which `--restricted` leaves unread and the agent reads in a real
 * project, so they are given back.
 * @returns {string[]}
 */
export function agentArgs({model, budgetUsd, settingsFile, instructionsFile}) {
  return [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    model,
    '--restricted',
    '--settings',
    settingsFile,
    '--tools',
    TOOLS.join(','),
    '--allowedTools',
    ...TOOLS,
    '--permission-mode',
    'dontAsk',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--max-budget-usd',
    String(budgetUsd),
    ...(instructionsFile === undefined || instructionsFile === null
      ? []
      : ['--append-system-prompt-file', instructionsFile]),
  ];
}

/**
 * The text of a session's instructions file, as the agent shows a project's
 * instructions.
 * @param {{name: string, text: string}} instructions
 */
export function instructionsText({name, text}) {
  return `Contents of ${name} (project instructions, checked into the codebase):\n\n${text}`;
}

/**
 * A workspace's project instructions, as Claude Code reads them: its CLAUDE.md,
 * with each `@path` line replaced by that file (and that file's own, up to
 * five deep), or else its AGENTS.md, which agents that read it look for. Null
 * when it has neither.
 * @param {string} workspace
 * @returns {{name: string, text: string} | null}
 */
export function projectInstructions(workspace) {
  /** @param {string} file */
  const read = file =>
    fs.existsSync(file) && fs.statSync(file).isFile()
      ? fs.readFileSync(file, 'utf8')
      : null;
  /**
   * @param {string} file
   * @param {number} depth
   * @returns {string | null}
   */
  const expand = (file, depth) => {
    const text = read(file);
    if (text === null || depth > 5) {
      return text;
    }
    return text
      .split('\n')
      .map(line => {
        const imported = /^@(\S+)\s*$/.exec(line);
        return imported === null
          ? line
          : (expand(path.resolve(path.dirname(file), imported[1]), depth + 1) ??
              line);
      })
      .join('\n');
  };
  const claude = expand(path.join(workspace, 'CLAUDE.md'), 0);
  if (claude !== null) {
    return {name: 'CLAUDE.md', text: claude};
  }
  const agents = read(path.join(workspace, 'AGENTS.md'));
  return agents === null ? null : {name: 'AGENTS.md', text: agents};
}

/**
 * A folder of links to node, the npm that came with it, and pnpm, and nothing
 * else: node's own folder can hold every other program of its package manager.
 * @param {string} dir
 */
export function nodeBin(dir) {
  fs.mkdirSync(dir, {recursive: true});
  const home = path.dirname(fs.realpathSync(process.execPath));
  /** @type {[string, string | null][]} */
  const programs = [
    ['node', path.join(home, 'node')],
    ['npm', path.join(home, 'npm')],
    ['npx', path.join(home, 'npx')],
    // pnpm, which this repository's own commands (`pnpm run ...`) use.
    ['pnpm', onPath('pnpm')],
  ];
  for (const [name, target] of programs) {
    const link = path.join(dir, name);
    if (target !== null && fs.existsSync(target) && !fs.existsSync(link)) {
      fs.symlinkSync(fs.realpathSync(target), link);
    }
  }
  return dir;
}

/**
 * Where a program is on this process's PATH, or null.
 * @param {string} name
 */
function onPath(name) {
  for (const dir of (process.env.PATH ?? '').split(':')) {
    const file = path.join(dir, name);
    if (dir !== '' && fs.existsSync(file)) {
      return file;
    }
  }
  return null;
}

/**
 * What a session is given of this machine: node and the system's commands, a
 * home, a config folder and a temp folder of its own, and the variables that
 * `extra` names (confine.mjs adds the ones its mode needs). No path of the
 * repository, and no login: the agent's own credential helper, set by managed
 * settings, signs it in.
 * @param {{workspace: string, home: string, tmp: string, extra?: Record<string, string>}} given
 * @returns {Record<string, string>}
 */
export function agentEnv({workspace, home, tmp, extra = {}}) {
  return {
    CLAUDE_CODE_TMPDIR: tmp,
    CLAUDE_CONFIG_DIR: path.join(home, 'config'),
    HOME: home,
    LANG: 'en_US.UTF-8',
    // npm keeps its cache and logs where the session may write, and runs
    // offline: an install (`npm install x`, `npx` of a package the app does
    // not have) fails on its own, as it does in the sandbox mode.
    NPM_CONFIG_CACHE: path.join(tmp, 'npm'),
    NPM_CONFIG_OFFLINE: 'true',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    PATH: [
      path.join(workspace, 'node_modules/.bin'),
      nodeBin(path.join(home, 'bin')),
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ].join(':'),
    TMPDIR: tmp,
    ...extra,
  };
}

/** The first Claude Code release with `--restricted`, which a session needs. */
export const MINIMUM_VERSION = '2.1.248';

/**
 * Whether a `claude --version` line names a release at least
 * MINIMUM_VERSION.
 * @param {string} version
 */
export function recentEnough(version) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (match === null) {
    return false;
  }
  const have = match.slice(1).map(Number);
  const need = MINIMUM_VERSION.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (have[i] !== need[i]) {
      return have[i] > need[i];
    }
  }
  return true;
}

/**
 * @typedef {object} Session
 * @property {string[]} lines every line the agent printed: its events, one each
 * @property {string} stderr the last 20 KB of what it complained of
 * @property {number | null} exitCode
 * @property {string | null} signal the signal that ended it, if one did
 * @property {boolean} timedOut
 * @property {string | null} spawnError
 * @property {string | null} stoppedFor set when the harness stopped it early
 */

/**
 * Runs one session and records what it printed. A session that starts on
 * another model than the one asked for is stopped at once: it can never count.
 * @param {{bin: string, args: string[], input: string, cwd: string, env: Record<string, string>, timeoutMs: number, model: string, transcript: string, onLines?: (lines: string[]) => string | null}} given
 * `input` is the prompt, given on standard input; `transcript` is the file that
 * receives every line. `onLines` sees each batch of lines as it arrives, and
 * stops the session at once when it returns why (see codexStop).
 * @returns {Promise<Session>}
 */
export function runSession({
  bin,
  args,
  input,
  cwd,
  env,
  timeoutMs,
  model,
  transcript,
  onLines,
}) {
  fs.mkdirSync(path.dirname(transcript), {recursive: true});
  return new Promise(resolve => {
    const child = spawnTracked([bin, ...args], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (child.stdin !== null) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
    /** @type {string[]} */
    const lines = [];
    let buffered = '';
    let stderr = '';
    let timedOut = false;
    /** @type {string | null} */
    let spawnError = null;
    /** @type {string | null} */
    let stoppedFor = null;
    let settled = false;
    const {stdout, stderr: errors} = child;
    if (stdout === null || errors === null) {
      throw new Error('a session was started without pipes');
    }
    stdout.setEncoding('utf8');
    stdout.on('data', chunk => {
      buffered += chunk;
      const parts = buffered.split('\n');
      buffered = parts.pop() ?? '';
      const fresh = parts.filter(Boolean);
      lines.push(...fresh);
      const stop = onLines === undefined ? null : onLines(fresh);
      const started = initModel(fresh);
      if (stoppedFor === null && stop !== null) {
        stoppedFor = stop;
        killGroup(child);
      } else if (started !== null && !sameModel(started, model)) {
        stoppedFor = `started on ${started}, not ${model}`;
        killGroup(child);
      }
    });
    errors.on('data', chunk => {
      stderr = (stderr + String(chunk)).slice(-20_000);
    });
    /** @type {string | null} */
    let signal = null;
    /** @param {number | null} exitCode */
    const finish = exitCode => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      killGroup(child);
      if (buffered) {
        lines.push(buffered);
      }
      fs.writeFileSync(transcript, lines.map(line => `${line}\n`).join(''));
      resolve({
        exitCode,
        lines,
        signal,
        spawnError,
        stderr,
        stoppedFor,
        timedOut,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
    }, timeoutMs);
    child.on('error', error => {
      spawnError = String(error);
      finish(null);
    });
    child.on('close', (exitCode, ended) => {
      signal = ended;
      finish(exitCode);
    });
  });
}

/**
 * Whether the model a session reports is the one asked for. An alias
 * (`sonnet`) cannot be checked against an id, so it always matches; pass full
 * ids to pin a model.
 * @param {string} reported
 * @param {string} asked
 */
export function sameModel(reported, asked) {
  if (!asked.includes('-')) {
    return true;
  }
  // The gateway may report a dated id (`claude-haiku-4-5@20251001`) or a
  // context variant (`claude-opus-5-5[1m]`) of the id asked for.
  return (
    reported === asked ||
    reported.startsWith(`${asked}@`) ||
    reported.startsWith(`${asked}[`)
  );
}

/** @param {string} line */
function parseLine(line) {
  try {
    const event = JSON.parse(line);
    return typeof event === 'object' && event !== null ? event : null;
  } catch {
    return null;
  }
}

/**
 * The model a session reports in its first event, or null.
 * @param {string[]} lines
 * @returns {string | null}
 */
export function initModel(lines) {
  for (const line of lines) {
    const event = parseLine(line);
    if (event !== null && event.type === 'system' && event.subtype === 'init') {
      return typeof event.model === 'string' ? event.model : null;
    }
  }
  return null;
}

/**
 * @typedef {object} ToolCall
 * @property {string} tool
 * @property {string} what the command, path or pattern it was pointed at
 * @property {'ok' | 'refused' | 'failed'} outcome
 * @property {object} input
 * @property {string} [returned] the start of what it gave back
 */

/**
 * @typedef {object} Transcript
 * @property {string} final the agent's last message; kept, never scored
 * @property {number | null} turns
 * @property {number | null} costUsd the agent's own estimate
 * @property {number} tokens
 * @property {boolean} isError
 * @property {string | null} subtype
 * @property {string | null} initModel
 * @property {string[]} models every model the session used
 * @property {ToolCall[]} calls every use of a tool, in order
 */

/**
 * Reads what a session printed. Undefined when nothing it printed is a result.
 * @param {string[]} lines
 * @returns {Transcript | undefined}
 */
export function parseTranscript(lines) {
  const events = lines.map(parseLine).filter(event => event !== null);
  const result = events.findLast(event => event.type === 'result');
  if (result === undefined) {
    return undefined;
  }
  const usage = result.usage ?? {};
  const tokens = [
    'input_tokens',
    'cache_creation_input_tokens',
    'cache_read_input_tokens',
    'output_tokens',
  ].reduce(
    (sum, key) => sum + (typeof usage[key] === 'number' ? usage[key] : 0),
    0,
  );
  /** @param {string} role */
  const blocks = role =>
    events
      .filter(
        event =>
          event.type === role &&
          Boolean(event.message) &&
          Array.isArray(event.message.content),
      )
      .flatMap(event => event.message.content);
  const refused = new Set(
    (result.permission_denials ?? []).map(
      (/** @type {{tool_use_id: string}} */ denial) => denial.tool_use_id,
    ),
  );
  /** @param {{content?: unknown}} block */
  const text = ({content}) =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .map(part =>
              part && typeof part.text === 'string' ? part.text : '',
            )
            .join('\n')
        : '';
  const results = new Map(
    blocks('user')
      .filter(block => block.type === 'tool_result')
      .map(block => [
        block.tool_use_id,
        {failed: block.is_error === true, text: text(block)},
      ]),
  );
  /** @type {ToolCall[]} */
  const calls = blocks('assistant')
    .filter(block => block.type === 'tool_use')
    .map(({id, name, input = {}}) => {
      const gave = results.get(id) ?? {failed: false, text: ''};
      return {
        input,
        outcome: refused.has(id) ? 'refused' : gave.failed ? 'failed' : 'ok',
        returned: gave.text.slice(0, 600),
        tool: name,
        what: String(
          input.command ??
            input.file_path ??
            [input.path, input.pattern]
              .filter(part => part !== undefined)
              .join(' '),
        ),
      };
    });
  return {
    calls,
    costUsd:
      typeof result.total_cost_usd === 'number' ? result.total_cost_usd : null,
    final: typeof result.result === 'string' ? result.result : '',
    initModel: initModel(lines),
    isError: result.is_error === true,
    models: result.modelUsage ? Object.keys(result.modelUsage) : [],
    subtype: typeof result.subtype === 'string' ? result.subtype : null,
    tokens,
    turns: typeof result.num_turns === 'number' ? result.num_turns : null,
  };
}

/**
 * What macOS says when a sandbox cannot start inside another one.
 */
const SANDBOX_REFUSED = /sandbox-exec: sandbox_apply: Operation not permitted/;

/**
 * Whether the agent's sandbox refused to start a session's shell commands.
 * Claude Code runs each command under `sandbox-exec`; where the agent itself
 * already runs inside a macOS sandbox (some managed installs launch it that
 * way), every command fails before it starts, and the session carries on
 * without having run any.
 * @param {string[]} lines
 */
export function sandboxRefused(lines) {
  return lines.some(line => SANDBOX_REFUSED.test(line));
}

/**
 * Whether a session got any reply from the model.
 * @param {string[]} lines
 */
export function reachedModel(lines) {
  return lines.some(line => {
    const event = parseLine(line);
    // Claude Code prints an error it made up itself (a failed sign-in, a
    // server error) as an assistant message from the model `<synthetic>`.
    return (
      event !== null &&
      event.type === 'assistant' &&
      !(event.message && event.message.model === '<synthetic>')
    );
  });
}

/**
 * How a session ended.
 *
 * - `finished`: it exited cleanly with a result; its work is graded.
 * - `unfinished`: it ran out of time or budget, or exited with an error after
 *   it reached the model. A failed run of its cell, counted apart from a wrong
 *   answer.
 * - `not-started`: it never reached the model, or ran on another model. It says
 *   nothing about Lexical, so it is in no rate, and it is tried once more.
 * @param {Session} session
 * - A session whose shell commands the agent's sandbox refused to start is
 *   `not-started` too, with `sandboxFailed` set: its commands never ran, so
 *   its work says nothing, and every other session would fail the same way.
 * @returns {{state: 'finished' | 'unfinished' | 'not-started', why: string, transcript?: Transcript, sandboxFailed?: boolean}}
 */
export function settle(session) {
  if (session.spawnError !== null) {
    return {
      state: 'not-started',
      why: `could not start: ${session.spawnError}`,
    };
  }
  if (session.stoppedFor !== null) {
    return {state: 'not-started', why: session.stoppedFor};
  }
  // A signal the harness did not send (it sends one only for time, or for the
  // wrong model) came from outside: the machine, or a person. The run says
  // nothing about Lexical, so it is tried again, as one that never started.
  if (session.signal !== null && !session.timedOut) {
    return {
      state: 'not-started',
      transcript: parseTranscript(session.lines),
      why: `stopped by ${session.signal} from outside the harness`,
    };
  }
  const transcript = parseTranscript(session.lines);
  if (sandboxRefused(session.lines)) {
    return {
      sandboxFailed: true,
      state: 'not-started',
      transcript,
      why: "the agent's sandbox could not start, so none of its shell commands ran",
    };
  }
  const said = session.stderr
    .trim()
    .split('\n')
    .slice(-3)
    .join(' ')
    .slice(-300);
  if (session.timedOut) {
    return {state: 'unfinished', transcript, why: 'stopped for time'};
  }
  if (transcript === undefined && reachedModel(session.lines)) {
    return {
      state: 'unfinished',
      why: `ended without a result (exit ${String(session.exitCode)})${said ? `: ${said}` : ''}`,
    };
  }
  if (transcript === undefined) {
    return {
      state: 'not-started',
      why: `printed no result (exit ${String(session.exitCode)})${said ? `: ${said}` : ''}`,
    };
  }
  // No tokens and no reply or tool call: the model never answered. Tokens
  // alone count as reaching it (a Codex turn can use them and say nothing).
  if (transcript.tokens === 0 && !reachedModel(session.lines)) {
    return {
      state: 'not-started',
      transcript,
      why: transcript.final || said || 'no reply',
    };
  }
  if (transcript.subtype === 'error_max_budget_usd') {
    return {state: 'unfinished', transcript, why: 'stopped at its budget'};
  }
  if (session.exitCode !== 0 || transcript.isError) {
    return {
      state: 'unfinished',
      transcript,
      why: `exited with ${String(session.exitCode)} (${transcript.subtype ?? 'error'})`,
    };
  }
  return {state: 'finished', transcript, why: ''};
}
