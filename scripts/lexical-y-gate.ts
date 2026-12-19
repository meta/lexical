/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The generated-history gate of @lexical/y
// (packages/lexical-y/src/__tests__/gate/README.md).
//
//   pnpm run test-y-gate run --family gate --seeds 0:20000 --workers 16 --out <dir>
//   pnpm run test-y-gate compare <base-dir> <head-dir>
//   pnpm run test-y-gate summary <dir>
//   pnpm run test-y-gate cases <dir>
//   pnpm run test-y-gate replay --seed 849 [--config 'gc=false ids=1,2,3 mode=local']
//
// `run` splits the seed range over worker processes, each running the
// gate's Vitest project (packages/lexical-y/vitest.gate.config.mts) on its
// part, then writes summary.json and summary.txt into the run directory.
// It exits 1 when a run has a gate class or the error-path faults did not
// fire (for the no-hold family: a crash, a history whose peers differ, or
// an editor error), and 3 when a worker failed. `compare` exits 1 when a run gains a
// gate class (with --strict, when any run changed).

import {execFileSync, spawn} from 'node:child_process';
import * as fs from 'node:fs';
import {createRequire} from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {
  compareNoHold,
  compareRuns,
  faultsRan,
  formatComparison,
  formatDetail,
  formatNoHoldComparison,
  formatNoHoldSummary,
  formatSummary,
  GATE,
  gateCases,
  isNoHoldRun,
  summarize,
  summarizeNoHold,
} from '../packages/lexical-y/src/__tests__/gate/report.ts';

const print = (text: string) => process.stdout.write(text + '\n');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = 'packages/lexical-y/vitest.gate.config.mts';
const FAMILIES = ['gate', 'keptformat', 'nodestate', 'reuse', 'nohold'];

function usage(message?: string): never {
  if (message) {
    console.error(`error: ${message}\n`);
  }
  console.error(
    [
      'usage: pnpm run test-y-gate <command> [options]',
      '',
      '  run      --family <gate|keptformat|nodestate|reuse|nohold> --seeds <start>:<count>',
      '           [--workers N] [--out DIR] [--invariant 1|flat] [--no-shrink] [--detail]',
      '           [--config NAME] [--recipe FILE] [--seed-list A,B,C] [--verify]',
      '           [--selftest dup|loss|typed|r-dup|r-loss|diverge] [--relax-hold] [--no-compose] [--n5]',
      '  summary  DIR',
      '  compare  BASE_DIR HEAD_DIR [--strict]',
      '  cases    DIR',
      '  replay   --seed N [--family F] [--config NAME] [--recipe FILE] [--invariant 1|flat]',
    ].join('\n'),
  );
  process.exit(2);
}

const git = (...args: string[]) => {
  try {
    return execFileSync('git', args, {cwd: ROOT, encoding: 'utf8'}).trim();
  } catch {
    return '';
  }
};

function vitestBin(): string {
  const require = createRequire(path.join(ROOT, 'package.json'));
  return path.join(
    path.dirname(require.resolve('vitest/package.json')),
    'vitest.mjs',
  );
}

function runPart(
  env: NodeJS.ProcessEnv,
  log: string,
  extra: string[] = [],
): Promise<number> {
  return new Promise(resolve => {
    const out = fs.openSync(log, 'w');
    const child = spawn(
      process.execPath,
      [vitestBin(), 'run', '--config', CONFIG, '--reporter=dot', ...extra],
      {cwd: ROOT, env, stdio: ['ignore', out, out]},
    );
    child.on('close', code => {
      fs.closeSync(out);
      resolve(code ?? 1);
    });
  });
}

function parseSeeds(spec: string): {start: number; count: number} {
  const m = /^(\d+):(\d+)$/.exec(spec);
  if (!m) {
    usage(`--seeds takes <start>:<count>, got '${spec}'`);
  }
  return {count: Number(m[2]), start: Number(m[1])};
}

const commonOptions = {
  config: {type: 'string'},
  detail: {type: 'boolean'},
  family: {type: 'string'},
  invariant: {type: 'string'},
  n5: {type: 'boolean'},
  'no-compose': {type: 'boolean'},
  'no-shrink': {type: 'boolean'},
  out: {type: 'string'},
  recipe: {type: 'string'},
  'relax-hold': {type: 'boolean'},
  seed: {type: 'string'},
  'seed-list': {type: 'string'},
  seeds: {type: 'string'},
  selftest: {type: 'string'},
  strict: {type: 'boolean'},
  verify: {type: 'boolean'},
  workers: {type: 'string'},
} as const;

