/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Bundle worker.mjs the way wrangler does for a Worker with the
// nodejs_compat flag: resolve packages with the workerd, worker and browser
// conditions and main fields, and leave Node.js built-ins to the runtime.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import {builtinModules} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(dir, 'out');
fs.rmSync(outDir, {force: true, recursive: true});

await esbuild.build({
  bundle: true,
  conditions: ['workerd', 'worker', 'browser'],
  entryPoints: [path.join(dir, 'worker.mjs')],
  external: [...builtinModules, 'node:*'],
  format: 'esm',
  logLevel: 'warning',
  mainFields: ['browser', 'module', 'main'],
  outfile: path.join(outDir, 'worker.js'),
  platform: 'neutral',
  target: 'es2022',
});
