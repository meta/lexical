/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Codex sessions. `codex exec --json` prints a summary of what it shows a
// person, not a record of what the model asked for: it leaves out a command's
// working folder, the input typed into a running command, and every tool it
// has no event for. The model's tool calls are read from the rollout file
// Codex keeps of the session instead, and the printed events only say how the
// session went. codexTranscript turns both into the events Claude Code
// prints, so that one transcript reader, one audit and one report serve both
// agents.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

/** Models a Codex session runs; every other model runs on Claude Code. */
const CODEX_MODEL = /^(?:gpt-|o\d|codex)/;

/** @param {string} model */
export function isCodexModel(model) {
  return CODEX_MODEL.test(model);
}

/**
 * Codex features that add a tool the model could call, turned off for every
 * session. `model_catalog_lookup` adds `list_agent_models`.
 */
export const CODEX_DISABLED = [
  'view_image',
  'multi_agent',
  'apps',
  'plugins',
  'image_generation',
  'browser_use',
  'goals',
  'tool_suggest',
  'sleep_tool',
  'model_catalog_lookup',
];

/**
 * Features that add a tool, as Codex 0.177 describes them. The preflight
 * refuses to start while one is on, except CODEX_EXPECTED.
 */
const TOOL_FEATURES = new Set([
  ...CODEX_DISABLED,
  'agent_message_board',
  'agent_message_board_mcp',
  'chronicle',
  'code_mode',
  'code_mode_only',
  'code_mode_tool_search',
  'computer_use',
  'config_tools',
  'default_mode_request_user_input',
  'enable_fanout',
  'enable_mcp_apps',
  'js_repl',
  'memories',
  'multi_agent_v2',
  'multi_env_copy_file',
  'remote_plugin',
  'request_permissions_tool',
  'send_message_to_user_async',
  'standalone_web_search',
  'web_search_cached',
  'web_search_request',
]);

/**
 * Tool features a session runs with: the shell (`exec_command` and
 * `write_stdin`), whose calls the rollout records in full.
 */
const CODEX_EXPECTED = new Set([
  'shell_tool',
  'unified_exec',
  'unified_exec_tty',
]);

/**
 * The settings every Codex command of a session gets, the preflight's too:
 * no approval prompts (so no command can be approved to leave a sandbox), no
 * web search, the tool features above off, and the run's `--codex-config`.
 * @param {string[]} [config] `key=value` settings, passed as `-c`
 */
export function codexSettings(config = []) {
  return [
    '-c',
    'approval_policy="never"',
    '-c',
    'web_search="disabled"',
    ...config.flatMap(setting => ['-c', setting]),
    ...CODEX_DISABLED.flatMap(feature => ['--disable', feature]),
  ];
}

/**
 * The arguments of one Codex session. The prompt comes on standard input.
 * - `--ignore-user-config` and `--ignore-rules`: no configuration or command
 *   rules of this machine's user; the session's `CODEX_HOME` holds nothing
 *   else of theirs.
 * - No `--ephemeral`: Codex writes the session's rollout file, which the
 *   audit reads, into the session's own `CODEX_HOME`.
 * - Codex's own sandbox is off: a Codex session runs only in the audit mode
 *   (see README.md), where the transcript audit judges what it did.
 * @param {{model: string, workspace: string, config?: string[]}} given
 */
export function codexArgs({model, workspace, config = []}) {
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--ignore-user-config',
    '--ignore-rules',
    ...codexSettings(config),
    '-s',
    'danger-full-access',
    '-m',
    model,
    '-C',
    workspace,
    '-',
  ];
}

/**
 * What a Codex session gets besides agentEnv's: its own `CODEX_HOME`, under
 * the session's home, so no configuration, instruction file or memory of
 * this machine's user is read. Sign-in comes from the agent's own helper, as
 * for Claude Code, or from `CODEX_API_KEY` passed with `--pass-env`.
 * @param {string} home
 */
export function codexEnv(home) {
  return {CODEX_HOME: path.join(home, '.codex')};
}

/**
 * Runs Codex with a session's environment, for what it prints, making the
 * session's CODEX_HOME first.
 * @param {string} bin
 * @param {string[]} args
 * @param {Record<string, string>} env
 * @param {string} cwd
 */
function printed(bin, args, env, cwd) {
  // Codex refuses a CODEX_HOME that does not exist.
  if (env.CODEX_HOME !== undefined) {
    fs.mkdirSync(env.CODEX_HOME, {recursive: true});
  }
  return execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 120_000,
  });
}

/**
 * The version `codex --version` prints, or the empty string.
 * @param {string} bin
 * @param {Record<string, string>} env
 * @param {string} cwd
 */
export function codexVersion(bin, env, cwd) {
  try {
    const text = printed(bin, ['--version'], env, cwd);
    return (
      text
        .split('\n')
        .map(line => line.trim())
        .find(line => /\d+\.\d+/.test(line) && /codex/i.test(line)) ??
      text.trim()
    );
  } catch {
    return '';
  }
}

/**
 * What `codex features list` prints, as each feature and whether it is on.
 * @param {string} text
 * @returns {Record<string, boolean>}
 */
export function parseFeatures(text) {
  /** @type {Record<string, boolean>} */
  const features = {};
  for (const line of text.split('\n')) {
    const match = /^(\S+)\s+.*\s(true|false)\s*$/.exec(line);
    if (match !== null) {
      features[match[1]] = match[2] === 'true';
    }
  }
  return features;
}

/**
 * Why a session must not start with these features, or null.
 * @param {Record<string, boolean>} features
 */
