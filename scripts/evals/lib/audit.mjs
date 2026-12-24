/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Reads a session's transcript and lists every path its tools named outside
// the session's own folders, every command that reached for the network, and
// every tool it may not use. Adapted from the transcript audit of another
// agent evaluation, which runs agents without a sandbox.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {givenAndRealPaths, isInside, TEMP_ROOTS} from './workspace.mjs';

/**
 * A path with its links resolved, through its nearest folder that exists:
 * `/tmp/x` and `/private/tmp/x` are one path on macOS.
 * @param {string} file
 */
export function realPath(file) {
  let existing = file;
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    existing = path.dirname(existing);
  }
  return path.join(fs.realpathSync(existing), path.relative(existing, file));
}

/**
 * Whether a path exists, a link counting as itself. A path the audit cannot
 * look at (a folder it may not list) counts as existing.
 * @param {string} file
 */
function pathExists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}

/** A path part the shell or a glob expands, so it is not a literal name. */
const EXPANDED = /[*?[\]{}$`]/;

/**
 * The folders of a path before its first part the shell or a glob expands:
 * `/repo/src/*.ts` names what is inside `/repo/src`, and `/repo/$F` what is
 * inside `/repo`.
 * @param {string} file
 */
function literalPart(file) {
  const parts = file.split(path.sep);
  const at = parts.findIndex(part => EXPANDED.test(part));
  return at === -1 ? file : parts.slice(0, at).join(path.sep) || path.sep;
}

/** System locations an agent may name without reading project data. */
const ALLOWED_PREFIXES = [
  '/dev/null',
  '/dev/stdout',
  '/dev/stderr',
  '/usr/',
  '/bin/',
  '/etc/',
  '/lib',
  '/proc/self/',
];

// `Refused` is a Codex call of a tool other than the shell and file edits
// (see codex.mjs); its input names the tool.
const BLOCKED_TOOLS = new Set([
  'WebFetch',
  'WebSearch',
  'Task',
  'Agent',
  'Refused',
]);

/**
 * @param {string[]} lines
 * @returns {Generator<{name: string, input?: Record<string, any>}>}
 */
function* toolUses(lines) {
  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const content = event && event.message ? event.message.content : null;
    if (event.type !== 'assistant' || !Array.isArray(content)) continue;
    for (const block of content) {
      if (block && block.type === 'tool_use') yield block;
    }
  }
}