function gateEnv(values: Record<string, unknown>): NodeJS.ProcessEnv {
  const family = String(values.family ?? 'gate');
  if (!FAMILIES.includes(family)) {
    usage(`--family must be one of ${FAMILIES.join(', ')}`);
  }
  if (
    values.invariant !== undefined &&
    values.invariant !== '1' &&
    values.invariant !== 'flat'
  ) {
    usage('--invariant takes 1 or flat');
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GATE_CONFIG: (values.config as string) ?? '',
    GATE_DETAIL: values.detail ? '1' : '',
    GATE_FAMILY: family,
    GATE_INVARIANT: (values.invariant as string) ?? '',
    GATE_N5: values.n5 ? '1' : '',
    GATE_NO_COMPOSE: values['no-compose'] ? '1' : '',
    GATE_RECIPE: values.recipe ? path.resolve(values.recipe as string) : '',
    GATE_RELAX_HOLD: values['relax-hold'] ? '1' : '',
    GATE_SELFTEST: (values.selftest as string) ?? '',
    GATE_SHRINK: values['no-shrink'] ? '0' : '1',
    GATE_TREE: git('rev-parse', 'HEAD'),
    GATE_VERIFY: values.verify ? '1' : '',
  };
  return env;
}

async function run(values: Record<string, unknown>) {
  const family = String(values.family ?? 'gate');
  const seedList = values['seed-list'] as string | undefined;
  if (!values.seeds && !seedList) {
    usage('run needs --seeds <start>:<count> or --seed-list');
  }
  const {start, count} = values.seeds
    ? parseSeeds(values.seeds as string)
    : {count: seedList!.split(',').length, start: 0};
  const head = git('rev-parse', '--short=9', 'HEAD') || 'tree';
  const out = path.resolve(
    (values.out as string) ??
      path.join(ROOT, '.lexical-y-gate', `${family}-${head}-${start}-${count}`),
  );
  if (fs.existsSync(out) && fs.readdirSync(out).length) {
    usage(`refusing to overwrite ${out}`);
  }
  fs.mkdirSync(out, {recursive: true});
  const workers = Number(
    values.workers ?? Math.max(1, Math.min(os.availableParallelism(), 16)),
  );
  if (!Number.isSafeInteger(workers) || workers < 1) {
    usage('--workers takes a positive integer');
  }
  const parts = Math.max(1, Math.min(workers, count));
  const status = git('status', '--porcelain');
  fs.writeFileSync(
    path.join(out, 'tree.txt'),
    `${git('rev-parse', 'HEAD')}\n${status ? status + '\n' : ''}`,
  );
  fs.writeFileSync(
    path.join(out, 'run.json'),
    JSON.stringify({
      count,
      family,
      invariant: values.invariant ?? '',
      parts,
      seedList: seedList ?? null,
      start,
      started: new Date().toISOString(),
      tree: git('rev-parse', 'HEAD'),
    }) + '\n',
  );
  const base = gateEnv(values);
  const began = Date.now();
  const codes = await Promise.all(
    Array.from({length: parts}, (_, part) =>
      runPart(
        {
          ...base,
          GATE_OUT: out,
          GATE_PART: String(part),
          GATE_PARTS: String(parts),
          GATE_SEEDS: seedList ?? '',
          GATE_SEED_COUNT: String(count),
          GATE_SEED_START: String(start),
        },
        path.join(out, `vitest-part${part}.log`),
      ),
    ),
  );
  const seconds = Math.round((Date.now() - began) / 1000);
  const failedParts = codes.flatMap((c, i) => (c === 0 ? [] : [i]));
  let failed = false;
  let text: string;
  if (family === 'nohold') {
    const s = summarizeNoHold(out);
    fs.writeFileSync(
      path.join(out, 'summary.json'),
      JSON.stringify(s, null, 1),
    );
    text = formatNoHoldSummary(s);
    failed ||= noHoldFailed(s);
  } else {
    const s = summarize(out);
    fs.writeFileSync(
      path.join(out, 'summary.json'),
      JSON.stringify(s, null, 1),
    );
    text = formatSummary(s);
    failed ||= s.runs_with_gate_class > 0 || !faultsRan(s);
  }
  text += `\n${parts} workers, ${seconds} s; vitest exit ${
    failedParts.length
      ? `failed in parts ${failedParts.join(', ')} (see vitest-part<N>.log)`
      : '0'
  }`;
  fs.writeFileSync(path.join(out, 'summary.txt'), text + '\n');
  print(text);
  // 3: a worker failed (its records are incomplete); 1: the gate failed.
  process.exit(failedParts.length ? 3 : failed ? 1 : 0);
}