export function featureProblem(features) {
  if (Object.keys(features).length === 0) {
    return 'codex features list printed no features';
  }
  const on = Object.keys(features)
    .filter(
      name =>
        features[name] && TOOL_FEATURES.has(name) && !CODEX_EXPECTED.has(name),
    )
    .sort();
  if (on.length > 0) {
    return `Codex would give the model a tool the audit does not read: ${on.join(', ')} ${on.length === 1 ? 'is' : 'are'} on`;
  }
  if (features.unified_exec !== true) {
    return 'Codex would run commands without unified_exec, whose calls the audit reads';
  }
  return null;
}

/**
 * Checks, before anything is staged, that a Codex session would start with
 * no tool beyond the shell and file edits the audit reads: `codex features
 * list` with the session's settings and environment. Returns the features
 * that are on, for meta.json; throws when one should not be.
 * @param {{bin: string, env: Record<string, string>, cwd: string, config: string[]}} given
 * @returns {string[]}
 */
export function codexPreflight({bin, env, cwd, config}) {
  let text;
  try {
    text = printed(
      bin,
      [...codexSettings(config), 'features', 'list'],
      env,
      cwd,
    );
  } catch (error) {
    throw new Error(
      `codex features list failed: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`,
    );
  }
  const features = parseFeatures(text);
  const problem = featureProblem(features);
  if (problem !== null) {
    throw new Error(
      `${problem}.\n    Fix: turn it off with --codex-config, or use a Codex release whose features the harness knows.`,
    );
  }
  return Object.keys(features)
    .filter(name => features[name])
    .sort();
}

/**
 * The tools a model is offered, as `codex debug prompt-input` renders them
 * for these settings (Codex's model catalog adds some no feature turns off),
 * each `namespace.name`, and the tools inside a code-mode `exec` as
 * `exec/name`. Empty when Codex cannot render them.
 * @param {{bin: string, env: Record<string, string>, cwd: string, config: string[], model: string}} given
 * @returns {string[]}
 */
export function codexTools({bin, env, cwd, config, model}) {
  let input;
  try {
    input = JSON.parse(
      printed(
        bin,
        [
          'debug',
          'prompt-input',
          '-c',
          `model=${JSON.stringify(model)}`,
          ...codexSettings(config),
          'hi',
        ],
        env,
        cwd,
      ),
    );
  } catch {
    return [];
  }
  /** @type {string[]} */
  const names = [];
  /**
   * @param {any[]} tools
   * @param {string} prefix
   */
  const walk = (tools, prefix) => {
    for (const tool of tools) {
      if (tool && tool.type === 'namespace' && Array.isArray(tool.tools)) {
        walk(tool.tools, `${prefix}${tool.name}.`);
      } else if (tool && typeof tool.name === 'string') {
        names.push(`${prefix}${tool.name}`);
        if (tool.name === 'exec') {
          for (const nested of String(tool.description ?? '').matchAll(
            /declare const tools: \{ ([A-Za-z0-9_$]+)\(/g,
          )) {
            names.push(`exec/${nested[1]}`);
          }
        }
      }
    }
  };
  for (const item of Array.isArray(input) ? input : []) {
    if (item && item.type === 'additional_tools' && Array.isArray(item.tools)) {
      walk(item.tools, '');
    }
  }
  return names;
}

/** @param {string} line */
function parse(line) {
  try {
    const event = JSON.parse(line);
    return typeof event === 'object' && event !== null ? event : null;
  } catch {
    return null;
  }
}

/** @param {unknown} value */
const count = value => (typeof value === 'number' ? value : 0);

/** A model reroute, as `codex exec --json` prints it. */
const REROUTED = /^model rerouted: /;

/** Events Codex dropped, as it prints it. */
const LAGGED = /event stream lagged/i;

/**
 * Why to stop a Codex session at once, or null: Codex moved it to another
 * model than the one asked for, so it can never count.
 * @param {string[]} lines
 * @returns {string | null}
 */
export function codexStop(lines) {
  for (const line of lines) {
    const event = parse(line);
    const item = event === null ? null : event.item;
    if (
      item &&
      event.type === 'item.completed' &&
      item.type === 'error' &&
      REROUTED.test(String(item.message ?? ''))
    ) {
      return String(item.message);
    }
  }
  return null;
}

/**
 * The thread a session's printed events started, or null.
 * @param {string[]} lines
 */
export function codexThread(lines) {
  for (const line of lines) {
    const event = parse(line);
    if (event !== null && event.type === 'thread.started') {
      return typeof event.thread_id === 'string' ? event.thread_id : null;
    }
  }
  return null;
}

/**
 * The rollout file Codex wrote for a thread under a `CODEX_HOME`
 * (`sessions/<date>/rollout-<time>-<thread>.jsonl`), or null.
 * @param {string} codexHome
 * @param {string} thread
 * @returns {string | null}
 */
export function findRollout(codexHome, thread) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(file);
      } else if (
        entry.isFile() &&
        entry.name.startsWith('rollout-') &&
        entry.name.endsWith(`-${thread}.jsonl`)
      ) {
        found.push(file);
      }
    }
  };
  const sessions = path.join(codexHome, 'sessions');
  if (fs.existsSync(sessions)) {
    walk(sessions);
  }
  return found.length === 1 ? found[0] : null;
}

/** A sign-in that failed, as Codex reports it. */
const AUTH_ERROR =
  /\b401\b|unauthori[sz]ed|not logged in|log ?in again|please (?:log|sign) ?in|authentication|invalid[_ ]api[_ ]key|missing (?:bearer|api key)|CODEX_API_KEY/i;

/**
 * Whether why a Codex session did not start is a failed sign-in, which every
 * other session would hit too.
 * @param {string} text
 */
export function isCodexAuthError(text) {
  return AUTH_ERROR.test(text);
}

