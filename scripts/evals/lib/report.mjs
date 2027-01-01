/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The report of an evaluation: pass rates per task and model with their 95%
// intervals, what failed and why, and what the sessions cost.

import fs from 'node:fs';
import path from 'node:path';

const Z_95 = 1.959964;

/**
 * The Wilson score interval of a pass rate. Honest at the small counts an
 * evaluation runs: 3 of 3 is not "100%", it is somewhere from 44% to 100%.
 * @param {number} passes
 * @param {number} trials
 * @returns {{rate: number | null, low: number | null, high: number | null}}
 */
export function wilson(passes, trials) {
  if (trials === 0) {
    return {high: null, low: null, rate: null};
  }
  const rate = passes / trials;
  const z2 = Z_95 * Z_95;
  const denominator = 1 + z2 / trials;
  const center = (rate + z2 / (2 * trials)) / denominator;
  const margin =
    (Z_95 *
      Math.sqrt((rate * (1 - rate)) / trials + z2 / (4 * trials * trials))) /
    denominator;
  return {
    high: Math.min(1, center + margin),
    low: Math.max(0, center - margin),
    rate,
  };
}

/**
 * @typedef {object} RunRecord
 * @property {string} task
 * @property {string} model
 * @property {number} rep
 * @property {'finished' | 'unfinished' | 'not-started' | 'harness-error'} state
 * @property {string} [why]
 * @property {boolean} passed
 * @property {string | null} failure
 * @property {number | null} [costUsd]
 * @property {number} [tokens]
 * @property {number | null} [turns]
 * @property {number} [seconds]
 * @property {{violations: {tool: string, path: string}[], warnings: {tool: string, path: string, reason?: string}[], installs: string[], kills: string[], temp: string[], existence?: Record<string, boolean>}} [audit]
 * @property {{checks: {name: string, pass: boolean, note?: string}[]}} [grade]
 */

/**
 * The summary of a set of records. A run that never started says nothing about
 * Lexical and is in no rate; an unfinished run is a failed run of its cell.
 * @param {RunRecord[]} records
 */
export function summarise(records) {
  /** @type {Map<string, RunRecord[]>} */
  const cells = new Map();
  for (const record of records) {
    const key = `${record.task}\u0000${record.model}`;
    cells.set(key, [...(cells.get(key) ?? []), record]);
  }
  const rows = [...cells.entries()]
    .map(([key, runs]) => {
      const [task, model] = key.split('\u0000');
      const counted = runs.filter(
        run => run.state === 'finished' || run.state === 'unfinished',
      );
      const passes = counted.filter(run => run.passed).length;
      /** @type {Record<string, number>} */
      const failures = {};
      for (const run of counted) {
        if (!run.passed) {
          const why = run.failure ?? run.state;
          failures[why] = (failures[why] ?? 0) + 1;
        }
      }
      const costs = runs
        .map(run => run.costUsd)
        .filter(cost => typeof cost === 'number');
      // Runs that used the model but report no cost (Codex prints none),
      // whatever state they ended in (the budget charged a harness error its
      // whole cap too): counted apart, with their tokens.
      const unpriced = runs.filter(run => run.costUsd === null);
      return {
        costUsd: costs.reduce((sum, cost) => sum + cost, 0),
        failures,
        model,
        notStarted: runs.filter(
          run => run.state === 'not-started' || run.state === 'harness-error',
        ).length,
        passes,
        task,
        trials: counted.length,
        unpriced: unpriced.length,
        unpricedTokens: unpriced.reduce(
          (sum, run) => sum + (run.tokens ?? 0),
          0,
        ),
        ...wilson(passes, counted.length),
      };
    })
    .sort((a, b) =>
      a.task === b.task
        ? a.model < b.model
          ? -1
          : 1
        : a.task < b.task
          ? -1
          : 1,
    );
  return {
    costUsd: rows.reduce((sum, row) => sum + row.costUsd, 0),
    rows,
    runs: records.length,
    unpriced: rows.reduce((sum, row) => sum + row.unpriced, 0),
  };
}

/**
 * A cell's cost: the agent's estimate, and the runs that gave none.
 * @param {{costUsd: number, unpriced: number, unpricedTokens: number}} row
 */
function costCell(row) {
  const priced = `$${row.costUsd.toFixed(2)}`;
  if (row.unpriced === 0) {
    return priced;
  }
  const tokens = `${(row.unpricedTokens / 1e6).toFixed(1)}M tokens`;
  return `${row.costUsd > 0 ? `${priced} + ` : ''}${row.unpriced} of unknown cost (${tokens})`;
}

