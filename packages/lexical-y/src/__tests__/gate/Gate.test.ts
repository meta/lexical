/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// The generated-history gate of @lexical/y: one test per seed, all eight
// configurations of a seed in one test. Not part of any default run: it
// loads only through packages/lexical-y/vitest.gate.config.mts. Run it with
// the CLI (`pnpm run test-y-gate`), which splits the seed range over
// worker processes and summarizes the records; see README.md.

import * as fs from 'node:fs';
import {expect, test} from 'vitest';

import {readGateEnv, seedsOfPart} from './env';
import {GATE_CLASSES} from './oracle';
import {configName, CONFIGS, type Recipe, recipe} from './recipe';
import {minimize, runSession} from './session';

const env = readGateEnv();
const seeds = seedsOfPart(env);
fs.mkdirSync(env.out, {recursive: true});

if (env.family === 'nohold') {
  const {registerNoHold} = await import('./nohold');
  registerNoHold(env, seeds);
} else if (!seeds.length) {
  test.skip(`part ${env.part} empty`, () => {});
} else {
  for (const seed of seeds) {
    test(`seed=${seed}`, async () => {
      const input: Recipe = env.recipeFile
        ? JSON.parse(fs.readFileSync(env.recipeFile, 'utf8'))
        : recipe(seed, env.session.family, env.n5);
      let reduced = false;
      for (const cfg of CONFIGS) {
        if (env.config && configName(cfg) !== env.config) {
          continue;
        }
        const result = await runSession(input, cfg, env.detail, env.session);
        const brief = {
          seed,
          ...cfg,
          added: result.added,
          addedNear: result.addedNear,
          applied: result.applied.map((x: any) =>
            x.applied ? x.type : 'skipped:' + x.type,
          ),
          bChange: input.bChange,
          bTone: input.bTone,
          classes: result.classes,
          containerChanged: result.containerChanges.length > 0,
          earlyRelease: result.earlyRelease,
          fault: input.fault.point,
          faultTriggered: !!result.faultTriggered,
          kind: input.kind,
          noHold: result.noHold,
          ops: input.ops.map(o => o.type),
          primary: result.primary,
          rMoved: result.rMoved,
          refusals: result.refusals,
          shape: input.shape,
          target: input.target,
          warningKinds: [...new Set(result.warningKinds)],
          zUnrelated: result.zUnrelated,
        };
        fs.appendFileSync(
          `${env.out}/sessions-part${env.part}.jsonl`,
          JSON.stringify(brief) + '\n',
        );
        if (!result.ok || env.detail) {
          const entry: any = {
            label: env.tree,
            seed,
            ...cfg,
            recipe: input,
            ...result,
          };
          if (
            !result.ok &&
            env.shrink &&
            !reduced &&
            result.primary !== 'fixture-error'
          ) {
            reduced = true;
            entry.reduction = await minimize(input, cfg, result, env.session);
          }
          fs.appendFileSync(
            `${env.out}/${env.detail ? 'detail' : 'failures'}-part${
              env.part
            }.jsonl`,
            JSON.stringify(entry) + '\n',
          );
        }
        if (env.verify) {
          expect(
            result.classes.filter((c: string) => GATE_CLASSES.includes(c)),
          ).toEqual([]);
        }
      }
    }, 600_000);
  }
}