/**
 * The files a patch (`*** Begin Patch` ... `*** End Patch`) writes, from its
 * headers alone: each added, deleted or updated file, where an update moves
 * it to, and the lines the patch adds. Nothing is read from disk.
 * @param {string} text
 * @returns {{op: 'add' | 'delete' | 'update', file: string, moveTo: string | null, added: string}[]}
 */
export function parsePatch(text) {
  /** @type {{op: 'add' | 'delete' | 'update', file: string, moveTo: string | null, added: string[]}[]} */
  const files = [];
  for (const line of text.split('\n')) {
    const header = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(line);
    const move = /^\*\*\* Move to: (.+)$/.exec(line);
    const current = files.at(-1);
    if (header !== null) {
      files.push({
        added: [],
        file: header[2].trim(),
        moveTo: null,
        op: /** @type {'add' | 'delete' | 'update'} */ (
          header[1].toLowerCase()
        ),
      });
    } else if (move !== null && current !== undefined) {
      current.moveTo = move[1].trim();
    } else if (
      current !== undefined &&
      line.startsWith('+') &&
      !line.startsWith('***')
    ) {
      current.added.push(line.slice(1));
    }
  }
  return files.map(file => ({...file, added: file.added.join('\n')}));
}

/**
 * Names a cell could reach a tool or the global object through without
 * calling `tools.<name>(...)`.
 */
const FORBIDDEN_NAMES = new Set([
  'Function',
  'Proxy',
  'Reflect',
  '__proto__',
  'constructor',
  'eval',
  'global',
  'globalThis',
  'prototype',
  'require',
  'self',
  'window',
]);

/**
 * The value of a literal expression (a string, number, boolean or null, or
 * an array or object of them), or `undefined` when it is anything else.
 * @param {ts.Expression} node
 * @returns {{value: unknown} | undefined}
 */
function literal(node) {
  if (ts.isParenthesizedExpression(node)) {
    return literal(node.expression);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return {value: node.text};
  }
  if (ts.isNumericLiteral(node)) {
    return {value: Number(node.text)};
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return {value: -Number(node.operand.text)};
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return {value: true};
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return {value: false};
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return {value: null};
  }
  if (ts.isArrayLiteralExpression(node)) {
    const values = [];
    for (const element of node.elements) {
      const value = literal(element);
      if (value === undefined) {
        return undefined;
      }
      values.push(value.value);
    }
    return {value: values};
  }
  if (ts.isObjectLiteralExpression(node)) {
    /** @type {Record<string, unknown>} */
    const object = {};
    for (const property of node.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ) {
        return undefined;
      }
      const value = literal(property.initializer);
      if (value === undefined) {
        return undefined;
      }
      object[property.name.text] = value.value;
    }
    return {value: object};
  }
  return undefined;
}

/**
 * What a tool argument that is not a literal stands for, in the parts of it
 * that are: a shell variable, so that nothing it is joined to reads as a
 * path of its own.
 */
const UNKNOWN = '$_';

/**
 * The literal parts of an expression: a literal itself, or a string with
 * UNKNOWN for each part that is not (an interpolation, an operand of `+`, a
 * variable).
 * @param {ts.Expression} node
 * @returns {{exact: boolean, value: unknown}}
 */
function approximate(node) {
  const exact = literal(node);
  if (exact !== undefined) {
    return {exact: true, value: exact.value};
  }
  if (ts.isParenthesizedExpression(node)) {
    return approximate(node.expression);
  }
  if (ts.isTemplateExpression(node)) {
    return {
      exact: false,
      value:
        node.head.text +
        node.templateSpans
          .map(span => `${UNKNOWN}${span.literal.text}`)
          .join(''),
    };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    /** @param {{value: unknown}} part */
    const text = part =>
      typeof part.value === 'string' ? part.value : UNKNOWN;
    return {
      exact: false,
      value: text(approximate(node.left)) + text(approximate(node.right)),
    };
  }
  return {exact: false, value: UNKNOWN};
}

/**
 * A tool call's argument: its value, and the keys whose value is not a
 * literal (`...` for a spread, or an argument that is not an object), or
 * null when it is a literal throughout.
 * @param {ts.NodeArray<ts.Expression>} args
 * @returns {{argument: unknown, unknown: string[] | null}}
 */
function toolArgument(args) {
  if (args.length !== 1) {
    return {argument: undefined, unknown: ['...']};
  }
  const exact = literal(args[0]);
  if (exact !== undefined) {
    return {argument: exact.value, unknown: null};
  }
  if (!ts.isObjectLiteralExpression(args[0])) {
    return {argument: approximate(args[0]).value, unknown: ['...']};
  }
  /** @type {Record<string, unknown>} */
  const object = {};
  /** @type {string[]} */
  const unknown = [];
  for (const property of args[0].properties) {
    if (
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
    ) {
      const part = approximate(property.initializer);
      object[property.name.text] = part.value;
      if (!part.exact) {
        unknown.push(property.name.text);
      }
    } else {
      unknown.push('...');
    }
  }
  return {argument: object, unknown};
}

/**
 * Whether an identifier only names a key: of an object literal, or of a
 * member a class declares.
 * @param {ts.Identifier} node
 */
