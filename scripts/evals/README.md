# Lexical evals

`pnpm run eval` gives a coding agent a real task in a fresh project, then grades
what it leaves behind. Each task records a mistake agents made in this
repository's pull requests and issues. A change to Lexical's types, doc
comments, lint rules or agent guide that is meant to stop a mistake can then be
measured: run the tasks before and after, and compare pass rates.

Nothing here is a model judging a model. Every check is a program: the app type
checks, the code does what the user asked, a known mistake fails.

[baseline.md](baseline.md) is the first measurement of every task on four
models, the one a change is compared against.

## Run it

```sh
# Check the graders: every task's untouched start must fail, its reference
# answer must pass, and its recorded mistake must fail first on the check it
# names.
pnpm run eval --self-test

# Run sessions: 3 per task and model, at most $5 each and $40 in all.
pnpm run eval --models claude-sonnet-5-5,claude-haiku-4-5 --budget-usd 40

# The same for the repo harness's tasks.
pnpm run eval --harness repo --self-test
pnpm run eval --harness repo --models claude-sonnet-5-5 --budget-usd 40 --minutes 30
```

There are two harnesses. In the **app** harness (the default) a session works
in a small app that installed Lexical from npm, as a Lexical user's agent does.
In the **repo** harness it works in a copy of this repository, as a
contributor's agent does.

Sessions need Claude Code 2.1.248 or later (for `--restricted`), signed in.
A model named `gpt-*`, `o<n>*` or `codex*` runs on the Codex CLI instead
(`codex exec`, signed in), in the audit mode only; one run can mix both:
`--models claude-sonnet-5-5,gpt-6.1-sol --confine audit`. See "A Codex
session" below.

A run builds every package for release from the working tree, packs the ones
the app needs with `pnpm pack`, and installs them from the tarballs into a
small Vite, React and TypeScript app (`app/`), exactly as npm would install
them. The app's own dependencies come from the registry, at the versions
`app/` pins, and theirs resolve as of a fixed date (`RESOLVE_BEFORE` in
`lib/stage-app.mjs`), with no install scripts run, so two stagings install the
same tree; `meta.json` records its fingerprint (`lockHash`), the commit, and a
hash of any uncommitted change (`diff`), so a before/after of an uncommitted
change can be told apart. Before any session starts the run proves the app grader: the
untouched app type checks and builds, a file with two type errors fails with
two errors, the app holds one copy of `lexical`, and, when a selected task has
a browser check, the grader's Chromium launches and opens a blank page (if it
does not, the run stops and names the fix,
`pnpm exec playwright install chromium-headless-shell`).

The run folder is outside the repository
(`/var/tmp/lexical-evals-<user id>/<time>-app` unless `--out` names one). It
holds `report.md`, `summary.json`, one record per session in `records/`, and
each session's transcript and workspace in `runs/`. `--regrade <run folder>`
grades the saved workspaces again with the current checks, after a check is
fixed, without starting a session. `--report <run folder>` writes the report
again.

### What a run leaves on disk

A run cleans up after itself, on every system. A finished workspace is kept as
one archive without its installed packages (`runs/<id>/workspace.tgz`, about 25
MB for the repo harness), which `tar -xzf` unpacks and `--regrade` grades again.
The base of a repo run is removed when the run ends, and `--regrade` makes it
again from the commit in `meta.json`, which this repository must still have. An
app run keeps its base, about 9,000 files.

Ctrl-C stops the sessions and what they started, then removes the base and the
packages, which takes some seconds. When the process is killed instead, the
next run does both if the killed one was in the default folder; delete a folder
named with `--out` yourself. The workspaces of the sessions it interrupted stay as folders, about
8,600 files each, to read or delete.

Don't point `--out` at `/tmp` or `$TMPDIR` for results you want to keep. macOS
empties both at every start, one file at a time and before anyone can log in.
`/var/tmp` outlives a restart, but some systems remove what is a month old.

### The repo harness

