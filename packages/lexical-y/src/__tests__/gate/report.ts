/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// Reading gate run directories: the summary of one run, the run-by-run
// comparison of two runs over the same seeds, and the gate-class cases with
// their reductions. Used by scripts/lexical-y-gate.ts. Node built-ins only,
// so the CLI can import it without the test toolchain.

import * as fs from 'node:fs';
import * as path from 'node:path';

export const GATE = ['storage-loss', 'typed-loss', 'divergence'];
export const ORDER = [
  'fixture-error',
  'storage-loss',
  'duplication',
  'typed-loss',
  'divergence',
  'residual-z',
  'editor-error',
  'invariant-paired',
  'invariant-flat',
  'format-new-lost',
  'format-old-back',
  'warning-contract',
  'held-format',
];

/**
 * The fewest armed runs at which zero triggered faults fails a run: about
 * 60% of armed faults fire, so 20 armed runs with none fired does not
 * happen by chance (0.4^20 < 1e-7). It happens when the fault hooks no
 * longer run: a write path that bypasses Writer#$run or the Cursor
 * primitives.
 */
export const MIN_ARMED_FOR_FAULT_CHECK = 20;

export type Session = {
  seed: number;
  gc: boolean;
  ids: number[];
  mode: string;
  kind: string;
  shape: string;
  fault: string;
  faultTriggered: boolean;
  ops: string[];
  classes: string[];
  primary: string | null;
  refusals: number;
  earlyRelease: boolean;
  rMoved: boolean;
  zUnrelated: boolean;
  warningKinds: string[];
};

const readJsonl = <T>(file: string): T[] =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(l => l.trim())
    .map(l => JSON.parse(l) as T);

