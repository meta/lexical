/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The generated-history gate of @lexical/y (src/__tests__/gate/README.md):
// the repository's Vitest configuration with one project, the gate. Not part
// of any default run: it is used only where this file is named with
// --config, which the gate's CLI (`pnpm run test-y-gate`) does for each of
// its worker processes.
import base from '../../vitest.config.mts';

type Project = {
  test: {name: string; setupFiles: string[]} & Record<string, unknown>;
} & Record<string, unknown>;

const config = base as unknown as {
  test: {projects: Project[]} & Record<string, unknown>;
};
const unit = config.test.projects.find(p => p.test.name === 'unit');
if (!unit) {
  throw Error('vitest.config.mts has no unit project');
}

config.test.projects = [
  {
    ...unit,
    test: {
      ...unit.test,
      environment: 'jsdom',
      exclude: [],
      include: ['packages/lexical-y/src/__tests__/gate/Gate.test.ts'],
      name: 'lexical-y-gate',
      // One process per part: the CLI starts the parts, each with one file.
      pool: 'forks',
      testTimeout: 3_600_000,
    },
  },
];

export default base;
