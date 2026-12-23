/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {Application} from 'typedoc';
import {expect, test} from 'vitest';

import {
  GROUPS,
  load,
} from '../../../packages/lexical-website/src/plugins/lexical-typedoc-plugin-api-groups/index.mjs';

// TypeDoc reads all of `lexical`, which can take over 5 seconds.
test(
  'every lexical export has one topic group',
  {timeout: 60_000},
  async () => {
    const app = await Application.bootstrap({
      entryPoints: [
        'packages/lexical/src/index.ts',
        'packages/lexical-extension/src/DecoratorTextExtension.ts',
      ],
      excludeInternal: true,
      logLevel: 'Error',
      name: 'fixture',
      skipErrorChecking: true,
      tsconfig: 'tsconfig.build.json',
    });
    load(app);
    // Throws if an export has no group, or a listed name is no longer exported.
    const project = await app.convert();
    const [lexical, extension] = ['lexical', 'lexical-extension'].map(name =>
      project!.children!.find(child => child.name.startsWith(`${name}/`))!,
    );
    const {children = [], groups = []} = lexical;
    expect(groups.map(group => group.title)).toEqual(
      GROUPS.map(group => group.title),
    );
    expect(groups.every(group => group.children.length > 0)).toBe(true);
    expect(groups.flatMap(group => group.children)).toHaveLength(
      children.length,
    );
    // DecoratorTextNode has no comment, so TypeDoc copies one from `lexical`.
    expect(extension.groups!.map(group => group.title)).toEqual([
      'Classes',
      'Type Aliases',
      'Variables',
      'Functions',
    ]);
  },
);