const filesOf = (dir: string, prefix: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter(f => f.startsWith(prefix) && f.endsWith('.jsonl'))
        .sort()
        .map(f => path.join(dir, f))
    : [];

export const runKey = (r: {
  seed: number;
  gc: boolean;
  ids: number[];
  mode: string;
}) => `${r.seed}/gc=${r.gc}/ids=${r.ids.join(',')}/${r.mode}`;

export function loadSessions(dir: string): Map<string, Session> {
  const out = new Map<string, Session>();
  for (const f of filesOf(dir, 'sessions-part')) {
    for (const r of readJsonl<Session>(f)) {
      out.set(runKey(r), r);
    }
  }
  return out;
}

export function loadFailures(dir: string): any[] {
  return filesOf(dir, 'failures-part').flatMap(f => readJsonl<any>(f));
}

const count = <K>(m: Map<K, number>, k: K, n = 1) =>
  m.set(k, (m.get(k) ?? 0) + n);
const sortedEntries = (m: Map<string, number>) =>
  Object.fromEntries([...m].sort((a, b) => b[1] - a[1]));

export type Summary = ReturnType<typeof summarize>;

/** The summary of one run directory (summary.json). */
export function summarize(dir: string) {
  const runs = [...loadSessions(dir).values()];
  const seeds = new Set(runs.map(r => r.seed));
  const clsRuns = new Map<string, number>();
  const clsSeeds = new Map<string, Set<number>>();
  const primary = new Map<string, number>();
  const by = {
    fault: new Map<string, Map<string, number>>(),
    kind: new Map<string, Map<string, number>>(),
    mode: new Map<string, Map<string, number>>(),
    shape: new Map<string, Map<string, number>>(),
    structuralOp: new Map<string, Map<string, number>>(),
  };
  const bump = (
    table: Map<string, Map<string, number>>,
    c: string,
    k: string,
  ) => {
    const m = table.get(c) ?? new Map<string, number>();
    table.set(c, m);
    count(m, k);
  };
  const wkRuns = new Map<string, number>();
  const wkSeeds = new Map<string, Set<number>>();
  for (const r of runs) {
    for (const c of r.classes) {
      count(clsRuns, c);
      const s = clsSeeds.get(c) ?? new Set();
      clsSeeds.set(c, s);
      s.add(r.seed);
      bump(by.mode, c, r.mode);
      bump(by.kind, c, r.kind);
      bump(by.shape, c, r.shape);
      bump(
        by.fault,
        c,
        r.faultTriggered
          ? 'triggered'
          : r.fault !== 'none'
            ? 'armed-not-triggered'
            : 'none',
      );
      const struct = r.ops.filter(
        o => !['inside-splice', 'inside-replace', 'ime-steps'].includes(o),
      );
      bump(
        by.structuralOp,
        c,
        r.kind !== 'text-only'
          ? (struct.length ? struct : r.ops)[0]
          : 'text-only',
      );
    }
    count(primary, r.primary ?? 'ok');
    for (const k of r.warningKinds ?? []) {
      count(wkRuns, k);
      const s = wkSeeds.get(k) ?? new Set();
      wkSeeds.set(k, s);
      s.add(r.seed);
    }
  }
  const plain = (t: Map<string, Map<string, number>>) =>
    Object.fromEntries([...t].map(([c, m]) => [c, sortedEntries(m)]));
  return {
    by_fault: plain(by.fault),
    by_kind: plain(by.kind),
    by_mode: plain(by.mode),
    by_shape: plain(by.shape),
    by_structural_op: plain(by.structuralOp),
    class_runs: Object.fromEntries(
      ORDER.filter(c => clsRuns.get(c)).map(c => [c, clsRuns.get(c)!]),
    ),
    class_seeds: Object.fromEntries(
      ORDER.filter(c => clsSeeds.get(c)).map(c => [c, clsSeeds.get(c)!.size]),
    ),
    dir,
    fault_runs_armed: runs.filter(r => r.fault !== 'none').length,
    fault_runs_triggered: runs.filter(r => r.faultTriggered).length,
    info_early_release_runs: runs.filter(r => r.earlyRelease).length,
    info_r_moved_ok_runs: runs.filter(r => r.rMoved && !r.classes.length)
      .length,
    info_r_moved_runs: runs.filter(r => r.rMoved).length,
    ok_runs: runs.filter(r => !r.classes.length).length,
    primary_runs: sortedEntries(primary),
    refusal_runs: runs.filter(r => r.refusals).length,
    residual_z_unrelated_only_runs: runs.filter(r => r.zUnrelated).length,
    residual_z_unrelated_only_seeds: new Set(
      runs.filter(r => r.zUnrelated).map(r => r.seed),
    ).size,
    runs: runs.length,
    runs_with_gate_class: runs.filter(r =>
      r.classes.some(c => GATE.includes(c)),
    ).length,
    seeds: seeds.size,
    warning_kinds_runs: sortedEntries(wkRuns),
    warning_kinds_seeds: Object.fromEntries(
      [...wkSeeds].map(([k, s]) => [k, s.size]),
    ),
  };
}

/** Whether the fault hooks ran: false when enough runs armed a fault and none fired. */
export const faultsRan = (s: Summary) =>
  s.fault_runs_armed < MIN_ARMED_FOR_FAULT_CHECK || s.fault_runs_triggered > 0;

export function formatSummary(s: Summary): string {
  const pad = (x: string | number, n: number) => String(x).padStart(n);
  const lines = [
    `${s.dir}: ${s.seeds} seeds, ${s.runs} runs, ok ${s.ok_runs}, runs with a gate class ${s.runs_with_gate_class}`,
  ];
  for (const c of ORDER) {
    const n = (s.class_runs as Record<string, number>)[c];
    if (n) {
      lines.push(
        `  ${c.padEnd(17)} runs ${pad(n, 7)}  seeds ${pad(
          (s.class_seeds as Record<string, number>)[c],
          6,
        )}  ${GATE.includes(c) ? 'GATE' : ''}`.trimEnd(),
      );
    }
  }
  if ((s.class_runs as Record<string, number>)['residual-z']) {
    lines.push(
      `    residual-z with typing only outside R's line: runs ${s.residual_z_unrelated_only_runs}, seeds ${s.residual_z_unrelated_only_seeds}`,
    );
  }
  for (const [k, v] of Object.entries(s.warning_kinds_runs)) {
    lines.push(
      `    warning-contract kind: ${k}: runs ${v}, seeds ${s.warning_kinds_seeds[k]}`,
    );
  }
  lines.push(
    `  info: early hold release ${s.info_early_release_runs}, R relocated ${s.info_r_moved_runs} (in otherwise-ok runs ${s.info_r_moved_ok_runs})`,
    `  error-path faults armed ${s.fault_runs_armed}, triggered ${s.fault_runs_triggered}; refusal runs ${s.refusal_runs}`,
  );
  if (!faultsRan(s)) {
    lines.push(
      `  FAULTS DID NOT RUN: ${s.fault_runs_armed} runs armed a fault and none fired. The binding's test fault hooks (internal/TestFaults.ts) are no longer reached: error-path testing did not happen.`,
    );
  }
  return lines.join('\n');
}

/** The fields whose change makes a run "changed" between two runs. */
const FIELDS = [
  'classes',
  'warningKinds',
  'refusals',
  'earlyRelease',
  'rMoved',
] as const;

export type Change = {
  key: string;
  verdict: 'worse' | 'better' | 'mixed' | 'neutral';
  newGate: string[];
  fixedGate: string[];
  old: Record<string, unknown>;
  new: Record<string, unknown>;
  ops: string[];
  shape: string;
};

export function compareRuns(oldDir: string, newDir: string) {
  const a = loadSessions(oldDir);
  const b = loadSessions(newDir);
  const common = [...a.keys()].filter(k => b.has(k));
  const changes: Change[] = [];
  const classCounts = (m: Map<string, Session>) => {
    const c = new Map<string, number>();
    for (const k of common) {
      for (const x of m.get(k)!.classes) {
        count(c, x);
      }
    }
    return Object.fromEntries([...c].sort());
  };
  for (const k of common) {
    const x = a.get(k)!;
    const y = b.get(k)!;
    if (
      FIELDS.every(
        f => JSON.stringify(x[f] ?? null) === JSON.stringify(y[f] ?? null),
      )
    ) {
      continue;
    }
    const ca = new Set(x.classes);
    const cb = new Set(y.classes);
    const wa = new Set(x.warningKinds ?? []);
    const wb = new Set(y.warningKinds ?? []);
    const added =
      [...cb].some(c => !ca.has(c)) || [...wb].some(w => !wa.has(w));
    const removed =
      [...ca].some(c => !cb.has(c)) || [...wa].some(w => !wb.has(w));
    changes.push({
      fixedGate: [...ca].filter(c => GATE.includes(c) && !cb.has(c)),
      key: k,
      new: Object.fromEntries(FIELDS.map(f => [f, y[f]])),
      newGate: [...cb].filter(c => GATE.includes(c) && !ca.has(c)),
      old: Object.fromEntries(FIELDS.map(f => [f, x[f]])),
      ops: y.ops,
      shape: y.shape,
      verdict:
        added && !removed
          ? 'worse'
          : removed && !added
            ? 'better'
            : added
              ? 'mixed'
              : 'neutral',
    });
  }
  return {
    changes,
    common: common.length,
    newClasses: classCounts(b),
    newRuns: b.size,
    oldClasses: classCounts(a),
    oldRuns: a.size,
  };
}

export function formatComparison(
  oldDir: string,
  newDir: string,
  c: ReturnType<typeof compareRuns>,
): string {
  const fmt = (o: Record<string, number>) =>
    Object.entries(o)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || 'none';
  const verdicts = new Map<string, number>();
  for (const ch of c.changes) {
    count(verdicts, ch.verdict);
  }
  const lines = [
    `${oldDir} -> ${newDir}`,
    `common runs ${c.common} (old ${c.oldRuns}, new ${c.newRuns})`,
    `  old: ${fmt(c.oldClasses)}`,
    `  new: ${fmt(c.newClasses)}`,
    `changed runs ${c.changes.length} in ${
      new Set(c.changes.map(ch => ch.key.split('/')[0])).size
    } seeds: ${JSON.stringify(Object.fromEntries(verdicts))}`,
  ];
  const trans = new Map<string, string[]>();
  for (const ch of c.changes) {
    for (const g of ch.newGate) {
      trans.set(`new   ${g}`, [...(trans.get(`new   ${g}`) ?? []), ch.key]);
    }
    for (const g of ch.fixedGate) {
      trans.set(`fixed ${g}`, [...(trans.get(`fixed ${g}`) ?? []), ch.key]);
    }
  }
  for (const [t, keys] of [...trans].sort()) {
    const seeds = [...new Set(keys.map(k => Number(k.split('/')[0])))].sort(
      (x, y) => x - y,
    );
    lines.push(
      `  ${t.padEnd(19)} runs ${String(keys.length).padStart(6)} seeds ${String(
        seeds.length,
      ).padStart(5)}  e.g. ${seeds.slice(0, 8).join(', ')}`,
    );
  }
  for (const ch of c.changes.slice(0, 40)) {
    lines.push(
      `  ${ch.verdict.padEnd(7)} ${ch.key.padEnd(34)} ${JSON.stringify(
        ch.old.classes,
      )} -> ${JSON.stringify(ch.new.classes)}  wk ${JSON.stringify(
        ch.old.warningKinds,
      )} -> ${JSON.stringify(ch.new.warningKinds)}  ops ${ch.ops.join('+')}`,
    );
  }
  return lines.join('\n');
}

/** Every run with a gate class, with its evidence and the seed's reduction. */
export function gateCases(dir: string) {
  const failures = loadFailures(dir);
  const reductions = new Map<number, any>();
  for (const e of failures) {
    if (e.reduction) {
      reductions.set(e.seed, e.reduction);
    }
  }
  return failures
    .filter(e => e.classes.some((c: string) => GATE.includes(c)))
    .map(e => {
      const r = reductions.get(e.seed);
      return {
        added: e.added,
        classes: e.classes.filter((c: string) => GATE.includes(c)),
        containerChanges: (e.containerChanges ?? []).slice(0, 3),
        evidence: e.evidence.slice(0, 4),
        fault: e.recipe.fault.point,
        faultTriggered: Boolean(e.faultTriggered),
        key: runKey(e),
        ops: e.recipe.ops.map((o: any) => o.type),
        reduction: r
          ? {
              criterion: r.criterion,
              ops: r.recipe.ops.map((o: any) => o.type),
              recipe: r.recipe,
              shape: r.recipe.shape,
            }
          : null,
        shape: e.recipe.shape,
        target: e.recipe.target,
        warnings: [
          ...new Set(
            e.warnings.map((w: any) => String(w.code).split('/').pop()),
          ),
        ].sort(),
      };
    })
    .sort(
      (x, y) =>
        x.classes.join().localeCompare(y.classes.join()) ||
        Number(x.key.split('/')[0]) - Number(y.key.split('/')[0]) ||
        x.key.localeCompare(y.key),
    );
}

// ---------------------------------------------------------------------------
// The no-hold family: histories compared by final state.

const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0)),
        )
      : x,
  );

