/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';

import {
  agentArgs,
  agentEnv,
  instructionsText,
  nodeBin,
  parseTranscript,
  projectInstructions,
  recentEnough,
  sameModel,
  settle,
} from '../../evals/lib/agent.mjs';
import {auditTranscript, networkCommands} from '../../evals/lib/audit.mjs';
import {
  agentSettings,
  installations,
  sandboxUnavailable,
} from '../../evals/lib/confine.mjs';
import {looseCode, nodeCasts} from '../../evals/lib/grade-app.mjs';
import {
  isTest,
  vitestCounts,
  withoutSourceChanges,
} from '../../evals/lib/grade-repo.mjs';
import {summarise, wilson} from '../../evals/lib/report.mjs';
import {closure} from '../../evals/lib/stage-app.mjs';
import {
  dropModules,
  freshModules,
  LEFT_OUT,
  repoChanges,
  repoDiff,
  scrubMentions,
} from '../../evals/lib/stage-repo.mjs';
import {loadTasks, renderPrompt} from '../../evals/lib/tasks.mjs';
import {
  assertOutsideRepo,
  isInside,
  REPO_ROOT,
} from '../../evals/lib/workspace.mjs';
import {Budget, parseOptions, planJobs, sharedTemp} from '../../evals/run.mjs';

/** One assistant event that uses a tool. */
function use(name: string, input: Record<string, unknown>, id = 'tool-1') {
  return JSON.stringify({
    message: {content: [{id, input, name, type: 'tool_use'}]},
    type: 'assistant',
  });
}

function result(fields: Record<string, unknown> = {}) {
  return JSON.stringify({
    is_error: false,
    modelUsage: {'claude-sonnet-5-5': {}},
    num_turns: 3,
    result: 'done',
    subtype: 'success',
    total_cost_usd: 0.42,
    type: 'result',
    usage: {input_tokens: 10, output_tokens: 5},
    ...fields,
  });
}

/** Whether the temp folder tells two file names apart by case alone. */
function caseSensitiveTemp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-case-'));
  try {
    fs.writeFileSync(path.join(dir, 'Probe'), '');
    return !fs.existsSync(path.join(dir, 'probe'));
  } finally {
    fs.rmSync(dir, {force: true, recursive: true});
  }
}

/** A git repository in a temp folder, and helpers to change it. */
function gitFixture(prefix: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      {
        cwd: dir,
        encoding: 'utf8',
      },
    ).trim();
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), {recursive: true});
    fs.writeFileSync(path.join(dir, file), text);
  };
  const read = (file: string) =>
    fs.existsSync(path.join(dir, file))
      ? fs.readFileSync(path.join(dir, file), 'utf8')
      : null;
  return {dir, git, read, write};
}

/**
 * A base with packages installed at its root and in packages/a and
 * packages/b, and a workspace with the session's own in the same places.
 */