A repo run copies the files of `HEAD` with no history and without the
evaluation itself (`scripts/evals`, whose tasks hold the graders and the
reference answers), and installs the dependencies from the lockfile. Each
workspace is a clone of that copy with the task's `setup.patch` applied (a real
fix reverted, for example), committed as the start. `origin/main` names that
commit, though there is no remote. What the session leaves is what differs from
it. A session's pnpm uses the store the base was
installed from and runs `pnpm run` without checking or reinstalling the
packages (offline, a reinstall would remove them). A workspace is about 150,000
files with its packages, for as long as its session and its grade take. On
macOS it is a clone, which takes no disk space; elsewhere it is a full copy of
about 2 GB, so several sessions at a time need that much free disk each.

## A session

Each session is one fresh Claude Code process in headless mode, in a copy of
the app with the task's starting files laid over it. It gets:

- the task's prompt, on standard input, under a frame every task of its
  harness shares, which says where it is, to keep scratch files in `$TMPDIR`,
  to stop only processes it started, and (for an app task) what must pass when
  it is done, and nothing about the mistake. Nothing of the task is on the
  agent's command line (its settings and instructions are files), so a
  session's `pkill -f vite` cannot match another session's agent;
- the editor and shell tools (`Read`, `Write`, `Edit`, `Glob`, `Grep`, `Bash`):
  no web, no subagents, no MCP servers, no slash commands;
- a home, config folder and temp folder of its own, a `PATH` of the app's
  installed programs, node, npm, pnpm and the system's commands, and no other
  variable of this shell unless `--pass-env` names it (for a launcher that
  needs one);
- `--restricted`, which leaves this machine's user and project settings,
  memory files and installed plugins unread. Plugins built into the agent and
  settings a machine's administrator enforces still apply; the report records
  the agent's version;
- the workspace's own project instructions, which `--restricted` leaves out
  and an agent reads in a real project: its `CLAUDE.md` with each `@path` line
  replaced by that file (or else its `AGENTS.md`), appended to the system
  prompt;
- a dollar cap (`--run-budget-usd`) and a time cap (`--minutes`).

When a session ends, whatever it started that outlived it (a daemon such as a
Flow server, or a command it backgrounded) is stopped too: every process whose
command line names the session's run folder or whose working folder is inside
it, with its process group. A session that started on another
model than the one asked for is stopped at once. Pass full model ids to pin them: an alias such as `sonnet` cannot be
checked.

### Keeping a session in its workspace

`--confine` picks how:

- `sandbox` (the default, macOS only): Claude Code's own OS sandbox confines the
  shell to the session's folders and the installations of the programs it
  runs (node, npm and pnpm, wherever nvm or another manager put them). Reads
  of the user's home, the temp folders and the repository are denied, and the
  sandbox allows no network host. Some managed installs of Claude Code
  already launch it inside a macOS sandbox, where its own cannot start: every
  shell command then fails with `sandbox_apply: Operation not permitted`. The
  first session that shows it stops the evaluation, which says to use
  `audit`.
- `audit`: no sandbox. Use it where this process already runs inside another
  macOS sandbox, which a nested one cannot enter; the harness detects that and
  refuses the sandbox mode there, since every shell command would fail.

In both modes the transcript audit (`lib/audit.mjs`) reads every tool call,
including the string literals of the files a session writes, which it could
run. Each of these fails the run as `integrity`, whatever it built: an
absolute or home path in the user's home, the repository (the graders and
reference answers) or another run that exists when the run is audited, after
the session ended; a recursive search over such a folder, or over a folder
that holds one of those; a command that
fetches from the network (`curl` of anything but this machine, `git clone`,
`pip install`, also inside `$(...)` or `sh -c`); a tool the session may not
use; and, in the audit mode, a path in a shared temp folder (`/tmp`,
`/var/tmp`, the system's `$TMPDIR`) that another session of the same evaluation used before
this one ended, or that an earlier evaluation left there, since the session
could have read that work. npm runs
offline in a session (`NPM_CONFIG_OFFLINE`), so a package install
(`npm install`, `npx` of a program the app has not installed) fails on its own,
as it does in the sandbox mode; the report lists the attempts, and the
commands that kill processes by name (`pkill`, `killall`), which can stop a
grade running beside the session. Paths the audit
cannot decide on (after a `cd` into a variable, say) are listed for a person to
read, and so are relative paths that resolve into those places, since they
are only as sure as the audit's idea of the shell's folder, and absolute paths
there that do not exist (a mistyped run name, say), with the reason: nothing
could be read from them. A write into another run creates its path, so it
still fails the run, and so does a path the session removed or moved away
(`rm`, the source of `mv`, `git rm`, a Codex patch that deletes or moves a
file), whether or not it is still there; where a move goes is checked like
any path, since a move that failed created nothing. A recursive search goes by whether its folder exists. A path
in another session's folder (`runs/<id>` in an evaluation's run folder, the
one that holds `meta.json`, wherever it is) goes by whether that session's
folder exists, since the harness keeps it while it deletes the session's
home and temp folder: a read in another session's home still fails after the
home is gone, and a mistyped id does not. The record keeps each of these
decisions, and `--regrade` reuses them, so deleting an old run folder later
does not turn a failure into a pass. The audit cannot see what a program the session runs does at run time (a
`node -e "fetch(...)"`, for example), which is why the sandbox mode is the
default.