export function loadHistories(dir: string): Map<string, any> {
  const out = new Map<string, any>();
  for (const f of filesOf(dir, 'histories-')) {
    for (const r of readJsonl<any>(f)) {
      out.set(`${r.cell ?? r.seed}/gc=${r.gc}`, r);
    }
  }
  return out;
}

export function summarizeNoHold(dir: string) {
  const h = [...loadHistories(dir).values()];
  return {
    crashes: h.filter(r => 'crash' in r).length,
    dir,
    editorErrors: h.filter(r => r.errors?.length).length,
    histories: h.length,
    nonConverged: h.filter(
      r => r.views && new Set(r.views.map(canonical)).size > 1,
    ).length,
  };
}

export function formatNoHoldSummary(s: ReturnType<typeof summarizeNoHold>) {
  return `${s.dir}: ${s.histories} histories; crashes ${s.crashes}; non-converged ${s.nonConverged}; editor errors ${s.editorErrors}`;
}

export function compareNoHold(oldDir: string, newDir: string) {
  const a = loadHistories(oldDir);
  const b = loadHistories(newDir);
  const keys = [...a.keys()].filter(k => b.has(k));
  const differ: string[] = [];
  const byVariant = new Map<string, number>();
  const crashes = new Map<string, number>();
  const nonConverged = {new: 0, old: 0};
  const editorErrors = {new: 0, old: 0};
  for (const k of keys) {
    const ra = a.get(k);
    const rb = b.get(k);
    if ('crash' in ra || 'crash' in rb) {
      count(
        crashes,
        ('crash' in ra ? 'old' : '') + ('crash' in rb ? 'new' : ''),
      );
      continue;
    }
    for (const [tag, r] of [
      ['old', ra],
      ['new', rb],
    ] as const) {
      if (new Set(r.views.map(canonical)).size > 1) {
        nonConverged[tag]++;
      }
      if (r.errors.length) {
        editorErrors[tag]++;
      }
    }
    if (
      canonical(ra.views) !== canonical(rb.views) ||
      canonical(ra.ops) !== canonical(rb.ops)
    ) {
      differ.push(k);
      count(byVariant, ra.variant ?? ra.cell);
    }
  }
  return {
    byVariant: Object.fromEntries(byVariant),
    common: keys.length,
    crashes: Object.fromEntries(crashes),
    differ,
    editorErrors,
    newHistories: b.size,
    nonConverged,
    oldHistories: a.size,
  };
}