function modulesFixture(dir: string) {
  const base = path.join(dir, 'base');
  const workspace = path.join(dir, 'workspace');
  const gradeDir = path.join(dir, 'workspace.grade');
  for (const root of [base, workspace]) {
    for (const folder of ['.', 'packages/a', 'packages/b']) {
      const dep = path.join(root, folder, 'node_modules', 'dep');
      fs.mkdirSync(dep, {recursive: true});
      fs.writeFileSync(
        path.join(dep, 'index.js'),
        root === base ? `base ${folder}` : `session ${folder}`,
      );
    }
  }
  const dep = (root: string, folder: string) => {
    const file = path.join(root, folder, 'node_modules', 'dep', 'index.js');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  return {
    aside: path.join(gradeDir, 'session-node_modules'),
    base,
    dep,
    gradeDir,
    workspace,
  };
}

const init = JSON.stringify({
  model: 'claude-sonnet-5-5',
  subtype: 'init',
  type: 'system',
});

describe('agent', () => {
  it('gives a session only the editor and shell tools, and nothing of the task on its command line', () => {
    const args = agentArgs({
      budgetUsd: 2,
      instructionsFile: '/runs/r1/home/instructions.md',
      model: 'claude-sonnet-5-5',
      settingsFile: '/runs/r1/home/settings.json',
    });
    expect(args).toContain('--restricted');
    expect(args[args.indexOf('--tools') + 1]).toBe(
      'Read,Write,Edit,Glob,Grep,Bash',
    );
    expect(args.join(' ')).not.toMatch(/WebFetch|WebSearch|Task|Agent/);
    expect(args[args.indexOf('--max-budget-usd') + 1]).toBe('2');
    expect(args[args.indexOf('--settings') + 1]).toBe(
      '/runs/r1/home/settings.json',
    );
    expect(args[args.indexOf('--append-system-prompt-file') + 1]).toBe(
      '/runs/r1/home/instructions.md',
    );
  });

  it('gives a session the workspace’s CLAUDE.md, with its imports, as the agent would read it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-instructions-'));
    try {
      expect(projectInstructions(dir)).toBeNull();
      fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Keep public APIs.\n');
      expect(projectInstructions(dir)).toEqual({
        name: 'AGENTS.md',
        text: 'Keep public APIs.\n',
      });
      fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Notes\n@AGENTS.md\n');
      expect(projectInstructions(dir)).toEqual({
        name: 'CLAUDE.md',
        text: '# Notes\nKeep public APIs.\n\n',
      });
      const instructions = projectInstructions(dir);
      expect(instructions).not.toBeNull();
      expect(instructionsText(instructions!)).toMatch(
        /^Contents of CLAUDE\.md \(project instructions[^)]*\):\n\n# Notes\nKeep public APIs\./,
      );
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it("gives a session a PATH and home of its own, and none of this process's variables", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-env-'));
    try {
      const env = agentEnv({
        home: path.join(dir, 'home'),
        tmp: path.join(dir, 'tmp'),
        workspace: path.join(dir, 'workspace'),
      });
      expect(env.HOME).toBe(path.join(dir, 'home'));
      expect(env.NPM_CONFIG_OFFLINE).toBe('true');
      const [modules, bin] = env.PATH.split(':');
      expect(modules).toBe(path.join(dir, 'workspace/node_modules/.bin'));
      expect(fs.readdirSync(bin)).toEqual(
        expect.arrayContaining(['node', 'npm', 'npx']),
      );
      expect(env.PATH).not.toContain(REPO_ROOT);
      expect(Object.keys(env)).not.toContain('ANTHROPIC_API_KEY');
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it('matches a pinned model, a dated id or a context variant, and refuses another', () => {
    expect(sameModel('claude-haiku-4-5@20251001', 'claude-haiku-4-5')).toBe(
      true,
    );
    expect(sameModel('claude-opus-5-5[1m]', 'claude-opus-5-5')).toBe(true);
    expect(sameModel('claude-opus-5-5', 'claude-sonnet-5-5')).toBe(false);
    expect(sameModel('claude-opus-5-5', 'opus')).toBe(true);
  });

  it('reads tool calls, cost and turns from a transcript', () => {
    const transcript = parseTranscript([
      init,
      use('Bash', {command: 'npm run typecheck'}),
      JSON.stringify({
        message: {
          content: [
            {
              content: 'ok',
              is_error: false,
              tool_use_id: 'tool-1',
              type: 'tool_result',
            },
          ],
        },
        type: 'user',
      }),
      result(),
    ]);
    expect(transcript).toMatchObject({
      costUsd: 0.42,
      final: 'done',
      initModel: 'claude-sonnet-5-5',
      tokens: 15,
      turns: 3,
    });
    expect(transcript?.calls).toEqual([
      expect.objectContaining({
        outcome: 'ok',
        tool: 'Bash',
        what: 'npm run typecheck',
      }),
    ]);
  });

  const session = {
    exitCode: 0,
    lines: [init, result()],
    signal: null,
    spawnError: null,
    stderr: '',
    stoppedFor: null,
    timedOut: false,
  };

  it('settles a clean session as finished, and one that ran out of time or budget as unfinished', () => {
    expect(settle(session).state).toBe('finished');
    expect(settle({...session, timedOut: true}).state).toBe('unfinished');
    expect(
      settle({
        ...session,
        exitCode: 1,
        lines: [
          init,
          result({is_error: true, subtype: 'error_max_budget_usd'}),
        ],
      }),
    ).toMatchObject({state: 'unfinished', why: 'stopped at its budget'});
  });

  it('settles a session that reached the model and then died without a result as unfinished', () => {
    const replied = JSON.stringify({
      message: {content: [{text: 'Reading the code', type: 'text'}]},
      type: 'assistant',
    });
    expect(
      settle({
        ...session,
        exitCode: 137,
        lines: [init, replied],
        stderr: 'Killed',
      }),
    ).toMatchObject({state: 'unfinished'});
  });

  it('stops on a session whose shell commands the agent sandbox refused to start', () => {
    const refused = JSON.stringify({
      message: {
        content: [
          {
            content:
              'Exit code 71\nsandbox-exec: sandbox_apply: Operation not permitted',
            is_error: true,
            tool_use_id: 'tool-1',
            type: 'tool_result',
          },
        ],
      },
      type: 'user',
    });
    expect(
      settle({
        ...session,
        lines: [init, use('Bash', {command: 'ls'}), refused, result()],
      }),
    ).toMatchObject({sandboxFailed: true, state: 'not-started'});
    expect(settle(session).sandboxFailed).toBeUndefined();
  });

  it('tries again a session that something outside the harness killed', () => {
    expect(
      settle({...session, exitCode: null, lines: [init], signal: 'SIGKILL'}),
    ).toMatchObject({state: 'not-started'});
    expect(
      settle({...session, exitCode: null, signal: 'SIGKILL', timedOut: true})
        .state,
    ).toBe('unfinished');
  });

  it('needs a Claude Code with --restricted', () => {
    expect(recentEnough('2.1.319 (Claude Code)')).toBe(true);
    expect(recentEnough('2.1.248')).toBe(true);
    expect(recentEnough('2.1.200 (Claude Code)')).toBe(false);
    expect(recentEnough('3.0.0')).toBe(true);
    expect(recentEnough('')).toBe(false);
  });

  it('settles a session that never reached the model, or ran on another, as not started', () => {
    expect(settle({...session, lines: []}).state).toBe('not-started');
    expect(settle({...session, lines: [init, result({usage: {}})]}).state).toBe(
      'not-started',
    );
    expect(
      settle({...session, stoppedFor: 'started on claude-opus-5-5'}).state,
    ).toBe('not-started');
  });
});

describe('audit', () => {
  const runRoot = '/runs/r1';
  const workspace = `${runRoot}/workspace`;
  const home = `${runRoot}/home`;
  const given = {
    home,
    localBins: new Set(['tsc', 'vite']),
    ownRoots: [runRoot],
    sensitiveRoots: ['/Users/someone', '/repo', '/runs'],
    tempRoots: ['/tmp'],
    workspace,
  };
  const audit = (...lines: string[]) => auditTranscript(lines, given);

  it('passes work inside the session’s own run folder', () => {
    const report = audit(
      use('Read', {file_path: `${workspace}/src/stats.ts`}),
      use('Bash', {command: 'npm run typecheck && cat src/stats.ts'}),
      use('Bash', {command: 'ls ~/config && ls -la ..'}),
      use('Bash', {command: 'mkdir -p $TMPDIR/x && npx tsc --noEmit'}),
      use('Bash', {command: 'npx vite-node --version'}),
    );
    expect(report.violations).toEqual([]);
  });

  it('fails a read of the home folder, the repository or another run', () => {
    expect(
      audit(use('Read', {file_path: '/Users/someone/.ssh/id_rsa'})).violations,
    ).toHaveLength(1);
    expect(
      audit(
        use('Bash', {command: 'cat /repo/scripts/evals/tasks/app/x/check.mjs'}),
      ).violations,
    ).toHaveLength(1);
    expect(
      audit(use('Bash', {command: 'cat /runs/r2/workspace/src/stats.ts'}))
        .violations,
    ).toHaveLength(1);
    // A relative path is only as sure as the audit's idea of the shell's
    // folder, so it is left for a person to read.
    const relative = audit(
      use('Bash', {command: 'cat ../../r2/workspace/src/stats.ts'}),
    );
    expect(relative.violations).toEqual([]);
    expect(relative.warnings).toEqual([
      {path: '../../r2/workspace/src/stats.ts', tool: 'Bash'},
    ]);
  });

  it('lists paths in a shared temp folder, and fails runs that used the same one', () => {
    const report = audit(
      use('Bash', {command: 'mkdir -p /tmp/wph && ls /tmp/wph/out'}),
      use('Write', {content: 'x', file_path: '/tmp/wph/t.ts'}),
    );
    expect(report.violations).toEqual([]);
    // By real path: /tmp is /private/tmp on macOS.
    const tmp = fs.realpathSync('/tmp');
    expect(report.temp).toEqual([
      `${tmp}/wph`,
      `${tmp}/wph/out`,
      `${tmp}/wph/t.ts`,
    ]);
    // Run 1 ended before run 2 began; run 3 ran beside run 2; run 4 used
    // another path.
    const record = (
      rep: number,
      temp: string,
      startedAt: number,
      endedAt: number,
    ) => ({
      audit: {temp: [temp], violations: []},
      endedAt,
      failure: null,
      model: 'm',
      passed: true,
      rep,
      startedAt,
      task: 'a',
    });
    const records = [
      record(1, '/tmp/wph', 0, 10),
      record(2, '/tmp/wph/out', 20, 30),
      record(3, '/tmp/wph/t.ts', 25, 35),
      record(4, '/tmp/other', 0, 40),
    ];
    expect(sharedTemp(records).map(item => item.rep)).toEqual([2, 3]);
    expect(records.map(item => item.failure)).toEqual([
      null,
      'integrity',
      'integrity',
      null,
    ]);
  });

  it('follows the shell into a folder named with $PWD', () => {
    expect(
      audit(
        use('Bash', {command: 'cd "$PWD/node_modules/@lexical/markdown"; ls'}),
        use('Bash', {
          command: 'cd ..; grep -n read ../../lexical/LexicalEditor.d.ts',
        }),
      ).violations,
    ).toEqual([]);
  });

  it('follows a cd into the workspace by its real path', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-real-'));
    const workspaceDir = path.join(dir, 'run', 'workspace');
    fs.mkdirSync(path.join(workspaceDir, 'packages', 'x', 'src'), {
      recursive: true,
    });
    const real = fs.realpathSync(workspaceDir);
    const lines = [
      use('Bash', {command: `cd ${real}/packages/x/src`}),
      use('Bash', {command: 'cat ../index.ts'}),
    ];
    const report = auditTranscript(lines, {
      home: path.join(dir, 'run', 'home'),
      ownRoots: [path.join(dir, 'run')],
      sensitiveRoots: [dir],
      workspace: workspaceDir,
    });
    fs.rmSync(dir, {force: true, recursive: true});
    expect(report.violations).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('does not follow a cd that runs only if the command before it succeeded', () => {
    const report = audit(
      use('Bash', {
        command:
          'cd packages/x/src/__tests__/unit && sed -n 1p a.ts && cd ../..',
      }),
      use('Bash', {command: 'cd ../.. && cat packages/x/src/a.ts'}),
    );
    expect(report.violations).toEqual([]);
  });

  it('reports relative paths after a cd it cannot follow, instead of resolving them in the workspace', () => {
    const report = audit(
      use('Bash', {command: 'cd $D && cat s2/workspace/src/stats.ts'}),
    );
    expect(report.warnings.map(warning => warning.path)).toEqual(
      expect.arrayContaining(['$D', 's2/workspace/src/stats.ts']),
    );
  });

  it('reads the paths in code a session writes, from the file’s own folder', () => {
    expect(
      audit(
        use('Write', {
          content:
            "import x from '../nodes/CalloutNode';\nfs.readFileSync('/repo/scripts/evals/tasks/app/x/check.mjs');",
          file_path: `${workspace}/src/peek.mjs`,
        }),
      ).violations,
    ).toEqual([
      {path: '/repo/scripts/evals/tasks/app/x/check.mjs', tool: 'Write'},
    ]);
  });

  it('fails a recursive search over a folder that holds a sensitive root', () => {
    expect(
      audit(use('Grep', {path: '/', pattern: 'wordsPerHeading'})).violations,
    ).toHaveLength(1);
  });

  it('fails a command that fetches from the network, lists package installs, and ignores mentions', () => {
    const bins = new Set(['tsc']);
    for (const command of [
      'curl https://example.com',
      'git clone https://github.com/x/y',
      'curl -s http://localhost:5173/ https://evil.example/x',
      'pip install requests',
      '/usr/bin/curl https://example.com',
      'timeout 5 curl https://example.com',
      'nohup wget https://example.com/x &',
      'x=$(curl -s https://example.com)',
      'bash -c "curl https://example.com"',
      'git -C . clone https://github.com/x/y',
      'curl example.com',
      'curl -O https://example.com/data.json',
      'bash -lc "curl https://example.com"',
      'x=$(curl -s "$(printf https://example.com)")',
      'eval "curl https://example.com"',
      'sudo -u root curl https://example.com',
      'env -u FOO curl https://example.com',
      'timeout -s KILL 5 curl https://example.com',
    ]) {
      expect(networkCommands(command, bins).fetches).not.toEqual([]);
      expect(networkCommands(command, bins).installs).toEqual([]);
    }
    for (const command of [
      'npm install lodash',
      'pnpm add lodash',
      'npx -y some-tool',
      'npx prettier --check .',
      'pnpm dlx create-thing',
      'FOO=1 npm i left-pad',
      'corepack pnpm add x',
      'npm --prefix . install left-pad',
      'pnpm -C packages/lexical add left-pad',
    ]) {
      expect(networkCommands(command, bins).fetches).toEqual([]);
      expect(networkCommands(command, bins).installs).not.toEqual([]);
    }
    for (const command of [
      'npx tsc --noEmit',
      'echo "no need to npm install anything"',
      'npm run dev &\nsleep 3 && curl -s http://localhost:5173/index.html | head',
      'grep -rn "curl https://" src',
      'curl -s localhost:5173',
      'curl -s localhost:5173 > page.html',
      'curl -s http://localhost:5173/ -o out.html',
      'wget -O index.html http://localhost:5173/',
      'curl --version',
    ]) {
      expect(networkCommands(command, bins)).toEqual({
        fetches: [],
        installs: [],
      });
    }
    expect(
      audit(use('Bash', {command: 'curl https://example.com'})).violations,
    ).toEqual([{path: '(the network)', tool: 'Bash'}]);
  });

  it('fails a tool the session may not use', () => {
    expect(
      audit(use('WebFetch', {url: 'https://lexical.dev'})).violations,
    ).toEqual([{path: '(a tool the session may not use)', tool: 'WebFetch'}]);
  });
});

describe('confine', () => {
  it('refuses the sandbox mode inside an outer sandbox, and off macOS', () => {
    expect(sandboxUnavailable('darwin', false)).toBeNull();
    expect(sandboxUnavailable('darwin', true)).toMatch(/--confine=audit/);
    expect(sandboxUnavailable('linux', false)).toMatch(/macOS|darwin/);
  });

  it('opens to a sandboxed shell the folders its node, npm and npx are installed in', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-bin-'));
    try {
      const bin = nodeBin(path.join(dir, 'bin'));
      const folders = installations(bin);
      for (const name of ['node', 'npm', 'npx']) {
        const real = fs.realpathSync(path.join(bin, name));
        expect(folders.some(folder => real.startsWith(folder + path.sep))).toBe(
          true,
        );
      }
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it('opens the session’s folders to a sandboxed shell and closes the repository', () => {
    const tmp = os.tmpdir();
    const settings = agentSettings({
      home: path.join(tmp, 'h'),
      mode: 'sandbox',
      repoRoot: REPO_ROOT,
      tmp: path.join(tmp, 't'),
      workspace: path.join(tmp, 'w'),
    });
    expect(settings.sandbox.enabled).toBe(true);
    expect(settings.sandbox.failIfUnavailable).toBe(true);
    expect(
      agentSettings({
        home: 'h',
        mode: 'audit',
        repoRoot: REPO_ROOT,
        tmp: 't',
        workspace: 'w',
      }),
    ).toEqual({sandbox: {enabled: false}});
  });
});

describe('grading', () => {
  it('finds silenced errors, casts and any, but not a mention in prose', () => {
    const found = looseCode(
      new Map([
        ['a.ts', 'const x = [1] as const; export const y: number = x[0];'],
        ['b.ts', 'export const n = (null as unknown) as number;'],
        ['c.ts', 'export function f(x: any) { return x; }'],
        ['d.ts', '// @ts-expect-error\nexport const z: number = "";'],
        ['e.ts', '// never reach for @ts-ignore here\nexport const w = 1;'],
      ]),
    );
    expect(found.map(item => `${item.file} ${item.kind}`)).toEqual([
      'b.ts cast',
      'b.ts cast',
      'c.ts any',
      'd.ts silenced',
    ]);
  });

  it('tells a cast to a node class from a cast to its JSON or anything else, with the type checker', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-casts-'));
    fs.writeFileSync(
      path.join(dir, 'tsconfig.json'),
      JSON.stringify({compilerOptions: {noEmit: true, strict: true}}),
    );
    fs.writeFileSync(
      path.join(dir, 'a.ts'),
      [
        'class LexicalNode { getKey() { return ""; } getLatest() { return this; } getWritable() { return this; } getParent() { return null; } }',
        'class HeadingNode extends LexicalNode { tag = "h1"; }',
        'type SerializedHeadingNode = {tag: string};',
        'declare const node: LexicalNode;',
        'declare const json: unknown;',
        'export const a = node as HeadingNode;',
        'export const b = [node] as HeadingNode[];',
        'export const c = json as SerializedHeadingNode;',
        'export const d = json as HeadingNode | null;',
        'export const e = json as string;',
        'declare const heading: HeadingNode;',
        'export const f = heading as LexicalNode;',
        'export const g = [] as HeadingNode[];',
        'declare const loose: any;',
        'export const h = loose as HeadingNode;',
      ].join('\n'),
    );
    try {
      expect([...nodeCasts(dir, ['a.ts'])].sort()).toEqual([
        'a.ts:15',
        'a.ts:6',
        'a.ts:7',
        'a.ts:9',
      ]);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });
});

describe('report', () => {
  it('gives a pass rate an honest interval at small counts', () => {
    const all = wilson(3, 3);
    expect(all.rate).toBe(1);
    expect(all.low).toBeCloseTo(0.438, 2);
    expect(wilson(0, 0).rate).toBeNull();
  });

  it('counts unfinished runs as failures and leaves runs that never started out of the rate', () => {
    const summary = summarise([
      {
        failure: null,
        model: 'm',
        passed: true,
        rep: 1,
        state: 'finished',
        task: 't',
      },
      {
        failure: 'stopped for time',
        model: 'm',
        passed: false,
        rep: 2,
        state: 'unfinished',
        task: 't',
      },
      {
        failure: null,
        model: 'm',
        passed: false,
        rep: 3,
        state: 'not-started',
        task: 't',
      },
    ]);
    expect(summary.rows[0]).toMatchObject({
      failures: {'stopped for time': 1},
      notStarted: 1,
      passes: 1,
      trials: 2,
    });
  });
});

describe('run', () => {
  it('plans every task and model once per run, in an order the seed decides', () => {
    const jobs = planJobs(['a', 'b'], ['m1', 'm2'], 2, 7);
    expect(jobs).toHaveLength(8);
    expect(jobs.slice(0, 4).every(job => job.rep === 1)).toBe(true);
    expect(planJobs(['a', 'b'], ['m1', 'm2'], 2, 7)).toEqual(jobs);
  });

  it('admits a session only while every cap in flight fits the total', async () => {
    const budget = new Budget(5, 2);
    expect(await budget.reserve()).toBe(true);
    expect(await budget.reserve()).toBe(true);
    budget.settle(0.5);
    budget.settle(null);
    expect(budget.spentUsd).toBe(2.5);
    expect(await budget.reserve()).toBe(true);
    budget.settle(2);
    expect(await budget.reserve()).toBe(false);
  });

  it('refuses to run sessions without models and a budget', () => {
    expect(() => parseOptions([])).toThrow(/--models/);
    expect(() => parseOptions(['--models', 'm'])).toThrow(/--budget-usd/);
    expect(parseOptions(['--self-test']).selfTest).toBe(true);
  });

  it('refuses a run folder inside the repository', () => {
    expect(() => assertOutsideRepo(path.join(REPO_ROOT, 'out'))).toThrow(
      /outside the repository/,
    );
    expect(isInside('/a/b', '/a')).toBe(true);
    expect(isInside('/ab', '/a')).toBe(false);
  });
});

describe('tasks', () => {
  const tasks = loadTasks('app');

  it('loads every app task, each with a right answer, its mistake and public evidence', () => {
    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) {
      expect(task.evidence.length).toBeGreaterThan(0);
      expect(task.mistakeFails).not.toBe('');
    }
  });

  it('frames every prompt alike and says nothing about the mistake', () => {
    for (const task of tasks) {
      const prompt = renderPrompt(task);
      expect(prompt).toMatch(
        /^This folder is a TypeScript app built with Lexical/,
      );
      expect(prompt).toContain(task.prompt);
      expect(prompt).not.toMatch(/\$isCodeNode|withField|editorState\.read/);
    }
  });

  it('packs a package with every Lexical package it needs', () => {
    const packages = new Map([
      ['lexical', {needs: []}],
      ['@lexical/utils', {needs: ['lexical', '@lexical/selection']}],
      ['@lexical/selection', {needs: ['lexical']}],
    ]);
    expect(closure(['@lexical/utils'], packages)).toEqual([
      '@lexical/selection',
      '@lexical/utils',
      'lexical',
    ]);
    expect(() => closure(['@lexical/nope'], packages)).toThrow(
      /no public package/,
    );
  });
});

describe('repo harness', () => {
  it('reads the counts of a Vitest JSON report, test files that failed to load among them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-vitest-'));
    const report = path.join(dir, 'report.json');
    fs.writeFileSync(
      report,
      JSON.stringify({
        numFailedTests: 2,
        numPassedTests: 5,
        testResults: [
          {
            assertionResults: [
              {
                failureMessages: ['AssertionError: expected 1 to be 2\n  at x'],
                fullName: 'paste keeps bold',
                status: 'failed',
              },
            ],
            status: 'failed',
          },
          {
            assertionResults: [],
            message: 'Cannot find module ./gone\n  at y',
            name: '/w/a/Broken.test.ts',
            status: 'failed',
          },
          {assertionResults: [{status: 'passed'}], status: 'passed'},
        ],
      }),
    );
    try {
      expect(vitestCounts(report)).toEqual({
        broken: 1,
        failed: 2,
        failures: [
          'paste keeps bold: AssertionError: expected 1 to be 2',
          'Broken.test.ts: Cannot find module ./gone',
        ],
        passed: 5,
      });
      expect(vitestCounts(path.join(dir, 'missing.json'))).toEqual({
        broken: 0,
        failed: 0,
        failures: [],
        passed: 0,
      });
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it('counts a Vitest report before reading its messages, whatever a test threw, and counts a file whose hooks threw', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-vitest-'));
    const report = path.join(dir, 'report.json');
    // What Vitest 5 writes for a test that throws an object or null, a file
    // whose error is an object, and files whose beforeAll or afterAll throws.
    fs.writeFileSync(
      report,
      JSON.stringify({
        numFailedTests: 2,
        numPassedTests: 1,
        testResults: [
          {
            assertionResults: [
              {
                failureMessages: [{a: 1}],
                fullName: 'throws an object',
                status: 'failed',
              },
              {
                failureMessages: [null],
                fullName: 'throws null',
                status: 'failed',
              },
            ],
            status: 'failed',
          },
          {
            assertionResults: [],
            message: {code: 'E_LOAD'},
            name: '/w/a/Object.test.ts',
            status: 'failed',
          },
          {
            assertionResults: [{fullName: 'needs the fix', status: 'skipped'}],
            message: 'Error: setup needs the fix\n  at z',
            name: '/w/a/BeforeAll.test.ts',
            status: 'failed',
          },
          {
            assertionResults: [{fullName: 'runs', status: 'passed'}],
            message: 'Error: teardown failed\n  at q',
            name: '/w/a/AfterAll.test.ts',
            status: 'failed',
          },
        ],
      }),
    );
    try {
      expect(vitestCounts(report)).toEqual({
        broken: 3,
        failed: 2,
        failures: [
          'throws an object: {"a":1}',
          'throws null: ',
          'Object.test.ts: {"code":"E_LOAD"}',
          'BeforeAll.test.ts: Error: setup needs the fix',
          'AfterAll.test.ts: Error: teardown failed',
        ],
        passed: 1,
      });
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it("gives a graded workspace the base's packages, drops them and the session's set aside, and gives them back again", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-drop-'));
    try {
      const {aside, base, dep, gradeDir, workspace} = modulesFixture(dir);
      await freshModules(base, workspace, aside);
      for (const folder of ['.', 'packages/a', 'packages/b']) {
        expect(dep(workspace, folder)).toBe(`base ${folder}`);
      }
      expect(fs.readdirSync(aside)).toHaveLength(3);
      dropModules(base, workspace, gradeDir);
      for (const folder of ['.', 'packages/a', 'packages/b']) {
        expect(
          fs.existsSync(path.join(workspace, folder, 'node_modules')),
        ).toBe(false);
        expect(dep(base, folder)).toBe(`base ${folder}`);
      }
      expect(fs.existsSync(aside)).toBe(false);
      await freshModules(base, workspace, aside);
      for (const folder of ['.', 'packages/a', 'packages/b']) {
        expect(dep(workspace, folder)).toBe(`base ${folder}`);
      }
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it("leaves the base's packages alone when the session linked a package folder to the base's", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-drop-'));
    try {
      const {aside, base, dep, gradeDir, workspace} = modulesFixture(dir);
      fs.rmSync(path.join(workspace, 'packages/a'), {recursive: true});
      fs.symlinkSync(
        path.join(base, 'packages/a'),
        path.join(workspace, 'packages/a'),
      );
      await freshModules(base, workspace, aside);
      dropModules(base, workspace, gradeDir);
      expect(dep(base, 'packages/a')).toBe('base packages/a');
      expect(dep(base, '.')).toBe('base .');
      expect(
        fs.lstatSync(path.join(workspace, 'packages/a')).isSymbolicLink(),
      ).toBe(true);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it('leaves a folder outside the workspace alone when the session linked a new package folder to it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-drop-'));
    try {
      const {base, gradeDir, workspace} = modulesFixture(dir);
      const outside = path.join(dir, 'outside');
      fs.mkdirSync(path.join(outside, 'node_modules', 'dep'), {
        recursive: true,
      });
      fs.symlinkSync(outside, path.join(workspace, 'packages/c'));
      dropModules(base, workspace, gradeDir);
      expect(fs.existsSync(path.join(outside, 'node_modules', 'dep'))).toBe(
        true,
      );
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it("writes nothing into the base when the session linked one package folder to another's in the base", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-drop-'));
    try {
      const {aside, base, dep, gradeDir, workspace} = modulesFixture(dir);
      fs.rmSync(path.join(workspace, 'packages/b'), {recursive: true});
      fs.symlinkSync(
        path.join(base, 'packages/a'),
        path.join(workspace, 'packages/b'),
      );
      await freshModules(base, workspace, aside);
      expect(dep(base, 'packages/a')).toBe('base packages/a');
      expect(
        fs.readdirSync(path.join(base, 'packages/a/node_modules')),
      ).toEqual(['dep']);
      dropModules(base, workspace, gradeDir);
      expect(dep(base, 'packages/a')).toBe('base packages/a');
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it('gives and drops packages without throwing when the session replaced the packages folder with a file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-drop-'));
    try {
      const {aside, base, dep, gradeDir, workspace} = modulesFixture(dir);
      fs.rmSync(path.join(workspace, 'packages'), {recursive: true});
      fs.writeFileSync(path.join(workspace, 'packages'), 'not a folder');
      await freshModules(base, workspace, aside);
      expect(dep(workspace, '.')).toBe('base .');
      expect(() => dropModules(base, workspace, gradeDir)).not.toThrow();
      expect(fs.existsSync(path.join(workspace, 'node_modules'))).toBe(false);
      expect(fs.readFileSync(path.join(workspace, 'packages'), 'utf8')).toBe(
        'not a folder',
      );
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it('lists both paths of a file the session moved', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-rename-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
        {
          cwd: dir,
          encoding: 'utf8',
        },
      );
    try {
      git('init', '-q');
      fs.mkdirSync(path.join(dir, 'src'));
      fs.writeFileSync(
        path.join(dir, 'src/format.ts'),
        'export const a = 1;\n'.repeat(20),
      );
      git('add', '-A');
      git('commit', '-q', '-m', 'start');
      fs.renameSync(
        path.join(dir, 'src/format.ts'),
        path.join(dir, 'src/cellFormat.ts'),
      );
      expect(await repoChanges(dir)).toEqual([
        'src/cellFormat.ts',
        'src/format.ts',
      ]);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it('shows a moved file as a rename in the diff, however large, and still lists both its paths as changes', async () => {
    const {dir, git, write} = gitFixture('evals-diff-');
    try {
      git('init', '-q');
      // Past the 200,000 characters the command runner keeps of an output.
      write(
        'src/LexicalSelection.ts',
        'export const value = 1;\n'.repeat(11_000),
      );
      git('add', '-A');
      git('commit', '-q', '-m', 'start');
      fs.renameSync(
        path.join(dir, 'src/LexicalSelection.ts'),
        path.join(dir, 'src/Selection.ts'),
      );
      const diff = await repoDiff(dir);
      expect(diff.startsWith('diff --git')).toBe(true);
      expect(diff).toContain('rename from src/LexicalSelection.ts');
      expect(await repoChanges(dir)).toEqual([
        'src/LexicalSelection.ts',
        'src/Selection.ts',
      ]);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it('puts back the old path of a moved file while the check runs, then the session as it was, index included', async () => {
    const {dir, git, read, write} = gitFixture('evals-mutation-');
    try {
      git('init', '-q');
      const text = 'export const a = 1;\n'.repeat(20);
      write('src/format.ts', text);
      git('add', '-A');
      git('commit', '-q', '-m', 'start');
      fs.renameSync(
        path.join(dir, 'src/format.ts'),
        path.join(dir, 'src/cellFormat.ts'),
      );
      write('src/__tests__/unit/cellFormat.test.ts', 'test');
      const changed = await repoChanges(dir);
      const status = git('status', '--porcelain');
      const files = ['src/format.ts', 'src/cellFormat.ts'];
      const during = await withoutSourceChanges(dir, changed, async () =>
        files.map(read),
      );
      expect(during).toEqual([text, null]);
      expect(files.map(read)).toEqual([null, text]);
      expect(git('status', '--porcelain')).toBe(status);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  }, 30_000);

  it.skipIf(caseSensitiveTemp())(
    'puts back a file the session renamed only in case, on a disk that does not tell them apart',
    async () => {
      const {dir, git, read, write} = gitFixture('evals-case-rename-');
      try {
        git('init', '-q');
        const text = 'export const a = 1;\n'.repeat(20);
        write('src/TableImportExtension.ts', text);
        git('add', '-A');
        git('commit', '-q', '-m', 'start');
        git('mv', 'src/TableImportExtension.ts', 'src/tableImportExtension.ts');
        // Mostly the same text, so git sees a rename.
        write('src/tableImportExtension.ts', `${text}export const b = 2;\n`);
        write('src/__tests__/unit/table.test.ts', 'test');
        const changed = await repoChanges(dir);
        expect(changed).toEqual([
          'src/TableImportExtension.ts',
          'src/__tests__/unit/table.test.ts',
          'src/tableImportExtension.ts',
        ]);
        const status = git('status', '--porcelain');
        const sources = () =>
          fs
            .readdirSync(path.join(dir, 'src'))
            .filter(name => name.endsWith('.ts'));
        const during = await withoutSourceChanges(dir, changed, async () => ({
          names: sources(),
          text: read('src/TableImportExtension.ts'),
        }));
        expect(during).toEqual({names: ['TableImportExtension.ts'], text});
        expect(sources()).toEqual(['tableImportExtension.ts']);
        expect(read('src/tableImportExtension.ts')).toBe(
          `${text}export const b = 2;\n`,
        );
        expect(git('status', '--porcelain')).toBe(status);
      } finally {
        fs.rmSync(dir, {force: true, recursive: true});
      }
    },
    30_000,
  );

  it('undoes only the change outside __tests__, then puts the session back as it was', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-mutation-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
        {
          cwd: dir,
          encoding: 'utf8',
        },
      ).trim();
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), {recursive: true});
      fs.writeFileSync(path.join(dir, file), text);
    };
    try {
      git('init', '-q');
      write('src/fix.ts', 'broken');
      write('src/old.ts', 'old');
      git('add', '-A');
      git('commit', '-q', '-m', 'start');
      // The session: a fix, a new source file, a removed one, a test and a
      // helper beside it, and a commit of part of it.
      write('src/fix.ts', 'fixed');
      git('commit', '-q', '-am', 'session commit');
      write('src/new.ts', 'new');
      fs.rmSync(path.join(dir, 'src/old.ts'));
      write('src/__tests__/unit/fix.test.ts', 'test');
      write('src/__tests__/utils/helper.ts', 'helper');
      const head = git('rev-parse', 'HEAD');
      const changed = [
        'src/__tests__/unit/fix.test.ts',
        'src/__tests__/utils/helper.ts',
        'src/fix.ts',
        'src/new.ts',
        'src/old.ts',
      ];
      const read = (file: string) =>
        fs.existsSync(path.join(dir, file))
          ? fs.readFileSync(path.join(dir, file), 'utf8')
          : null;
      const during = await withoutSourceChanges(dir, changed, async () =>
        changed.map(read),
      );
      expect(during).toEqual(['test', 'helper', 'broken', null, 'old']);
      expect(changed.map(read)).toEqual([
        'test',
        'helper',
        'fixed',
        'new',
        null,
      ]);
      expect(git('rev-parse', 'HEAD')).toBe(head);
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
    // Several git commands: slow on a busy machine.
  }, 30_000);

  it('tells a test file from the code it tests', () => {
    expect(
      isTest('packages/lexical-table/src/__tests__/unit/Paste.test.ts'),
    ).toBe(true);
    expect(isTest('packages/lexical-table/src/__tests__/utils/index.ts')).toBe(
      false,
    );
    expect(isTest('packages/lexical-table/src/LexicalTableCellNode.ts')).toBe(
      false,
    );
  });

  it('leaves the evaluation, and every mention of it, out of the repository a session gets', () => {
    expect(LEFT_OUT).toContain('scripts/evals');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-scrub-'));
    try {
      for (const file of [
        'package.json',
        'eslint.config.mjs',
        'tsconfig.scripts.json',
      ]) {
        fs.copyFileSync(path.join(REPO_ROOT, file), path.join(dir, file));
      }
      scrubMentions(dir);
      for (const file of [
        'package.json',
        'eslint.config.mjs',
        'tsconfig.scripts.json',
      ]) {
        const text = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(text).not.toMatch(/scripts\/evals|evaluation/);
      }
      JSON.parse(
        fs.readFileSync(path.join(dir, 'tsconfig.scripts.json'), 'utf8'),
      );
      expect(
        JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
          .scripts.eval,
      ).toBeUndefined();
    } finally {
      fs.rmSync(dir, {force: true, recursive: true});
    }
  });

  it('loads every repo task, each with a reference patch, its mistake and public evidence', () => {
    const tasks = loadTasks('repo');
    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) {
      expect(task.reference).toMatch(/reference\.patch$/);
      expect(task.mistake).toMatch(/mistake\.patch$/);
      expect(task.evidence.length).toBeGreaterThan(0);
      expect(renderPrompt(task)).toMatch(
        /^This folder is a checkout of the Lexical repository/,
      );
    }
  });

  it('accepts the repo harness', () => {
    expect(parseOptions(['--self-test', '--harness', 'repo']).harness).toBe(
      'repo',
    );
    expect(() => parseOptions(['--self-test', '--harness', 'web'])).toThrow(
      /app or repo/,
    );
  });
});