/** The no-hold family's own verdict: a crash, a history whose peers differ, or an editor error. */
const noHoldFailed = (s: ReturnType<typeof summarizeNoHold>) =>
  s.crashes > 0 || s.nonConverged > 0 || s.editorErrors > 0;

function summary(dir: string) {
  if (isNoHoldRun(dir)) {
    const s = summarizeNoHold(dir);
    print(formatNoHoldSummary(s));
    process.exit(noHoldFailed(s) ? 1 : 0);
  }
  const s = summarize(dir);
  print(formatSummary(s));
  process.exit(s.runs_with_gate_class > 0 || !faultsRan(s) ? 1 : 0);
}

function compare(oldDir: string, newDir: string, strict: boolean) {
  if (isNoHoldRun(oldDir) || isNoHoldRun(newDir)) {
    const c = compareNoHold(oldDir, newDir);
    print(formatNoHoldComparison(oldDir, newDir, c));
    const worse =
      c.nonConverged.new > c.nonConverged.old ||
      c.editorErrors.new > c.editorErrors.old ||
      Object.keys(c.crashes).some(k => k.includes('new'));
    process.exit(worse || (strict && c.differ.length > 0) ? 1 : 0);
  }
  const c = compareRuns(oldDir, newDir);
  const file = path.join(
    newDir,
    `changed-vs-${path.basename(path.resolve(oldDir))}.jsonl`,
  );
  fs.writeFileSync(file, c.changes.map(x => JSON.stringify(x) + '\n').join(''));
  print(formatComparison(oldDir, newDir, c));
  print(`changed runs: ${file}`);
  const newGate = c.changes.some(x => x.newGate.length > 0);
  process.exit(newGate || (strict && c.changes.length > 0) ? 1 : 0);
}

function cases(dir: string) {
  const rows = gateCases(dir);
  const file = path.join(dir, 'gate-cases.jsonl');
  fs.writeFileSync(file, rows.map(x => JSON.stringify(x) + '\n').join(''));
  print(
    `${rows.length} gate-class runs (${GATE.join(', ')}) in ${
      new Set(rows.map(x => x.key.split('/')[0])).size
    } seeds -> ${file}`,
  );
  const groups = new Map<string, string[]>();
  for (const x of rows) {
    const k = [
      x.classes[0],
      (x.reduction ? x.reduction.ops : ['unreduced', ...x.ops]).join('+'),
      x.reduction ? x.reduction.shape : x.shape,
    ].join('  ');
    groups.set(k, [...(groups.get(k) ?? []), x.key]);
  }
  for (const [k, keys] of [...groups].sort(
    (p, q) => q[1].length - p[1].length,
  )) {
    print(
      `  ${String(keys.length).padStart(5)} ${k}  e.g. ${keys.slice(0, 3).join(', ')}`,
    );
  }
}

async function replay(values: Record<string, unknown>) {
  if (!values.seed) {
    usage('replay needs --seed');
  }
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lexical-y-gate-replay-'));
  const code = await runPart(
    {
      ...gateEnv(values),
      GATE_DETAIL: '1',
      GATE_OUT: out,
      GATE_PART: '0',
      GATE_PARTS: '1',
      GATE_SEED_COUNT: '1',
      GATE_SEED_START: String(values.seed),
      GATE_SHRINK: '0',
    },
    path.join(out, 'vitest.log'),
  );
  const detail = path.join(out, 'detail-part0.jsonl');
  if (!fs.existsSync(detail)) {
    console.error(`no record (vitest exit ${code}): see ${out}/vitest.log`);
    process.exit(1);
  }
  for (const line of fs.readFileSync(detail, 'utf8').split('\n')) {
    if (line.trim()) {
      print(formatDetail(JSON.parse(line)));
    }
  }
  print(`record: ${detail}`);
}

const [command, ...rest] = process.argv.slice(2);
const {values, positionals} = parseArgs({
  allowPositionals: true,
  args: rest,
  options: commonOptions,
});
switch (command) {
  case 'run':
    await run(values);
    break;
  case 'summary':
    if (positionals.length !== 1) {
      usage('summary takes one run directory');
    }
    summary(positionals[0]);
    break;
  case 'compare':
    if (positionals.length !== 2) {
      usage('compare takes two run directories');
    }
    compare(positionals[0], positionals[1], Boolean(values.strict));
    break;
  case 'cases':
    if (positionals.length !== 1) {
      usage('cases takes one run directory');
    }
    cases(positionals[0]);
    break;
  case 'replay':
    await replay(values);
    break;
  default:
    usage(command ? `unknown command '${command}'` : undefined);
}