export function formatNoHoldComparison(
  oldDir: string,
  newDir: string,
  c: ReturnType<typeof compareNoHold>,
) {
  return [
    `${oldDir} -> ${newDir}`,
    `common histories ${c.common} (old ${c.oldHistories}, new ${c.newHistories}); final state differs in ${
      c.differ.length
    } ${JSON.stringify(c.byVariant)}; crashes ${JSON.stringify(
      c.crashes,
    )}; non-converged old/new ${c.nonConverged.old}/${
      c.nonConverged.new
    }; editor errors old/new ${c.editorErrors.old}/${c.editorErrors.new}`,
    ...(c.differ.length ? [`  first: ${c.differ.slice(0, 8).join(', ')}`] : []),
  ].join('\n');
}

/** Whether a run directory holds the no-hold family's records. */
export const isNoHoldRun = (dir: string) =>
  filesOf(dir, 'histories-').length > 0;

// ---------------------------------------------------------------------------
// Readable detail records (replay).

export function formatDetail(e: any): string {
  const lg: Record<string, string> = e.legend ?? {};
  const readable = (s: string) =>
    [...s]
      .map(
        ch =>
          lg[ch] ??
          (ch.codePointAt(0)! >= 0xe000 && ch.codePointAt(0)! < 0xf8ff
            ? `<${ch.codePointAt(0)!.toString(16)}>`
            : ch),
      )
      .join('');
  const r = e.recipe;
  const lines = [
    '='.repeat(100),
    `seed=${e.seed} gc=${e.gc} ids=${e.ids} mode=${e.mode}  classes=${JSON.stringify(e.classes)}`,
    `  shape=${r.shape} depth=${r.depth} slotDepth=${r.slotDepth} extras=${r.extras} base=${r.base} target=${r.target} rAt=${r.rAt} fault=${JSON.stringify(r.fault)} undoAfterEnd=${r.undoAfterEnd}`,
    `  ops=${JSON.stringify(r.ops.map((o: any) => [o.type, o.at, o.root]))}`,
    `  applied=${JSON.stringify(e.applied.map((a: any) => [a.type, a.applied]))} faultTriggered=${JSON.stringify(e.faultTriggered)} writerRuns=${e.writerRuns}`,
    `  warnings=${JSON.stringify(e.warnings)} errors=${JSON.stringify(e.errors)} setupError=${e.setupError} error=${e.error}`,
    `  trace=${JSON.stringify(e.trace)}`,
  ];
  for (const ev of e.events ?? []) {
    lines.push(
      `  event ${ev.type.padEnd(18)} ${ev.kind.padEnd(9)} ` +
        Object.entries(ev.d as Record<string, number>)
          .map(([k, v]) => `${readable(k)}${v > 0 ? '+' : ''}${v}`)
          .join(' '),
    );
  }
  for (const ph of e.phaseChars ?? []) {
    if (ph.peers) {
      lines.push(
        `  ${ph.phase.padEnd(16)} ` +
          ph.peers.map((p: string[]) => p.join(' | ')).join(' || '),
      );
    }
  }
  lines.push(
    '  final: ' +
      (e.readable ?? []).map((p: string[]) => p.join(' | ')).join(' || '),
  );
  for (const ev of e.evidence) {
    lines.push('  > ' + ev);
  }
  return lines.join('\n');
}