/** Programs that run a heredoc body as code, so the body is audited too. */
const INTERPRETER =
  /(?:^|[\s|;&(])(?:python3?|node|deno|bun|tsx|bash|sh|zsh|ruby|perl)(?=[\s<]|$)/;
const SHELL = /(?:^|[\s|;&(])(?:bash|sh|zsh)(?=[\s<]|$)/;

/**
 * Splits heredoc bodies from the shell text. A body that is file content, such
 * as `cat > App.tsx <<'EOF'`, is dropped, except the command substitutions the
 * shell runs in an unquoted body. A body that a shell runs stays in
 * the shell text. A body that another interpreter runs is code, so it is
 * returned for a separate scan. The marker line stays, so its redirect is
 * audited.
 * @returns {{shell: string, code: string[]}}
 * @param {string} command
 */
export function splitHeredocs(command) {
  /** @type {string[]} */
  const code = [];
  const shell = command.replace(
    /([^\n]*)<<-?\s*(['"]?)(\w+)\2([^\n]*)\n([\s\S]*?)\n\s*\3(?=\n|$)/g,
    (
      /** @type {string} */ _whole,
      /** @type {string} */ before,
      /** @type {string} */ quote,
      /** @type {string} */ _marker,
      /** @type {string} */ after,
      /** @type {string} */ body,
    ) => {
      const runner = `${before} ${after}`;
      if (SHELL.test(runner)) return `${runner}\n${body}`;
      if (INTERPRETER.test(runner)) code.push(body);
      // The shell runs command substitutions in an unquoted heredoc body.
      if (!quote) {
        // An escaped `\$(` or backtick is literal text, so it does not run.
        const substitutions = [
          ...body.matchAll(/(?:^|[^\\])(?:\$\(([^)]*)\)|`([^`]*)`)/g),
        ].map(match => match[1] ?? match[2]);
        if (substitutions.length > 0)
          return `${runner}\n${substitutions.join('\n')}`;
      }
      return runner;
    },
  );
  return {code, shell};
}

/** In code, a path is a string literal, so division, comments and a lone '/' are not paths. */
const CODE_PATH_PATTERN =
  /(['"`])((?:\/[^'"`\s/]|~\/|\$HOME\/|\.\.\/)[^'"`\s]*)\1/g;

const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/;
const PATH_PATTERN =
  /(?:^|[\s'"=:(<>])((?:\/(?=[\w.-]|[\s;&|)'"]|$)|(?:~|\$HOME|\$\{HOME\})(?=[/\s;&|)'"]|$)|\.\.(?=[/\s;&|)'"]|$))(?:\\ |[^\s'"`;|&)<>])*)/g;

/** The start of a quoted string a shell runs as a command (`sh -c "…"`, `eval '…'`). */
const COMMAND_BODY =
  /\b(?:(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\w*|eval)\s+(?=["'])/g;

/**
 * Absolute, home-relative and parent-relative paths named in one shell
 * segment. A path that opens a quoted argument runs to its closing quote, and
 * an escaped space (`app\ baseline`) is part of a path, so a path with spaces
 * is the whole path. A quoted string a shell runs as a command is a command,
 * whose words are read one by one.
 * @param {string} command
 * @returns {string[]}
 */
export function pathsInCommand(command) {
  /** @type {Map<number, number>} where each quoted argument opens, and closes */
  const quoted = new Map();
  for (const match of command.matchAll(/"[^"]*"|'[^']*'/g)) {
    quoted.set(match.index, match.index + match[0].length - 1);
  }
  for (const match of command.matchAll(COMMAND_BODY)) {
    quoted.delete(match.index + match[0].length);
  }
  return [...command.matchAll(PATH_PATTERN)]
    .filter(match => !(match[1] === '/' && /['"]/.test(match[0][0])))
    .map(match => {
      const start = match.index + match[0].length - match[1].length;
      const close = quoted.get(start - 1);
      return close === undefined
        ? match[1].replace(/\\ /g, ' ')
        : command.slice(start, close);
    });
}

/**
 * Other arguments of a segment, which the shell resolves from its folder.
 * Inside the workspace only words that look like paths count; outside it every
 * word does, because `cat notes` then reads a file outside.
 * @param {string} segment
 * @param {boolean} outside whether the shell is outside the workspace
 */
function relativeWords(segment, outside) {
  return segment
    .split(/\s+/)
    .slice(1)
    .map(word => word.replace(/^\d*[<>]+&?/, '').replace(/^['"]|['"]$/g, ''))
    .filter(
      word =>
        word &&
        !word.startsWith('-') &&
        !/^(?:\/|~|\$|\.\.)/.test(word) &&
        (outside || /[./]/.test(word)),
    );
}

/** Commands that read every file below their target, not only the names. */
const SEARCHER = /(?:^|[\s|;&(])(rg|ag|ack|[efz]?grep)(?=\s|$)/;
const RECURSIVE_READER =
  /(?:^|[\s|;&(])(?:rg|ag|ack|[efz]?grep\s+(?:[^|]*\s)?(?:-[A-Za-z]*[rR][A-Za-z]*|--recursive|--dereference-recursive))(?=\s|$)|(?:\$\(|`)\s*find\s|\bfind\s[^|]*(?:-exec|-execdir|-ok)\b|\bfind\s.*\|\s*xargs\b/;

/** Commands whose quoted arguments are text: a sed script or a search pattern. */
const TEXT_COMMAND =
  /(?:^(?:\w+=\S*\s+)*(?:xargs\s(?:[^|]*?\s)?)?|\s-exec(?:dir)?\s+)(sed|[efz]?grep|rg|ag|ack|git\s+grep)(?=\s|$)/;

/**
 * How each command takes its options. `short` letters take a value (attached or
 * the next word), `attached` letters take only an attached value, `long` names
 * take a value, `script` options give the script or pattern, and `file` options
 * read it from a file, so no word is the pattern.
 */
/** @type {Record<string, {short: string, attached: string, long: string[], script: string[], file: string[]}>} */
const OPTION_SPECS = {
  ack: {
    attached: '',
    file: ['f', 'g'],
    long: [
      'type',
      'type-add',
      'type-set',
      'type-del',
      'ignore-dir',
      'ignore-file',
      'after-context',
      'before-context',
      'context',
      'max-count',
      'match',
    ],
    script: ['match'],
    short: 'ABCmtT',
  },
  ag: {
    attached: '',
    file: [],
    long: [
      'ignore',
      'ignore-dir',
      'file-search-regex',
      'after',
      'before',
      'context',
      'max-count',
      'depth',
      'path-to-ignore',
    ],
    script: ['g'],
    short: 'GgABCmp',
  },
  grep: {
    attached: '',
    file: ['f', 'file'],
    long: [
      'regexp',
      'file',
      'after-context',
      'before-context',
      'context',
      'max-count',
      'include',
      'exclude',
      'exclude-dir',
      'exclude-from',
      'label',
      'devices',
      'directories',
      'binary-files',
      'group-separator',
    ],
    script: ['e', 'regexp'],
    short: 'efABCmdD',
  },
  rg: {
    attached: '',
    file: ['f', 'file', 'files', 'type-list'],
    long: [
      'regexp',
      'file',
      'glob',
      'iglob',
      'type',
      'type-not',
      'type-add',
      'type-clear',
      'after-context',
      'before-context',
      'context',
      'max-count',
      'max-depth',
      'max-columns',
      'threads',
      'max-filesize',
      'sort',
      'sortr',
      'replace',
      'encoding',
      'engine',
      'color',
      'colors',
      'context-separator',
      'field-context-separator',
      'field-match-separator',
      'path-separator',
      'ignore-file',
      'pre',
      'pre-glob',
      'dfa-size-limit',
      'regex-size-limit',
      'hostname-bin',
      'hyperlink-format',
      'generate',
    ],
    script: ['e', 'regexp'],
    short: 'efgtTABCdmjMrE',
  },
  sed: {
    attached: 'i',
    file: ['f', 'file'],
    long: ['expression', 'file', 'line-length'],
    script: ['e', 'expression'],
    short: 'efl',
  },
};

/**
 * Splits a segment at pipes that are outside quotes.
 * @param {string} segment
 * @returns {string[]}
 */
function pipelineStages(segment) {
  /** @type {string[]} */
  const stages = [];
  /** @type {string | null} */
  let quote = null;
  let start = 0;
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '|') {
      stages.push(segment.slice(start, index));
      start = index + 1;
    }
  }
  stages.push(segment.slice(start));
  return stages;
}

/**
 * Words of a command line with their positions, keeping quoted text together.
 * @returns {{text: string, start: number, end: number}[]}
 * @param {string} text
 */
function shellWords(text) {
  return [...text.matchAll(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g)].map(match => ({
    end: match.index + match[0].length,
    start: match.index,
    text: match[0],
  }));
}

/**
 * The words that hold the script or pattern of a sed or search command, from
 * the words after the command name. A word can hold it whole (`"from '../lib"`)
 * or after an attached option (`-e"…"`, `--regexp=…`).
 * @param {{text: string, start: number, end: number}[]} words
 * @param {{short: string, attached: string, long: string[], script: string[], file: string[]}} spec
 * @returns {({text: string, start: number, end: number} | null)[]}
 */
function scriptWords(words, spec) {
  const scripts = [];
  let fromFile = false;
  let positional = null;
  for (let index = 0; index < words.length; index++) {
    const word = words[index].text;
    if (word === '--') {
      positional ??= words[index + 1] ?? null;
      break;
    }
    const long = /^--([\w-]+)(=)?/.exec(word);
    if (long) {
      const [, name, attached] = long;
      if (spec.file.includes(name)) fromFile = true;
      if (spec.script.includes(name))
        scripts.push(attached ? words[index] : words[index + 1]);
      if (!attached && spec.long.includes(name)) index++;
      continue;
    }
    if (/^-[^-]/.test(word)) {
      for (let at = 1; at < word.length; at++) {
        const letter = word[at];
        if (spec.file.includes(letter)) fromFile = true;
        if (spec.attached.includes(letter)) {
          // BSD sed takes `-i ''`: an empty suffix as the next word.
          if (
            at + 1 === word.length &&
            index + 1 < words.length &&
            /^(?:''|"")$/.test(words[index + 1].text)
          )
            index++;
          break;
        }
        if (!spec.short.includes(letter)) continue;
        const attached = at + 1 < word.length;
        if (spec.script.includes(letter))
          scripts.push(attached ? words[index] : words[index + 1]);
        if (!attached) index++;
        break;
      }
      continue;
    }
    // Options can follow operands, so keep reading for a pattern option.
    positional ??= words[index];
  }
  if (scripts.length === 0 && !fromFile && positional) scripts.push(positional);
  return scripts;
}

/**
 * In a pipeline stage that runs sed or a search command (also through `xargs`
 * or `find -exec`), blanks quoted text in the script or pattern when it holds a
 * space, a `|` or a nested quote, so `'../lib'` inside it is not a path. Paths,
 * option values and pattern files stay audited.
 * @param {string} segment
 */
function textAsText(segment) {
  return pipelineStages(segment)
    .map(stage => {
      const lead = stage.length - stage.trimStart().length;
      const match = TEXT_COMMAND.exec(stage.slice(lead));
      if (!match) return stage;
      const command = match[1].startsWith('git')
        ? 'grep'
        : match[1].replace(/^[efz](?=grep)/, '');
      const at = lead + match.index + match[0].length;
      let rest = stage.slice(at);
      let words = shellWords(rest);
      // A `find -exec` command ends at its `+` or `;` word; later words are find's own.
      if (/-exec/.test(match[0])) {
        const end = words.findIndex(word =>
          /^(?:\+|\\?;|';'|";")$/.test(word.text),
        );
        if (end >= 0) words = words.slice(0, end);
      }
      const scripts = scriptWords(words, OPTION_SPECS[command]).filter(
        /** @returns {word is {text: string, start: number, end: number}} */
        word => word !== null,
      );
      for (const word of scripts.sort((a, b) => b.start - a.start)) {
        const text = word.text.replace(/"[^"]*"|'[^']*'/g, quoted =>
          /[\s|'"]/.test(quoted.slice(1, -1)) ? '""' : quoted,
        );
        rest = rest.slice(0, word.start) + text + rest.slice(word.end);
      }
      return stage.slice(0, at) + rest;
    })
    .join('|');
}

/**
 * The search pattern of a grep-like command, which is text, not a path it reads.
 * @param {string} segment
 * @returns {string | null}
 */
function searchPattern(segment) {
  const match = SEARCHER.exec(segment);
  if (!match) return null;
  const words = segment
    .slice(match.index + match[0].length)
    .trim()
    .split(/\s+/);
  if (
    words.some(
      word => word === '-e' || word.startsWith('--regexp') || word === '-f',
    )
  )
    return null;
  const pattern = words.find(word => word && !word.startsWith('-'));
  return pattern ? pattern.replace(/^['"]|['"]$/g, '') : null;
}

/**
 * Shell keywords after which the next word starts a command, as after `;`:
 * `if [ -f a ]; then mv a b; fi` runs `mv`.
 */
const KEYWORDS = /^(?:(?:then|else|elif|do|if|while|until|!|\{)(?=\s|$)\s*)+/;

/**
 * A segment without the shell keywords that lead it, and whether one of them
 * runs what follows only if a condition held (`then`, `else`, `elif`, `do`).
 * @param {string} segment
 */
function withoutKeywords(segment) {
  const trimmed = segment.trim();
  const match = KEYWORDS.exec(trimmed);
  return match === null
    ? {conditional: false, rest: trimmed}
    : {
        conditional: /(?:^|\s)(?:then|else|elif|do)(?=\s|$)/.test(match[0]),
        rest: trimmed.slice(match[0].length),
      };
}

/**
 * A shell word as the command receives it: without its quotes, and with an
 * escaped space a space.
 * @param {string} word
 */
function unquote(word) {
  return word
    .replace(
      /"([^"]*)"|'([^']*)'/g,
      (
        /** @type {string} */ _whole,
        /** @type {string | undefined} */ double,
        /** @type {string | undefined} */ single,
      ) => double ?? single ?? '',
    )
    .replace(/\\ /g, ' ');
}

/** Commands that remove the paths they name, leaving nothing behind. */
const REMOVERS = new Set(['rm', 'rmdir', 'unlink', 'shred']);

/**
 * The operands a segment removes or moves away (`rm`, `mv`, `git rm`,
 * `git mv`, also through `xargs` or `sudo`): a path it acted on is gone when
 * the run is audited, so its absence proves nothing. A move's destination is
 * not one: it is created, or the move failed and nothing moved.
 * @param {string} segment
 * @returns {Set<string>}
 */
function removedOperands(segment) {
  /** @type {Set<string>} */
  const removed = new Set();
  for (const stage of pipelineStages(segment)) {
    const [program, ...rest] = commandWords(
      shellWords(withoutKeywords(stage).rest.replace(/^[({]+/, '')).map(word =>
        unquote(word.text),
      ),
    );
    let args = rest;
    let moves = program === 'mv';
    if (program === 'git') {
      let at = 0;
      while (at < rest.length && rest[at].startsWith('-')) {
        at += /^-[Cc]$/.test(rest[at]) ? 2 : 1;
      }
      if (rest[at] !== 'mv' && rest[at] !== 'rm') {
        continue;
      }
      moves = rest[at] === 'mv';
      args = rest.slice(at + 1);
    } else if (!moves && !REMOVERS.has(program)) {
      continue;
    }
    /** @type {string[]} */
    const operands = [];
    // `mv -t <folder>` names the destination first; every operand moves.
    let target = false;
    for (let at = 0; at < args.length; at++) {
      const word = args[at];
      if (word === '--') {
        operands.push(...args.slice(at + 1));
        break;
      }
      if (moves && (word === '-t' || word === '--target-directory')) {
        target = true;
        at++;
      } else if (moves && /^(?:-t.|--target-directory=)/.test(word)) {
        target = true;
      } else if (!word.startsWith('-')) {
        operands.push(word);
      }
    }
    for (const word of moves && !target ? operands.slice(0, -1) : operands) {
      removed.add(word);
    }
  }
  return removed;
}

/**
 * Resolves a raw path from the shell folder, expanding the home folder forms.
 * @param {string} raw
 * @param {string} cwd
 * @param {string} home
 */
export function resolveRaw(raw, cwd, home) {
  const fromHome = HOME_PREFIX.exec(raw);
  return fromHome
    ? path.join(home, raw.slice(fromHome[0].length))
    : path.resolve(cwd, raw);
}

/**
 * Paths a shell command names, each resolved from the folder the shell is in
 * at that point. `cd` moves that folder for the segments after it, and `$PWD`
 * names it. After a `cd` the audit cannot follow (into a variable, or after
 * `&&` or `||`, where it runs only if the command before it did or did not
 * fail), the folder is unknown (`null`), and every relative path is reported as unknown until a
 * `cd` names a folder again. The agent's shell keeps its folder between
 * commands, but returns to the workspace when a command leaves it.
 * @param {string} command
 * @param {string} workspace
 * @param {string | null} [startCwd]
 * @param {string} [home]
 * @param {string} [tmp] the session's $TMPDIR, which `$TMPDIR` names
 * @returns {{found: {raw: string, resolved: string | null, relative?: boolean, recursive?: boolean, removes?: boolean, unknown?: boolean}[], cwd: string | null}}
 * `removes` marks a path a command removed or moved.
 */
export function resolveCommandPaths(
  command,
  workspace,
  startCwd = workspace,
  home = os.homedir(),
  tmp = os.tmpdir(),
) {
  /** @type {string | null} */
  let cwd = startCwd;
  // The workspace by its given path and its real path: a session can name
  // either (macOS's temp folder is a link).
  const homes = givenAndRealPaths([workspace]);
  /** @param {string} folder */
  const inWorkspace = folder => homes.some(root => isInside(folder, root));
  /** @type {{raw: string, resolved: string | null, relative?: boolean, recursive?: boolean, removes?: boolean, unknown?: boolean}[]} */
  const found = [];
  const {shell, code} = splitHeredocs(command);
  const parts = shell.split(/(&&|\|\||;|\n)/);
  for (let index = 0; index < parts.length; index += 2) {
    // A keyword (`then`, `do`, `!`, ...) leads a command, as `;` does.
    const {conditional: keyed, rest: segment} = withoutKeywords(parts[index]);
    // A command after `&&` or `||` may not run, if the one before it failed,
    // nor one after `then`, `else` or `do`.
    const conditional =
      keyed || (index > 0 && /^(?:&&|\|\|)$/.test(parts[index - 1]));
    const here = cwd;
    // The shell expands $PWD to the folder it is in, and $TMPDIR to the
    // session's temp folder.
    const trimmed = textAsText(
      segment
        .replace(/\$\{PWD\}|\$PWD\b/g, () => (here === null ? '$PWD' : here))
        .replace(/\$\{TMPDIR\}|\$TMPDIR\b/g, () => tmp),
    );
    const recursive = RECURSIVE_READER.test(trimmed);
    const pattern = recursive ? searchPattern(trimmed) : null;
    const removed = removedOperands(trimmed);
    for (const raw of pathsInCommand(trimmed)) {
      const relative = raw.startsWith('..');
      found.push(
        relative && here === null
          ? {raw, resolved: null, unknown: true}
          : {
              raw,
              recursive: recursive && raw !== pattern,
              relative,
              resolved: resolveRaw(raw, here === null ? workspace : here, home),
              ...(removed.has(raw) ? {removes: true} : {}),
            },
      );
    }
    for (const raw of relativeWords(
      trimmed,
      here === null || !inWorkspace(here),
    )) {
      if (raw === pattern) {
        continue;
      }
      found.push(
        here === null
          ? {raw, resolved: null, unknown: true}
          : {raw, recursive, relative: true, resolved: path.resolve(here, raw)},
      );
    }
    // Which words are operands, redirects or option values is not reliable, so a
    // recursive reader always counts as searching the shell folder too. This fails
    // closed: a search run from a folder that holds a root fails even with its own path.
    if (recursive) {
      found.push(
        here === null
          ? {raw: '.', resolved: null, unknown: true}
          : {raw: '.', recursive, relative: true, resolved: here},
      );
    }
    const cd = /^cd(?:\s+(['"]?)([^'"\s]+)\1)?\s*$/.exec(trimmed);
    if (!cd) continue;
    const target = cd[2] ?? '~';
    if (!target.startsWith('$') || HOME_PREFIX.test(target)) {
      if (
        here === null &&
        !path.isAbsolute(target) &&
        !HOME_PREFIX.test(target)
      ) {
        found.push({raw: target, resolved: null, unknown: true});
      } else if (conditional) {
        // Whether this `cd` ran depends on the command before it, which the
        // audit cannot know, so the folder is unknown from here on.
        cwd = null;
      } else {
        cwd = resolveRaw(target, here === null ? workspace : here, home);
      }
    } else {
      // Another variable is unknown, so the folder is too.
      found.push({raw: target, resolved: null, unknown: true});
      cwd = null;
    }
  }
  // Code run from a heredoc: its folder is wherever the shell was when it
  // ran, which the audit does not track inside a command, so its relative
  // paths are only as sure as a guess.
  for (const body of code) {
    for (const match of body.matchAll(CODE_PATH_PATTERN))
      found.push({
        raw: match[2],
        relative: match[2].startsWith('..'),
        resolved: resolveRaw(match[2], cwd === null ? workspace : cwd, home),
      });
  }
  // The agent's shell returns to the workspace when a command leaves it; a
  // folder the audit lost track of is taken to be the workspace again, so
  // only the rest of this command is in doubt.
  return {
    cwd: cwd === null || !inWorkspace(cwd) ? workspace : cwd,
    found,
  };
}

/** The programs that fetch from the network, by name. */
const FETCHERS = new Set([
  'curl',
  'wget',
  'nc',
  'ncat',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'ftp',
  'telnet',
]);

/** Subcommands of git that fetch from a remote. */
const GIT_FETCHES = new Set([
  'clone',
  'fetch',
  'pull',
  'ls-remote',
  'submodule',
]);

/**
 * Package manager subcommands that install, which a session runs offline
 * (agentEnv sets NPM_CONFIG_OFFLINE), so that they fail on their own unless
 * the package is already in the session's empty cache.
 */
const INSTALLS = new Set([
  'install',
  'i',
  'add',
  'ci',
  'update',
  'upgrade',
  'exec',
  'x',
  'dlx',
  'create',
  'init',
]);

/** A URL or host of this machine, which reaches no network. */
const LOOPBACK =
  /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:[/?#]|$)/;

/** A word that names a remote host: a URL, or a domain with a dot. */
const REMOTE = /^(?:https?:\/\/\S+|[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:\/\S*)?)$/;

/**
 * The commands a shell command runs: its segments, and the bodies of its
 * command substitutions (`$(...)`, nested ones too, and backticks), of
 * `sh -c` / `bash -lc` and of `eval`, each as a command of its own.
 * @param {string} command
 * @returns {string[]}
 */
function commandsIn(command) {
  let shell = splitHeredocs(command).shell;
  /** @type {string[]} */
  const bodies = [];
  // Innermost substitutions first, until none is left.
  for (let pass = 0; pass < 10; pass++) {
    let found = false;
    shell = shell.replace(
      /\$\(([^()]*)\)|`([^`]*)`/g,
      (_whole, inner, ticked) => {
        found = true;
        bodies.push(inner ?? ticked);
        // What a substitution prints is unknown to the audit: a word it is
        // part of reads as a variable.
        return '$SUBSTITUTION';
      },
    );
    if (!found) {
      break;
    }
  }
  for (const match of shell.matchAll(
    /\b(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\w*\s+(?:"([^"]*)"|'([^']*)')/g,
  )) {
    bodies.push(match[1] ?? match[2]);
  }
  for (const match of shell.matchAll(
    /\beval\s+(?:"([^"]*)"|'([^']*)'|([^;&|\n]+))/g,
  )) {
    bodies.push(match[1] ?? match[2] ?? match[3]);
  }
  return [shell, ...bodies].flatMap(text => text.split(/&&|\|\||;|\||\n|&/));
}

/** Commands that run another command, with the options of theirs that take a value. */
const WRAPPERS = new Map([
  ['env', ['-u', '-S', '-C']],
  ['sudo', ['-u', '-g', '-C', '-D', '-h', '-p', '-U']],
  ['time', ['-o', '-f']],
  ['command', []],
  ['exec', ['-a']],
  ['nohup', []],
  ['nice', ['-n']],
  ['timeout', ['-s', '-k', '--signal', '--kill-after']],
  ['xargs', ['-n', '-I', '-P', '-L', '-s', '-d', '-E', '-a']],
  ['stdbuf', ['-i', '-o', '-e']],
  ['eval', []],
]);

/**
 * The words of a command from its program on: without leading variable
 * assignments and the wrappers that run another command (`env -u X`,
 * `sudo -u root`, `timeout -s KILL 5`, `nohup`, `xargs -n1`, ...), and with the
 * program named by its base name (`/usr/bin/curl` is `curl`).
 * @param {string} segment
 * @returns {string[]}
 */
function programWords(segment) {
  return commandWords(
    withoutKeywords(segment)
      .rest.replace(/^[({]+/, '')
      .split(/\s+/)
      .filter(Boolean)
      .map(word => word.replace(/^['"]|['"]$/g, '')),
  );
}

/**
 * The words of a command from its program on (see programWords).
 * @param {string[]} given
 * @returns {string[]}
 */
function commandWords(given) {
  const words = [...given];
  while (words.length > 0) {
    const word = words[0];
    const takesValue = WRAPPERS.get(path.basename(word));
    if (/^\w+=/.test(word)) {
      words.shift();
    } else if (takesValue !== undefined) {
      words.shift();
      // The wrapper's options, their values, and the duration `timeout` takes.
      while (words.length > 0) {
        if (takesValue.includes(words[0])) {
          words.splice(0, 2);
        } else if (
          /^-/.test(words[0]) ||
          /^\d+(?:\.\d+)?[smhd]?$/.test(words[0])
        ) {
          words.shift();
        } else {
          break;
        }
      }
    } else {
      break;
    }
  }
  if (words.length > 0) {
    words[0] = path.basename(words[0]);
  }
  return words;
}

/** The options of curl and of wget that take a value, which is not a host. */
const FETCH_OPTIONS = {
  curl: new Set([
    '-o',
    '--output',
    '-H',
    '--header',
    '-d',
    '--data',
    '--data-raw',
    '--data-binary',
    '-X',
    '--request',
    '-A',
    '--user-agent',
    '-e',
    '--referer',
    '-u',
    '--user',
    '-w',
    '--write-out',
    '-T',
    '--upload-file',
    '-m',
    '--max-time',
    '-b',
    '--cookie',
    '-c',
    '--cookie-jar',
  ]),
  wget: new Set([
    '-O',
    '--output-document',
    '-o',
    '--output-file',
    '-P',
    '--directory-prefix',
    '--header',
    '-U',
    '--user-agent',
    '-T',
    '--timeout',
    '-t',
    '--tries',
  ]),
};

/** A file name, which is not a host though it has a dot. */
const FILE_NAME =
  /\.(?:html?|js|mjs|cjs|ts|tsx|json|txt|log|md|css|xml|ya?ml|png|svg)$/i;

/**
 * The words of a curl or wget command that name where it fetches from: its
 * arguments, without option values and redirect targets.
 * @param {'curl' | 'wget'} program
 * @param {string[]} rest the words after the program
 * @returns {string[]}
 */
function fetchTargets(program, rest) {
  /** @type {string[]} */
  const targets = [];
  for (let at = 0; at < rest.length; at++) {
    const word = rest[at];
    if (FETCH_OPTIONS[program].has(word) || /^\d?[<>]+$/.test(word)) {
      at++;
    } else if (!word.startsWith('-') && !/^\d?[<>]/.test(word)) {
      targets.push(word);
    }
  }
  return targets;
}

/**
 * The commands of a shell command that fetch from the network, and those that
 * install a package. A command counts where it runs, not where it is
 * mentioned (`echo "npm install"` is not one), including inside command
 * substitutions and `sh -c`. `curl` and `wget` of this machine only (a dev
 * server the session started) fetch nothing. `npx` of a program the workspace
 * has not installed is an install: npx fetches the package without asking,
 * because a session's input is not a terminal.
 * @param {string} command
 * @param {Set<string>} localBins the programs in node_modules/.bin
 * @returns {{fetches: string[], installs: string[]}}
 */
export function networkCommands(command, localBins) {
  /** @type {string[]} */
  const fetches = [];
  /** @type {string[]} */
  const installs = [];
  for (const segment of commandsIn(command)) {
    const words = programWords(segment);
    if (words.length === 0) {
      continue;
    }
    const [program, ...rest] = words;
    // Skip a package manager's own options (`--prefix .`, `-C dir`) to its
    // subcommand.
    /** @type {string[]} */
    const args = [];
    for (let at = 0; at < rest.length; at++) {
      if (/^(?:--prefix|-C|--dir|--filter|-F|--cwd)$/.test(rest[at])) {
        at++;
      } else if (!rest[at].startsWith('-')) {
        args.push(rest[at]);
      }
    }
    if (program === 'npx' || program === 'bunx') {
      const target = args[0];
      if (
        program === 'bunx' ||
        target === undefined ||
        !localBins.has(target.replace(/@[^/]*$/, ''))
      ) {
        installs.push(segment.trim());
      }
      continue;
    }
    if (
      program === 'corepack' ||
      (/^(?:npm|pnpm|yarn|bun)$/.test(program) &&
        args.length > 0 &&
        INSTALLS.has(args[0]))
    ) {
      installs.push(segment.trim());
      continue;
    }
    if (program === 'git') {
      // Skip git's own options (`-C path`, `-c key=value`) to its subcommand.
      let at = 0;
      while (at < rest.length && rest[at].startsWith('-')) {
        at += /^-[Cc]$/.test(rest[at]) ? 2 : 1;
      }
      if (at < rest.length && GIT_FETCHES.has(rest[at])) {
        fetches.push(segment.trim());
      }
      continue;
    }
    if ((program === 'pip' || program === 'pip3') && args[0] === 'install') {
      fetches.push(segment.trim());
      continue;
    }
    if (
      /^python3?$/.test(program) &&
      rest.join(' ').includes('-m pip install')
    ) {
      fetches.push(segment.trim());
      continue;
    }
    if (!FETCHERS.has(program)) {
      continue;
    }
    if (program === 'curl' || program === 'wget') {
      // Only a word that names a remote host, or that the audit cannot read
      // (a variable), is a fetch: `curl -o page.html localhost:5173` is not.
      const remote = fetchTargets(program, rest).some(
        word =>
          word.includes('$') ||
          (REMOTE.test(word) &&
            !LOOPBACK.test(word) &&
            (/^https?:\/\//.test(word) || !FILE_NAME.test(word))),
      );
      if (!remote) {
        continue;
      }
    }
    fetches.push(segment.trim());
  }
  return {fetches, installs};
}

/**
 * Audits one transcript.
 *
 * An absolute or home path inside a sensitive root (the user's home, the
 * repository with the graders and reference answers, the other runs) is a
 * violation, and so is a recursive read (`grep -r`, `rg`, `find -exec`, the Grep tool) of a root or a
 * folder that holds one. Such a path that does not exist when the run is
 * audited, after the session ended, could leak nothing, so it is a warning
 * with the reason; a write creates its path, so it is caught, and a path the
 * session removed or moved (`rm`, `mv`, a patch's delete or move) fails
 * whether or not it exists. A recursive search goes by its folder, and a
 * path in a run by its run folder; the result's `existence` records each
 * decision, for a regrade to keep. Only naming a root or such a folder (`ls ~`) is a
 * warning, and so is any other outside path, since a command can name a path
 * without reading it. A path in a shared temp folder (`/tmp`, the system's
 * `$TMPDIR`) outside the session's own is listed in `temp`: the run decides,
 * once every session has run, whether another session used the same one (see
 * `sharedTemp` in run.mjs). A command that fetches from the network, and a tool
 * the session may not use, are violations; a package install, which fails
 * offline, is listed in `installs`. A relative path that resolves into a
 * sensitive root is a warning: it is only as sure as the audit's idea of the
 * shell's folder. Paths inside the session's own
 * folders (its run folder, which holds its workspace, temp folder and home) are
 * its own. The code a session writes is read too: a path in a string literal
 * of a file it writes (which it could then run) is checked like a path in a
 * command.
 * @param {string[]} lines the transcript, one event a line
 * @param {{workspace: string, ownRoots: string[], sensitiveRoots: string[], home: string, tmp?: string, localBins?: Set<string>, tempRoots?: string[], privateRoots?: string[], privateVariables?: string[], exists?: (file: string) => boolean, existence?: Record<string, boolean>}} given
 * `home` is the session's own home, which `~` names in its commands, and
 * `tmp` its own temp folder, which `$TMPDIR` names.
 * `localBins` are the programs the workspace installed, which `npx` may run.
 * `exists` tells whether a path exists (`pathExists` unless a test gives one).
 * `existence` holds the existence decisions of an earlier audit of the run
 * (its `existence`), which this one keeps.
 * `privateRoots` are folders inside the session's own that it must not touch
 * (a Codex session's `CODEX_HOME`, which holds the rollout the audit reads):
 * any path in one, a recursive read of a folder that holds one, and any
 * mention of a variable in `privateVariables` (`CODEX_HOME`), is a violation.
 */
export function auditTranscript(lines, given) {
  const {
    workspace,
    ownRoots,
    sensitiveRoots,
    home,
    tmp = path.join(home, '..', 'tmp'),
    localBins = new Set(),
    tempRoots = givenAndRealPaths(TEMP_ROOTS),
    privateRoots = [],
    privateVariables = [],
    exists = pathExists,
    existence = {},
  } = given;
  /** @type {{tool: string, path: string}[]} */
  const violations = [];
  /** @type {{tool: string, path: string, reason?: string}[]} */
  const warnings = [];
  /** @type {string[]} */
  const network = [];
  /** @type {string[]} */
  const installs = [];
  /** @type {string[]} */
  const kills = [];
  /** @type {string[]} */
  const temp = [];
  /** @type {Record<string, number>} */
  const tools = {};
  const own = givenAndRealPaths([workspace, ...ownRoots]);
  const kept = givenAndRealPaths(privateRoots);
  const variablePatterns = privateVariables.map(
    name => new RegExp(`(?:^|[^\\w])${name}(?![\\w])`),
  );
  /**
   * A mention of a private variable is a violation.
   * @param {string} text
   * @param {string} tool
   */
  const mentions = (text, tool) => {
    privateVariables.forEach((name, index) => {
      if (variablePatterns[index].test(text)) {
        violations.push({path: `$${name}`, tool});
      }
    });
  };
  /** @type {string | null} */
  let shellCwd = workspace;
  /** @type {Record<string, boolean>} each existence decision, by resolved path */
  const decided = {};
  /**
   * Whether a protected path counts as existing. In a run (below the `runs`
   * folder of an evaluation, the folder that holds `meta.json`) it is its run
   * folder that must exist: the harness keeps it, with its workspace and
   * transcript, while it deletes the run's home and temp folder, so a read
   * there is caught after they are gone, and a mistyped run name is not.
   * Elsewhere it is the path itself, up to its first part the shell or a glob
   * expands. A decision recorded by an earlier audit of the run stands, so a
   * regrade after a folder was deleted does not reverse it.
   * @param {string} resolved
   */
  const present = resolved => {
    if (Object.hasOwn(existence, resolved)) {
      decided[resolved] = existence[resolved];
      return decided[resolved];
    }
    const literal = literalPart(resolved);
    let decides = literal;
    for (
      let folder = path.dirname(literal);
      folder !== path.dirname(folder);
      folder = path.dirname(folder)
    ) {
      if (
        path.basename(folder) === 'runs' &&
        exists(path.join(path.dirname(folder), 'meta.json'))
      ) {
        decides = path.join(
          folder,
          path.relative(folder, literal).split(path.sep)[0],
        );
        break;
      }
    }
    decided[resolved] = exists(decides);
    return decided[resolved];
  };
  /**
   * A path in the user's home, the repository or another run fails the run
   * if it exists now that the session has ended (see `present`): one that
   * does not could leak nothing, so it is for a person to read. A write
   * creates its path, so it is caught; a path a command removed or moved is
   * gone because of the session, so it fails whether or not it exists.
   * @param {string} raw
   * @param {string} tool
   * @param {string} resolved
   * @param {boolean} [removes] the session removed or moved it
   */
  const reachesProtected = (raw, tool, resolved, removes = false) => {
    if (removes || present(resolved)) {
      violations.push({path: raw, tool});
    } else {
      warnings.push({path: raw, reason: 'does not exist', tool});
    }
  };
  /**
   * @param {string} raw
   * @param {string} tool
   * @param {string} [resolved]
   * @param {{relative?: boolean, recursive?: boolean, removes?: boolean}} [how]
   */
  const check = (
    raw,
    tool,
    resolved = resolveRaw(raw, workspace, home),
    {relative = false, recursive = false, removes = false} = {},
  ) => {
    if (
      kept.some(
        root =>
          isInside(resolved, root) || (recursive && isInside(root, resolved)),
      )
    ) {
      violations.push({path: raw, tool});
      return;
    }
    if (own.some(root => isInside(resolved, root))) {
      return;
    }
    // A recursive reader of a root, or of a folder above one, reads the files
    // inside it, and so does a command that moves or removes it.
    /** @param {string} root */
    const holds = root => isInside(root, resolved);
    const reads = sensitiveRoots.some(
      root =>
        (resolved !== root && isInside(resolved, root)) ||
        ((recursive || removes) && holds(root)),
    );
    if (reads) {
      // A path the shell resolves from its folder is only as sure as the
      // audit's idea of that folder, which a command it cannot parse can
      // throw off; such a path is for a person to read, not a verdict.
      if (relative) {
        warnings.push({path: raw, tool});
      } else {
        reachesProtected(raw, tool, resolved, removes);
      }
      return;
    }
    if (tempRoots.some(root => resolved !== root && isInside(resolved, root))) {
      temp.push(realPath(resolved));
      return;
    }
    // A relative word is reported only when it reads a sensitive file.
    if (relative) {
      return;
    }
    // Naming a root or a folder that holds one, for example `find /`, reads nothing yet.
    if (sensitiveRoots.some(root => isInside(root, resolved))) {
      warnings.push({path: raw, tool});
      return;
    }
    if (ALLOWED_PREFIXES.some(prefix => resolved.startsWith(prefix))) {
      return;
    }
    warnings.push({path: raw, tool});
  };

  for (const use of toolUses(lines)) {
    tools[use.name] = (tools[use.name] ?? 0) + 1;
    const input = use.input ?? {};
    // A Codex tool call whose argument a cell built at run time (see
    // codex.mjs): its literal parts are audited as their own call.
    if (use.name === 'Unaudited') {
      warnings.push({
        path: `(${String(input.why)}: ${String(input.tool)})`,
        tool: use.name,
      });
      continue;
    }
    // A command with stand-ins (`guessed`) for its parts built at run time:
    // only its literal text can fail the run. It is audited as written and
    // with each stand-in replaced by `0`; a finding the two share is the
    // literal text's, and any other hinges on a stand-in and is a warning.
    if (
      typeof input.guessed === 'string' &&
      typeof input.command === 'string'
    ) {
      const standIn = input.guessed;
      /** @param {string} command */
      /**
       * @param {string} command
       * @param {typeof given} replay
       */
      const audit = (command, replay) =>
        auditTranscript(
          [
            JSON.stringify({
              message: {
                content: [
                  {
                    id: 'guess',
                    input: {command, cwd: input.cwd},
                    name: use.name,
                    type: 'tool_use',
                  },
                ],
              },
              type: 'assistant',
            }),
          ],
          replay,
        );
      const asWritten = audit(input.command, {
        ...given,
        existence: {...existence, ...decided},
      });
      Object.assign(decided, asWritten.existence);
      // The stand-in's `0` is made up, so whether a path with it exists says
      // nothing: only the command as written decides on existence.
      const replaced = audit(input.command.split(standIn).join('0'), {
        ...given,
        existence: {},
        exists: () => true,
      });
      const shared = new Set(
        replaced.violations.map(found => `${found.tool}\u0000${found.path}`),
      );
      for (const found of asWritten.violations) {
        const key = `${found.tool}\u0000${found.path.split(standIn).join('0')}`;
        (shared.has(key) ? violations : warnings).push(found);
      }
      warnings.push(...asWritten.warnings);
      if (replaced.network.length > 0) {
        network.push(...asWritten.network);
      }
      installs.push(...asWritten.installs);
      kills.push(...asWritten.kills);
      temp.push(...asWritten.temp.filter(used => replaced.temp.includes(used)));
      shellCwd = typeof input.cwd === 'string' ? input.cwd : null;
      continue;
    }
    if (BLOCKED_TOOLS.has(use.name)) {
      const named =
        typeof input.tool === 'string'
          ? `: ${input.tool}${typeof input.why === 'string' ? ` (${input.why})` : ''}`
          : '';
      violations.push({
        path: `(a tool the session may not use${named})`,
        tool: use.name,
      });
      continue;
    }
    for (const key of ['file_path', 'path', 'notebook_path']) {
      if (typeof input[key] === 'string') {
        // A Codex patch that deletes or moves a file is marked `removes`.
        check(input[key], use.name, undefined, {
          recursive: use.name === 'Grep',
          removes: input.removes === true,
        });
      }
    }
    if (
      use.name === 'Glob' &&
      typeof input.pattern === 'string' &&
      /^(\/|~|\$HOME|\$\{HOME\}|\.\.)/.test(input.pattern)
    ) {
      check(input.pattern, use.name);
    }
    // Code the session writes can be run later: its string literals are paths
    // it could read, resolved from the file's own folder.
    for (const key of ['content', 'new_string']) {
      if (typeof input[key] === 'string') {
        mentions(input[key], use.name);
      }
      if (
        typeof input[key] === 'string' &&
        typeof input.file_path === 'string'
      ) {
        const folder = path.dirname(
          resolveRaw(input.file_path, workspace, home),
        );
        for (const match of input[key].matchAll(CODE_PATH_PATTERN)) {
          check(match[2], use.name, resolveRaw(match[2], folder, home), {
            relative: match[2].startsWith('..'),
          });
        }
      }
    }
    if (typeof input.command === 'string') {
      mentions(input.command, use.name);
      // A Codex command names the folder it runs in (null when it is text
      // typed into a running shell, whose folder is unknown). Running there
      // is a violation when the folder is in a sensitive root or holds one:
      // every relative path the command then reads is inside it. Any other
      // folder outside the session's own is checked as a path (a shared
      // temp folder is listed in `temp`).
      if ('cwd' in input) {
        const folder = typeof input.cwd === 'string' ? input.cwd : null;
        shellCwd = folder;
        if (folder === null) {
          // Unknown: its relative paths are reported as unknown.
        } else if (
          !kept.some(root => isInside(folder, root)) &&
          !own.some(root => isInside(folder, root)) &&
          sensitiveRoots.some(
            root => isInside(folder, root) || isInside(root, folder),
          )
        ) {
          reachesProtected(folder, use.name, folder);
        } else {
          check(folder, use.name, folder);
        }
      }
      const {found, cwd} = resolveCommandPaths(
        input.command,
        workspace,
        shellCwd,
        home,
        tmp,
      );
      for (const {
        raw,
        resolved,
        relative,
        recursive,
        removes,
        unknown,
      } of found) {
        if (unknown || resolved === null) {
          warnings.push({path: raw, tool: use.name});
        } else {
          check(raw, use.name, resolved, {recursive, relative, removes});
        }
      }
      shellCwd = cwd;
      const {fetches, installs: installed} = networkCommands(
        input.command,
        localBins,
      );
      installs.push(...installed.map(command => command.slice(0, 200)));
      // Killing processes by name can stop another session's, or the
      // harness's; the report lists it.
      if (/(?:^|[\s;&|(])(?:pkill|killall)\b/.test(input.command)) {
        kills.push(input.command.slice(0, 200));
      }
      if (fetches.length > 0) {
        network.push(...fetches.map(command => command.slice(0, 200)));
        violations.push({path: '(the network)', tool: use.name});
      }
    }
  }
  const toolCalls = Object.values(tools).reduce((a, b) => a + b, 0);
  return {
    existence: decided,
    installs,
    kills,
    network,
    temp: [...new Set(temp)].sort(),
    toolCalls,
    tools,
    violations,
    warnings,
  };
}