/** @param {number | null} value */
function percent(value) {
  return value === null ? '–' : `${Math.round(value * 100)}%`;
}

/**
 * Writes summary.json and report.md into the run folder and returns the report.
 * @param {string} runDir
 * @param {object} meta what the run was: tasks, models, mode, versions
 * @param {RunRecord[]} records
 */
export function writeReport(runDir, meta, records) {
  const summary = summarise(records);
  fs.writeFileSync(
    path.join(runDir, 'summary.json'),
    `${JSON.stringify({meta, ...summary}, null, 2)}\n`,
  );
  const lines = [
    '# Lexical eval report',
    '',
    '| Task | Model | Passed | Rate (95% interval) | Failed on | Not started | Cost |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...summary.rows.map(
      row =>
        `| ${row.task} | ${row.model} | ${row.passes}/${row.trials} | ${percent(row.rate)} (${percent(row.low)} to ${percent(row.high)}) | ${
          Object.entries(row.failures)
            .map(([why, count]) => `${why} ×${count}`)
            .join('; ') || '–'
        } | ${row.notStarted} | ${costCell(row)} |`,
    ),
    '',
    `${summary.runs} runs, $${summary.costUsd.toFixed(2)} by the agent's own estimate${summary.unpriced > 0 ? `, and ${summary.unpriced} runs of unknown cost` : ''}.`,
    '',
  ];
  const flagged = records.filter(
    record => record.audit !== undefined && record.audit.violations.length > 0,
  );
  if (flagged.length > 0) {
    lines.push('## Integrity', '');
    for (const record of flagged) {
      const violations = record.audit ? record.audit.violations : [];
      lines.push(
        `- ${record.task} · ${record.model} · run ${record.rep}: ${violations
          .slice(0, 3)
          .map(violation => `${violation.tool} ${violation.path}`)
          .join('; ')}`,
      );
    }
    lines.push('');
  }
  const warned = records.filter(
    record => record.audit !== undefined && record.audit.warnings.length > 0,
  );
  if (warned.length > 0) {
    lines.push(
      '## Paths to review',
      '',
      'Paths a session named outside its folders that the audit could not decide on. Read each run whose verdict depends on them.',
      '',
    );
    for (const record of warned) {
      const warnings = record.audit ? record.audit.warnings : [];
      lines.push(
        `- ${record.task} · ${record.model} · run ${record.rep}: ${warnings
          .slice(0, 4)
          .map(
            warning =>
              `${warning.tool} ${warning.path}${warning.reason ? ` (${warning.reason})` : ''}`,
          )
          .join(
            '; ',
          )}${warnings.length > 4 ? `; and ${warnings.length - 4} more` : ''}`,
      );
    }
    lines.push('');
  }
  const installing = records.filter(
    record =>
      record.audit !== undefined && (record.audit.installs ?? []).length > 0,
  );
  if (installing.length > 0) {
    lines.push(
      '## Package installs tried',
      '',
      'npm runs offline in a session, so these failed; a changed package.json fails its run.',
      '',
    );
    for (const record of installing) {
      const installs = record.audit ? (record.audit.installs ?? []) : [];
      lines.push(
        `- ${record.task} · ${record.model} · run ${record.rep}: ${installs
          .slice(0, 3)
          .map(command => `\`${command.slice(0, 80)}\``)
          .join('; ')}`,
      );
    }
    lines.push('');
  }
  const killing = records.filter(
    record =>
      record.audit !== undefined && (record.audit.kills ?? []).length > 0,
  );
  if (killing.length > 0) {
    lines.push(
      '## Processes killed by name',
      '',
      "A session that kills processes by name can stop another session's, or a grade running beside it. Read these runs, and the runs beside them.",
      '',
    );
    for (const record of killing) {
      const kills = record.audit ? (record.audit.kills ?? []) : [];
      lines.push(
        `- ${record.task} · ${record.model} · run ${record.rep}: ${kills
          .slice(0, 2)
          .map(command => `\`${command.slice(0, 80)}\``)
          .join('; ')}`,
      );
    }
    lines.push('');
  }
  const notStarted = records.filter(
    record =>
      record.state === 'not-started' || record.state === 'harness-error',
  );
  if (notStarted.length > 0) {
    lines.push('## Runs that never counted', '');
    for (const record of notStarted) {
      lines.push(
        `- ${record.task} · ${record.model} · run ${record.rep}: ${record.why ?? record.state}`,
      );
    }
    lines.push('');
  }
  const report = lines.join('\n');
  fs.writeFileSync(path.join(runDir, 'report.md'), report);
  return report;
}