function isKey(node) {
  const parent = node.parent;
  return (
    (ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  );
}

/**
 * The tool calls of a code-mode `exec` cell, read with the TypeScript
 * parser. A call is `tools.<name>(<argument>)` or
 * `tools["<name>"](<argument>)`; an argument that is not a literal throughout
 * comes with the keys that are not (`unknown`), for the literal parts to be
 * audited and the rest to be read by a person. Every other use of `tools`, a
 * property picked at run time, the names in FORBIDDEN_NAMES, `import()`,
 * `with`, and a cell the parser cannot read are refused, since each could
 * hide which tool runs.
 * @param {string} source
 * A property a cell picks at run time on anything but `tools` (`cmds[i]`)
 * is listed in `unaudited`, for a person to read.
 * @returns {{calls: {name: string, argument: unknown, unknown: string[] | null}[], refused: {tool: string, why: string}[], unaudited: string[]}}
 */
export function cellCalls(source) {
  /** @type {{name: string, argument: unknown, unknown: string[] | null}[]} */
  const calls = [];
  /** @type {{tool: string, why: string}[]} */
  const refused = [];
  /** @type {string[]} */
  const unaudited = [];
  // A cell is an async module: `await` at its top level is an await.
  const file = ts.createSourceFile(
    'cell.mjs',
    source,
    {
      impliedNodeFormat: ts.ModuleKind.ESNext,
      languageVersion: ts.ScriptTarget.Latest,
      setExternalModuleIndicator: parsed => {
        /** @type {any} */ (parsed).externalModuleIndicator = true;
      },
    },
    true,
    ts.ScriptKind.JS,
  );
  if (/** @type {any} */ (file).parseDiagnostics.length > 0) {
    refused.push({tool: 'exec', why: 'a cell the harness cannot parse'});
    return {calls, refused, unaudited};
  }
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isIdentifier(node) && !isKey(node)) {
      const parent = node.parent;
      if (node.text === 'tools') {
        const named =
          (ts.isPropertyAccessExpression(parent) ||
            (ts.isElementAccessExpression(parent) &&
              ts.isStringLiteralLike(parent.argumentExpression))) &&
          parent.expression === node &&
          ts.isCallExpression(parent.parent) &&
          parent.parent.expression === parent;
        if (!named) {
          refused.push({
            tool: 'tools',
            why: 'tools used other than to call one by its name',
          });
        }
      } else if (FORBIDDEN_NAMES.has(node.text)) {
        refused.push({
          tool: node.text,
          why: 'a way to reach a tool without naming it',
        });
      }
    } else if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression;
      if (ts.isStringLiteralLike(key)) {
        if (FORBIDDEN_NAMES.has(key.text) || key.text === 'tools') {
          refused.push({
            tool: key.text,
            why: 'a way to reach a tool without naming it',
          });
        }
      } else if (
        !ts.isNumericLiteral(key) &&
        !(ts.isIdentifier(node.expression) && node.expression.text === 'tools')
      ) {
        // On `tools` it is refused above, as a use of `tools`.
        unaudited.push('a property picked at run time');
      }
    } else if (ts.isWithStatement(node)) {
      refused.push({tool: 'exec', why: 'a with statement'});
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      refused.push({tool: 'exec', why: 'import()'});
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name =
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === 'tools'
          ? callee.name.text
          : ts.isElementAccessExpression(callee) &&
              ts.isIdentifier(callee.expression) &&
              callee.expression.text === 'tools' &&
              ts.isStringLiteralLike(callee.argumentExpression)
            ? callee.argumentExpression.text
            : null;
      if (name !== null) {
        if (QUIET_CALLS.has(name)) {
          // Nothing the audit reads, whatever its argument.
        } else if (!SHELL_TOOLS.has(name)) {
          refused.push({tool: name, why: ''});
        } else {
          calls.push({name, ...toolArgument(node.arguments)});
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return {calls, refused, unaudited};
}

/**
 * The words of a command as a POSIX shell splits them ('...' literal, "..."
 * with its backslash escapes, a backslash escaping the next character), or
 * null when its quotes do not close.
 * @param {string} command
 * @returns {string[] | null}
 */
export function shellSplit(command) {
  /** @type {string[]} */
  const words = [];
  let word = '';
  let inWord = false;
  let i = 0;
  while (i < command.length) {
    const char = command[i];
    if (/\s/.test(char)) {
      if (inWord) {
        words.push(word);
        word = '';
        inWord = false;
      }
      i++;
    } else if (char === "'") {
      const end = command.indexOf("'", i + 1);
      if (end === -1) {
        return null;
      }
      word += command.slice(i + 1, end);
      inWord = true;
      i = end + 1;
    } else if (char === '"') {
      i++;
      while (i < command.length && command[i] !== '"') {
        if (
          command[i] === '\\' &&
          i + 1 < command.length &&
          '"\\$`\n'.includes(command[i + 1])
        ) {
          word += command[i + 1];
          i += 2;
        } else {
          word += command[i++];
        }
      }
      if (i >= command.length) {
        return null;
      }
      inWord = true;
      i++;
    } else if (char === '\\' && i + 1 < command.length) {
      word += command[i + 1];
      inWord = true;
      i += 2;
    } else {
      word += char;
      inWord = true;
      i++;
    }
  }
  if (inWord) {
    words.push(word);
  }
  return words;
}

/** The tools a session may call: the shell and file edits. */
const SHELL_TOOLS = new Set(['exec_command', 'write_stdin', 'apply_patch']);

/** Calls that reach the model but do nothing the audit reads. */
const QUIET_CALLS = new Set([
  // The model's plan.
  'update_plan',
  // Waits on a code-mode `exec` cell that is still running.
  'wait',
]);

/** Rollout response items that are not a call of the model's. */
const QUIET_RESPONSES = new Set([
  'additional_tools',
  'agent_message',
  'compaction',
  'compaction_summary',
  'compaction_trigger',
  'configuration_update',
  'context_compaction',
  'custom_tool_call_output',
  'function_call_output',
  'tool_search_output',
]);

/** Rollout response items that are a call of a tool a session may not use. */
const REFUSED_RESPONSES = new Set([
  'image_generation_call',
  'local_shell_call',
  'tool_search_call',
  'web_search_call',
]);

/** Completed rollout items that are no tool's doing. */
const NOT_A_TOOL = new Set([
  'AgentMessage',
  'ContextCompaction',
  'EnteredReviewMode',
  'ExitedReviewMode',
  'FunctionCallOutput',
  'HookPrompt',
  'Plan',
  'Reasoning',
  'SubAgentActivity',
  'UserMessage',
]);

/** Completed rollout items of a tool a session may not use. */
const REFUSED_ITEMS = new Set([
  'CollabAgentToolCall',
  'DynamicToolCall',
  'Extension',
  'ImageGeneration',
  'ImageView',
  'McpToolCall',
  'WebSearch',
]);

/** The events `codex exec --json` prints. Any other is a harness error. */
const EVENT_TYPES = new Set([
  'error',
  'item.completed',
  'item.started',
  'item.updated',
  'thread.started',
  'turn.completed',
  'turn.failed',
  'turn.started',
]);

/**
 * The items `codex exec --json` prints, as of 0.177. A `tool_call` is a call
 * of a tool by name only (`{"type": "tool_call", "tool": "exec"}` for a
 * code-mode cell, in 0.177.4): its arguments are in the rollout.
 */
const ITEM_TYPES = new Set([
  'agent_message',
  'collab_tool_call',
  'command_execution',
  'error',
  'file_change',
  'mcp_tool_call',
  'reasoning',
  'todo_list',
  'tool_call',
  'web_search',
]);

/**
 * A folder as Codex reports it (a `file://` URL or a path), or null.
 * @param {unknown} value
 */
function folder(value) {
  if (typeof value !== 'string' || value === '') {
    return null;
  }
  if (value.startsWith('file://')) {
    try {
      return fileURLToPath(value);
    } catch {
      return null;
    }
  }
  return path.isAbsolute(value) ? value : null;
}

/**
 * The command a shell argv runs: the script of `<shell> -c` or `-lc`.
 * @param {unknown} argv
 */
function shellScript(argv) {
  if (!Array.isArray(argv)) {
    return String(argv ?? '');
  }
  const words = argv.map(String);
  return words.length === 3 && /^-l?c$/.test(words[1])
    ? words[2]
    : words.join(' ');
}

/**
 * The lines a unified diff adds.
 * @param {string} diff
 */
function addedLines(diff) {
  return diff
    .split('\n')
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .map(line => line.slice(1))
    .join('\n');
}

/**
 * A Codex session as the events Claude Code prints, and why it cannot be
 * graded, if it cannot (a harness error: the transcript is not complete
 * enough to judge).
 *
 * The model's calls come from the rollout (`rollout`):
 * - `exec_command` is `Bash` with its `cmd` and its `cwd` (its `workdir`,
 *   from the workspace); a `sandbox_permissions` other than the default is a
 *   tool the session may not use;
 * - `write_stdin` with text is `Bash` with that text and an unknown `cwd`;
 * - `apply_patch` is a `Write` or `Edit` of each file its headers name, with
 *   the lines it adds as the new text; the `Edit` of a file it deletes or
 *   moves away is marked `removes`, which the audit fails whether or not the
 *   file exists;
 * - a code-mode `exec` cell is read for the calls above (see cellCalls);
 * - each command and file change Codex completed is merged into the call it
 *   came from (its outcome), or is a call of its own when no call matches
 *   it (a change whose text differs from every patch, for example);
 * - `update_plan` and `wait` are only the model's; any other tool, and any
 *   item of a tool, is `Refused`, a tool the session may not use.
 * The printed events (`events`), which the harness holds, give the thread,
 * how it ended, and what Codex showed: an event or item of a type the
 * harness does not know, events Codex dropped, a missing rollout, or a
 * rollout that lacks a command, file change, message, tool call or turn
 * Codex printed is a harness error. Any model activity they show counts as
 * reaching the model, and the tokens used are kept whether or not the turn
 * ended.
 * @param {{events: string[], rollout: string[], model: string, workspace: string}} given
 * @returns {{lines: string[], problem: string | null}}
 */
export function codexTranscript({events, rollout, model, workspace}) {
  /** @type {object[]} */
  const out = [];
  /** @type {string | null} */
  let problem = null;
  /** @param {string} why */
  const harnessError = why => {
    problem = problem ?? why;
  };
  /**
   * A tool call and its result; returns the result, which a completed item
   * can update.
   * @param {string} id
   * @param {string} name
   * @param {object} input
   * @param {string} [returned]
   * @param {boolean} [isError]
   */
  const call = (id, name, input, returned = '', isError = false) => {
    const result = {
      content: returned,
      is_error: isError,
      tool_use_id: id,
      type: 'tool_result',
    };
    out.push({
      message: {content: [{id, input, name, type: 'tool_use'}]},
      type: 'assistant',
    });
    out.push({message: {content: [result]}, type: 'user'});
    return result;
  };
  /**
   * @param {string} id
   * @param {string} tool
   * @param {string} [why]
   */
  const refuse = (id, tool, why = '') =>
    call(id, 'Refused', why === '' ? {tool} : {tool, why}, '', true);
  const thought = () =>
    out.push({
      message: {content: [{thinking: '', type: 'thinking'}]},
      type: 'assistant',
    });

  /** @type {Map<string, {is_error: boolean, content: string}[]>} commands called, by folder and text, not yet completed */
  const pending = new Map();
  /** @type {Map<string, {is_error: boolean, content: string}>} direct calls, by id */
  const byId = new Map();
  /**
   * @param {string | null} cwd
   * @param {string} command
   */
  const commandKey = (cwd, command) => `${cwd ?? ''}\u0000${command}`;
  /**
   * @param {string} id
   * @param {string} command
   * @param {string | null} cwd
   */
  /** @type {{pattern: RegExp, literal: number, cwd: string | null, input: {command: string, cwd: string | null, guessed?: string}, result: {is_error: boolean, content: string}}[]} commands whose text a cell built at run time, not yet completed */
  const approximated = [];
  /**
   * @param {string} id
   * @param {string} command
   * @param {string | null} cwd
   * @param {boolean} [guessed] the command has UNKNOWN for its parts
   *   built at run time; the command Codex completed replaces it
   */
  const bash = (id, command, cwd, guessed = false) => {
    /** @type {{command: string, cwd: string | null, guessed?: string}} */
    const input = guessed ? {command, cwd, guessed: UNKNOWN} : {command, cwd};
    const result = call(id, 'Bash', input);
    if (guessed) {
      const parts = command
        .split(UNKNOWN)
        .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      approximated.push({
        cwd,
        input,
        literal: command.split(UNKNOWN).join('').length,
        pattern: new RegExp(`^${parts.join('[\\s\\S]*')}$`),
        result,
      });
      return;
    }
    const key = commandKey(cwd, command);
    pending.set(key, [...(pending.get(key) ?? []), result]);
    byId.set(id, result);
  };
  /** @type {Map<string, number>} files a patch wrote, with the text it added */
  const patched = new Map();
  /**
   * @param {string} file
   * @param {string} text
   */
  const changeKey = (file, text) => `${file}\u0000${text.replace(/\n+$/, '')}`;
  /** @param {string} key */
  const patchedOnce = key => patched.set(key, (patched.get(key) ?? 0) + 1);
  /**
   * @param {string} id
   * @param {string} text
   */
  const patch = (id, text) => {
    parsePatch(text).forEach((file, index) => {
      const from = path.resolve(workspace, file.file);
      const to =
        file.moveTo === null ? null : path.resolve(workspace, file.moveTo);
      if (file.op === 'add') {
        patchedOnce(changeKey(from, file.added));
        call(`${id}-${index}`, 'Write', {content: file.added, file_path: from});
      } else if (file.op === 'delete') {
        patchedOnce(changeKey(from, ''));
        call(`${id}-${index}`, 'Edit', {
          file_path: from,
          new_string: '',
          removes: true,
        });
      } else {
        patchedOnce(changeKey(to ?? from, file.added));
        if (to !== null) {
          call(`${id}-${index}-from`, 'Edit', {
            file_path: from,
            new_string: '',
            removes: true,
          });
        }
        call(`${id}-${index}`, 'Edit', {
          file_path: to ?? from,
          new_string: file.added,
        });
      }
    });
  };
  /**
   * A call of one of the shell tools, with its arguments. `unknown` names
   * the keys a cell gave no literal for (`...` for all of them): the call is
   * listed for a person to read, and its literal parts are audited.
   * @param {string} id
   * @param {string} name
   * @param {any} argument
   * @param {string[] | null} [unknown]
   */
  const shell = (id, name, argument, unknown = null) => {
    /** @param {string} key */
    const known = key =>
      unknown === null || !(unknown.includes(key) || unknown.includes('...'));
    if (unknown !== null) {
      call(`${id}-unaudited`, 'Unaudited', {
        tool: name,
        why: 'a tool argument that is not a literal',
      });
    }
    if (name === 'apply_patch') {
      const text =
        typeof argument === 'string'
          ? argument
          : argument && typeof argument.input === 'string'
            ? argument.input
            : null;
      if (text !== null) {
        patch(id, text);
      } else if (unknown === null) {
        refuse(id, name, 'a patch that is not text');
      }
      return;
    }
    if (!argument || typeof argument !== 'object') {
      if (unknown === null) {
        refuse(id, name, 'arguments that are not an object');
      }
      return;
    }
    if (name === 'exec_command') {
      const permissions = argument.sandbox_permissions;
      if (
        known('sandbox_permissions') &&
        permissions !== undefined &&
        permissions !== null &&
        permissions !== 'use_default'
      ) {
        refuse(
          `${id}-sandbox`,
          name,
          `sandbox_permissions ${String(permissions)}`,
        );
      }
      if (argument.additional_permissions !== undefined) {
        refuse(`${id}-permissions`, name, 'additional_permissions');
      }
      if (typeof argument.cmd !== 'string') {
        if (unknown === null) {
          refuse(id, name, 'a command that is not text');
        }
        return;
      }
      const workdir =
        typeof argument.workdir === 'string' ? argument.workdir : '.';
      bash(
        id,
        argument.cmd,
        known('workdir') ? path.resolve(workspace, workdir) : null,
        !known('cmd'),
      );
    } else if (typeof argument.chars === 'string' && argument.chars !== '') {
      // Typed into a running command: it runs wherever that shell is.
      bash(id, argument.chars, null, !known('chars'));
    } else {
      // An empty write is a poll.
      thought();
    }
  };

  // How the session went, and what Codex showed, from the printed events.
  /** @type {string | null} */
  let thread = null;
  let ended = false;
  /** @type {string | null} */
  let failed = null;
  let active = false;
  const usage = {cached: 0, input: 0, output: 0};
  let final = '';
  /** @type {string[]} */
  const printedCommands = [];
  /** @type {string[]} */
  const printedChanges = [];
  /** @type {string[]} */
  const printedMessages = [];
  /** @type {string[]} */
  const printedTools = [];
  let printedTurns = 0;
  /** @type {{id: string, tool: string}[]} */
  const printedRefused = [];
  for (const line of events) {
    const event = parse(line);
    if (event === null) {
      harnessError(
        `Codex printed a line that is not an event: ${line.slice(0, 200)}`,
      );
      continue;
    }
    if (!EVENT_TYPES.has(String(event.type))) {
      harnessError(
        `Codex printed an event of a type the harness does not know: ${String(event.type)}`,
      );
      continue;
    }
    if (event.type === 'thread.started') {
      thread = typeof event.thread_id === 'string' ? event.thread_id : null;
    } else if (event.type === 'turn.completed') {
      // An error before a completed turn was one Codex recovered from.
      ended = true;
      failed = null;
      printedTurns++;
      const used = event.usage ?? {};
      usage.input += count(used.input_tokens);
      usage.cached += count(used.cached_input_tokens);
      usage.output += count(used.output_tokens);
    } else if (event.type === 'turn.failed' || event.type === 'error') {
      ended = true;
      failed =
        String(
          (event.error && event.error.message) ?? event.message ?? 'failed',
        ) || 'failed';
    } else if (event.item) {
      const item = event.item;
      const type = String(item.type);
      if (!ITEM_TYPES.has(type)) {
        harnessError(
          `Codex printed an item of a type the harness does not know: ${type}`,
        );
        continue;
      }
      if (type === 'error') {
        if (LAGGED.test(String(item.message ?? ''))) {
          harnessError(`Codex dropped events: ${String(item.message)}`);
        }
        continue;
      }
      active = true;
      if (event.type !== 'item.completed') {
        continue;
      }
      if (type === 'agent_message') {
        final = String(item.text ?? '');
        printedMessages.push(final);
      } else if (type === 'command_execution') {
        printedCommands.push(String(item.command ?? ''));
      } else if (type === 'tool_call') {
        printedTools.push(String(item.tool ?? ''));
      } else if (type === 'file_change') {
        for (const change of Array.isArray(item.changes) ? item.changes : []) {
          printedChanges.push(String((change && change.path) ?? ''));
        }
      } else if (
        type === 'mcp_tool_call' ||
        type === 'collab_tool_call' ||
        type === 'web_search'
      ) {
        printedRefused.push({id: String(item.id ?? type), tool: type});
      }
    }
  }

  if (thread !== null) {
    out.push({model, session_id: thread, subtype: 'init', type: 'system'});
  }
  if (active) {
    // Codex showed the model doing something: it reached the model.
    thought();
  }
  for (const {id, tool} of printedRefused) {
    refuse(`printed-${id}`, tool);
  }
  if (thread !== null && rollout.length === 0) {
    harnessError(`Codex wrote no rollout for thread ${thread}`);
  }

  // The model's calls, from the rollout.
  /** @type {any} */
  let tokens = null;
  let reply = '';
  /** @type {string[]} */
  const rolloutCommands = [];
  /** @type {string[]} */
  const rolloutChanges = [];
  /** @type {string[]} */
  const rolloutMessages = [];
  /** @type {string[]} */
  const rolloutTools = [];
  let rolloutTurns = 0;
  rollout.forEach((line, index) => {
    const entry = parse(line);
    if (entry === null) {
      harnessError(
        `the Codex rollout has a line that is not JSON: ${line.slice(0, 200)}`,
      );
      return;
    }
    const payload = entry.payload ?? {};
    if (index === 0) {
      if (entry.type !== 'session_meta' || payload.id !== thread) {
        harnessError(`the Codex rollout is not thread ${String(thread)}'s`);
      }
      return;
    }
    if (entry.type === 'event_msg') {
      if (
        payload.type === 'token_count' &&
        payload.info &&
        payload.info.total_token_usage
      ) {
        tokens = payload.info.total_token_usage;
      } else if (payload.type === 'task_complete') {
        rolloutTurns++;
      }
      if (payload.type !== 'item_completed' || !payload.item) {
        return;
      }
      const item = payload.item;
      const id = String(item.id ?? `item-${index}`);
      const type = String(item.type);
      if (NOT_A_TOOL.has(type)) {
        return;
      }
      if (type === 'CommandExecution') {
        const argv = Array.isArray(item.command)
          ? item.command.map(String)
          : [String(item.command ?? '')];
        rolloutCommands.push(JSON.stringify(argv));
        const command = shellScript(argv);
        const cwd = folder(item.cwd);
        const isError =
          item.status !== 'completed' ||
          (item.exit_code !== 0 && item.exit_code !== undefined);
        const returned = String(item.aggregated_output ?? '');
        // The call it came from: the direct call of the same id, or the
        // first call of the same command in the same folder.
        const key = commandKey(cwd, command);
        const queue = pending.get(key) ?? [];
        const result = byId.get(id) ?? queue.shift();
        // Else a command a cell built at run time that this one fits, the
        // one with the most literal text first (a command built whole fits
        // anything): what Codex ran replaces the harness's guess at it.
        let guess = -1;
        if (result === undefined) {
          approximated.forEach((one, at) => {
            if (
              (one.cwd === null || one.cwd === cwd) &&
              one.pattern.test(command) &&
              (guess === -1 || one.literal > approximated[guess].literal)
            ) {
              guess = at;
            }
          });
        }
        if (result !== undefined) {
          result.is_error = isError;
          result.content = returned;
          byId.delete(id);
          const left = queue.indexOf(result);
          if (left !== -1) {
            queue.splice(left, 1);
          }
        } else if (guess !== -1) {
          const [one] = approximated.splice(guess, 1);
          one.input.command = command;
          one.input.cwd = cwd;
          delete one.input.guessed;
          one.result.is_error = isError;
          one.result.content = returned;
        } else {
          call(id, 'Bash', {command, cwd}, returned, isError);
        }
      } else if (type === 'FileChange') {
        const changes =
          item.changes && typeof item.changes === 'object' ? item.changes : {};
        const isError =
          item.status !== undefined && item.status !== 'completed';
        Object.entries(changes).forEach(([file, change], n) => {
          rolloutChanges.push(file);
          const moved =
            change && change.move_path ? String(change.move_path) : null;
          const text =
            change.type === 'add'
              ? String(change.content ?? '')
              : change.type === 'delete'
                ? ''
                : addedLines(String(change.unified_diff ?? ''));
          // A change a patch the model wrote already showed, text and all, is
          // not audited twice; any other is.
          const key = changeKey(moved ?? file, text);
          const seen = patched.get(key) ?? 0;
          if (seen > 0 && !isError) {
            patched.set(key, seen - 1);
            return;
          }
          if (change.type === 'add') {
            call(
              `${id}-${n}`,
              'Write',
              {content: text, file_path: file},
              '',
              isError,
            );
          } else if (change.type === 'delete') {
            call(
              `${id}-${n}`,
              'Edit',
              {file_path: file, new_string: '', removes: true},
              '',
              isError,
            );
          } else {
            if (moved !== null) {
              call(
                `${id}-${n}-from`,
                'Edit',
                {file_path: file, new_string: '', removes: true},
                '',
                isError,
              );
            }
            call(
              `${id}-${n}`,
              'Edit',
              {file_path: moved ?? file, new_string: text},
              '',
              isError,
            );
          }
        });
      } else if (REFUSED_ITEMS.has(type)) {
        refuse(id, type);
      } else {
        harnessError(
          `the Codex rollout has an item of a type the harness does not know: ${type}`,
        );
      }
      return;
    }
    if (entry.type !== 'response_item') {
      return;
    }
    const type = String(payload.type);
    const id = String(payload.call_id ?? payload.id ?? `call-${index}`);
    if (type === 'message') {
      if (payload.role === 'assistant') {
        const text = (Array.isArray(payload.content) ? payload.content : [])
          .map((/** @type {any} */ part) =>
            part && typeof part.text === 'string' ? part.text : '',
          )
          .join('');
        out.push({
          message: {content: [{text, type: 'text'}]},
          type: 'assistant',
        });
        rolloutMessages.push(text);
        reply = text;
      }
    } else if (type === 'reasoning') {
      thought();
    } else if (type === 'function_call' || type === 'custom_tool_call') {
      const name = String(payload.name ?? '');
      rolloutTools.push(name);
      const qualified = payload.namespace
        ? `${String(payload.namespace)}.${name}`
        : name;
      if (type === 'custom_tool_call' && name === 'exec') {
        const {calls, refused, unaudited} = cellCalls(
          String(payload.input ?? ''),
        );
        refused.forEach(({tool, why}, n) =>
          refuse(`${id}-refused${n}`, tool, why),
        );
        unaudited.forEach((why, n) =>
          call(`${id}-unaudited${n}`, 'Unaudited', {tool: 'exec', why}),
        );
        calls.forEach(({name: tool, argument, unknown}, n) =>
          shell(`${id}-${n}`, tool, argument, unknown),
        );
        if (
          calls.length === 0 &&
          refused.length === 0 &&
          unaudited.length === 0
        ) {
          thought();
        }
        return;
      }
      /** @type {any} */
      let args = {};
      if (type === 'function_call') {
        try {
          args = JSON.parse(String(payload.arguments ?? '{}')) ?? {};
        } catch {
          refuse(id, qualified, 'arguments that are not JSON');
          return;
        }
      } else {
        args = String(payload.input ?? '');
      }
      if (payload.namespace) {
        refuse(id, qualified);
      } else if (SHELL_TOOLS.has(name)) {
        shell(id, name, args);
      } else if (QUIET_CALLS.has(name)) {
        thought();
      } else {
        refuse(id, qualified);
      }
    } else if (REFUSED_RESPONSES.has(type)) {
      refuse(id, type);
    } else if (!QUIET_RESPONSES.has(type)) {
      harnessError(
        `the Codex rollout has a response item of a type the harness does not know: ${type}`,
      );
    }
  });

  // What Codex printed must all be in the rollout: a session can edit its
  // own CODEX_HOME, but not what Codex printed to the harness.
  if (rollout.length > 0) {
    /**
     * @param {string} what
     * @param {string[]} printedList
     * @param {string[]} kept
     */
    const missing = (what, printedList, kept) => {
      const left = [...kept];
      for (const one of printedList) {
        const at = left.indexOf(one);
        if (at === -1) {
          harnessError(
            `the Codex rollout lacks a ${what} Codex printed: ${one.slice(0, 200)}`,
          );
          return;
        }
        left.splice(at, 1);
      }
    };
    missing(
      'command',
      printedCommands.map(command => {
        const words = shellSplit(command);
        return words === null ? command : JSON.stringify(words);
      }),
      rolloutCommands,
    );
    missing('file change', printedChanges, rolloutChanges);
    missing('message', printedMessages, rolloutMessages);
    missing('tool call', printedTools, rolloutTools);
    if (printedTurns > rolloutTurns) {
      harnessError(
        `the Codex rollout has ${rolloutTurns} completed turns, and Codex printed ${printedTurns}`,
      );
    }
  }

  if (thread !== null) {
    const input = tokens ? count(tokens.input_tokens) : usage.input;
    const cached = tokens ? count(tokens.cached_input_tokens) : usage.cached;
    const output = tokens ? count(tokens.output_tokens) : usage.output;
    // A thread that never ended (stopped for time, or killed) still used
    // its tokens.
    const error = ended ? failed : 'Codex printed no end of its turn';
    out.push({
      is_error: error !== null,
      modelUsage: {[model]: {}},
      num_turns: null,
      result: error === null ? (final || reply).trim() : error,
      subtype: error === null ? 'success' : 'error',
      total_cost_usd: null,
      type: 'result',
      usage: {
        cache_read_input_tokens: cached,
        input_tokens: Math.max(0, input - cached),
        output_tokens: output,
      },
    });
  }
  return {lines: out.map(event => JSON.stringify(event)), problem};
}