### A Codex session

A Codex session gets the same prompt on standard input, the same tools in
effect (a shell and file edits), the same home, `PATH` and variables, and the
same time cap, with these differences:

- It runs only with `--confine audit`; a Codex model with `--confine sandbox`
  is an option error. Codex's own sandbox (`workspace-write`) keeps writes in
  the workspace but reads anywhere, so the graders, the reference answers and
  the other runs would be open to it, and the audit would be the only gate
  anyway. The way back is a Codex permission profile that denies reads of the
  user's home, the repository and the runs folder but allows the session's
  own run folder, once `--self-test` can prove, on a machine where that
  sandbox starts, that a denied read fails, the network is blocked and no
  command can leave the sandbox.
- `codex exec --json --ignore-user-config --ignore-rules`, with `CODEX_HOME`
  in the session's home: nothing of this machine's user's Codex
  configuration, rules, instructions or memory is read. Settings an
  administrator manages, and plugins a managed install adds on its own, still
  apply. `--codex-config k=v` (repeatable) passes a setting as `-c` (for
  example to turn off an MCP server a managed install configures).
- Every session runs with `approval_policy="never"` (no command can be
  approved to run outside a sandbox), web search off, and the features that
  add a tool off: `view_image`, `multi_agent`, `apps`, `plugins`,
  `image_generation`, `browser_use`, `goals`, `tool_suggest`, `sleep_tool`
  and `model_catalog_lookup`. Before anything is staged, `codex features
  list` runs with those settings and the sessions' environment, and the run
  refuses to start if a feature that adds a tool is still on (other than
  the shell's: `shell_tool` and `unified_exec`). `meta.json` records the
  features that were on, and the tools `codex debug prompt-input` says each
  model is offered: a model's catalog entry can add tools no feature turns
  off (code mode's `exec`, subagents), which the audit refuses.
- Signing in: a session has a `CODEX_HOME` of its own, so a sign-in saved in
  `~/.codex` does not reach it. A managed install signs itself in; otherwise
  pass an API key through, as `--pass-env CODEX_API_KEY`. The first Codex
  session that cannot sign in stops the evaluation.
- Codex reads the workspace's `AGENTS.md` itself.
- Codex has no dollar cap: a session stops only at `--minutes`. It prints
  no cost and no model either: a session that reached the model (a reply,
  or any tokens) counts its whole `--run-budget-usd` against
  `--budget-usd`, the report lists it as of unknown cost, with its tokens,
  and the model it ran on is the one asked for, unless Codex says it moved
  the session to another, which stops it at once as not started.

What Codex prints (`codex exec --json`, kept as `transcript.jsonl.raw`) is a
summary of what it shows a person: it leaves out a command's working folder,
text typed into a running command, and the tools it has no event for. The
audit reads the model's tool calls from the rollout file Codex writes of the
session instead (copied to `transcript.rollout.jsonl`), and the harness
writes them as Claude Code's events (`transcript.jsonl`), so one reader, one
audit and one report serve both agents:

- `exec_command` is a `Bash` call run in its `workdir` (from the workspace),
  and running in a folder inside, or above, the user's home, the repository
  or another run is itself a violation (a shared temp folder is listed like
  any temp path); asking to run outside the sandbox (`sandbox_permissions`)
  is a tool the session may not use;
- text typed into a running command (`write_stdin`) is a `Bash` call whose
  folder is unknown;
- `apply_patch` is a `Write` or `Edit` of each file its headers name (a move
  is both files), with the lines it adds as the new text: what was already in
  a file is not read again;
- a code-mode `exec` cell is JavaScript that calls those tools, and it is
  how Codex's current models call every tool: their catalog entry sets
  `tool_mode = "code_mode_only"`, which Codex 0.177 puts before the
  `code_mode` features, so no flag turns it off. The harness reads each cell
  with the TypeScript parser: `tools.<name>(<argument>)` is the call above
  with that argument. An argument built at run time (`` `cat ${f}` ``), and a
  property picked at run time (`cmds[i]`), are listed for a person to read;
  the argument's literal parts are audited (only literal text can fail the
  run, and a folder built at run time is unknown), and the command Codex
  completed for it, matched to the guess with the most literal text, replaces
  them. Any other use of `tools` (destructuring it, passing it on,
  `tools[k]`), `globalThis`, `constructor`, `eval`, `Function`, `import()`,
  `with`, a tool other than those above, and a cell the parser cannot read are
  tools the session may not use, since each hides which tool runs;
- each command and file change Codex completed is merged into the call it
  came from (a declined or failed command fails its call), and a change
  whose text no patch showed is audited on its own;
- `update_plan`, and code mode's `wait` on a running cell, do nothing the
  audit reads; any other tool is one the session may not use.

The rollout is in the session's own `CODEX_HOME`, which the audit mode lets
the session write, so the harness checks it against what Codex printed,
which the session cannot touch: a command, file change, message or completed
turn Codex printed that the rollout lacks is a harness error, and any path
in `CODEX_HOME`, a recursive read of a folder that holds it, or a mention of
`$CODEX_HOME` is a violation. The harness also fails closed on what Codex
prints: an event or item of a type it does not know, events Codex says it
dropped, or a missing rollout is a harness error, not a clean audit; model
activity Codex printed counts as reaching the model, and the tokens used
count whether or not the turn ended.

## Grading

A session ends `finished`, `unfinished` (out of time or budget, or ended
without a result after it reached the model) or `not-started` (it never reached
the model, ran on another model, or was killed by something outside the
harness; tried once more, with the first try kept beside the second). A run that never started says nothing about Lexical and is
in no rate. An unfinished run is a failed run of its cell. A run whose grading
failed is a `harness-error`, also in no rate; `--regrade` grades it again.

A finished workspace is graded with the packages as installed and the app's
configuration (`tsconfig.json`, `vite.config.ts`, `eslint.config.js`,
`package.json`) as the base has it, whatever the session did to them; the
record lists what was put back. Root files a tool would read before or beside
that configuration (a `vite.config.js`, `postcss.config.*`, `.env`) are set
aside while grading runs, and the tools are told which configuration to use.
It must pass every check:

1. **No package added or removed**: `package.json` names the dependencies the
   app had.
2. **Type-checks**: `tsc --noEmit` exits 0.
3. **No node casts or silenced errors** in the files the session wrote: a
   `@ts-ignore` (or `-expect-error`, `-nocheck`) is code that compiles because
   it stopped asking, and a cast that narrows to a node class (`child as
   HeadingNode`, or an array or union of them, as the type checker resolves
   it) asserts a node's type instead of checking it with the package's `$isX`
   guard; a cast that only widens (`[] as TextNode[]`) asserts nothing. Other casts and
   `any` are recorded as evidence: TypeScript sometimes needs a cast where the
   code is right.
4. **The task's own checks**, against the behaviour of the code:
   - a `node` check bundles the modules the task names, with the Lexical
     packages the app installed, and runs `check.mjs` on them under jsdom in a
     process of its own, which sends its result over IPC. The result must name
     exactly the checks the task declares;
   - a `browser` check builds the app, serves it from 127.0.0.1 and runs the
     steps in `check.mjs` in headless Chromium, with every other request
     blocked. An uncaught error on the page fails the run.

Grading builds and runs the code a session wrote, outside any sandbox, with an
environment of its own (a home and temp folder in the grade folder and none of
this shell's variables), and a node check takes its IPC channel before the
app's code loads. That guards against accidents, not against a session written
to attack the harness.

What `@lexical/eslint-plugin` reports is recorded as evidence, never a verdict:
no session is told to lint.

A repo workspace must leave what is installed as it was, then pass its task's
checks, which run the repository's own tools (Vitest, tsc, Flow) on the change.
The tools' programs are the base's, run with the base's configuration
(`vitest.config.mts` and its setup files, the `tsconfig` files, `.flowconfig`);
a root config file the session added that a tool would read first (a
`vitest.config.ts`) is set aside; the session's versions are put back when
grading is done, and the record lists them. What the configuration loads (its
plugins, the packages a test imports) still comes from the workspace's
`node_modules`. A changed dependency in any `package.json`, or a changed
`pnpm-lock.yaml` or `pnpm-workspace.yaml`, fails the run. A check can add hidden files first, such as the original
regression test of a reverted fix or a downstream app that calls the API, and
can run the session's own tests with its change outside `__tests__` undone
(its tests and their helpers stay): a regression test that still passes then
does not guard the fix. Test counts come from Vitest's JSON report, which also
tells a test that failed from a test file that failed outside its tests (it
failed to load, or a `beforeAll` or `afterAll` threw).

## Reading a report

Each cell shows its passes, its rate and the rate's 95% Wilson interval. At the
counts an evaluation can afford the interval is wide: 3 of 3 means somewhere
from 44% to 100%. Intervals that do not overlap mean a real difference;
intervals that overlap do not prove there is none, so compare such cells with a
two-proportion test (Fisher's exact test). With 10 runs a cell, 2 of 10 against
8 of 10 separates by Fisher's test (p = 0.02) though the intervals just
overlap, and 3 of 10 against 7 of 10 does not (p = 0.18).

## Adding a task

A task is the record of a real mistake. None is written in advance: add one when
agents made the mistake in this repository's pull requests or issues, and remove
one that every model passes, since it no longer tells changes apart.
`mistakes.md` lists the recurring mistakes found in a year of pull requests
and issues, each with its public evidence and the task that records it, if
any: the most frequent ones without a task are the next to consider.

```
tasks/app/<id>/
  task.json      what the session is asked and how it is checked
  files/         what the workspace starts with, laid over app/
  reference/     a right answer, laid over the start
  mistake/       the recorded mistake, laid over the start
  check.mjs      the task's own checks

tasks/repo/<id>/
  task.json
  setup.patch    applied to the repository to make the start (optional)
  reference.patch, mistake.patch
  hidden.patch   files the check can add to the workspace (optional); a
                 patch, so the repository's own tests never find them
  check.mjs      (and any other files it reads, such as rename-public-api's
                 hidden-flow-new/ and hidden-flow-old/ downstream Flow apps)
```

A repo task's patches apply to the commit they were written against; when the
repository moves on and one no longer applies, the self-test says so, and the
patches are made again.

`task.json`:

| Field | |
| --- | --- |
| `schemaVersion` | `1` |
| `id` | the folder's name |
| `harness` | `app` or `repo` |
| `title` | one line |
| `records` | the mistake, in one sentence |
| `evidence` | the public pull requests or issues where it was made |
| `prompt` | what the user asks, in a user's words, never naming the mistake |
| `check` | `node` or `browser` (app), `repo` (repo) |
| `expose` | for `node`: what `check.mjs` imports, by name, either a workspace file (`./src/x.ts`) or a package. The check gets the same copy of `lexical` the app runs |
| `checks` | for `node`: the names of the checks `check.mjs` reports, all of them, every time |
| `mistakeFails` | the name of the check the mistake must fail first |

A `node` check's default export is `async function check(modules, {window}) =>
[{name, pass, note?}]`, where `modules` holds what `expose` names and `window`
is jsdom's; a check that renders the app there sets the browser globals the
app's code reads with `installBrowserGlobals(window)` from
`lib/jsdom-globals.mjs`. A `browser` check's default export is `function
steps(page) => [[name, async () => {}]]`, built from `lib/probe-kit.mjs`; the
first step that throws fails the run. A `repo` check's default export is
`async function check(kit) => [{name, pass, note?}]`; `kit` (see `RepoKit` in
`lib/grade-repo.mjs`) lists the changed files and runs commands, Vitest, and
the session's tests without its fix.

`pnpm run eval --self-test --tasks <id>` (with `--harness repo` for a repo task) must pass before the task is used: the
untouched start fails, the reference passes, and the mistake fails first on the
check `mistakeFails` names.
