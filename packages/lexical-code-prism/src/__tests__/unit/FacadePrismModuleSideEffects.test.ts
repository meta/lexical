/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import type {Plugin} from 'rollup';

import commonjs from '@rollup/plugin-commonjs';
import nodeResolve from '@rollup/plugin-node-resolve';
import {fileURLToPath} from 'node:url';
import * as vm from 'node:vm';
import {rollup} from 'rollup';
import * as ts from 'typescript';
import {describe, expect, test} from 'vitest';

const FACADE_PATH = fileURLToPath(
  new URL('../../FacadePrism.ts', import.meta.url),
);

// FacadePrism only uses these four value imports from its Lexical
// dependencies, and only inside functions, so the bundle can stand in tiny
// stubs for them. The stubs never run; they only let Rollup resolve the
// facade without bundling all of Lexical.
const STUBS: Record<string, string> = {
  '@lexical/code-core': `export const $createCodeHighlightNode = () => null;`,
  lexical: [
    `export const $createLineBreakNode = () => null;`,
    `export const $createTabNode = () => null;`,
    `export const tokenizeRawText = () => null;`,
  ].join('\n'),
};

function stubPlugin(): Plugin {
  return {
    load(id: string) {
      return id.startsWith('\0stub:')
        ? STUBS[id.slice('\0stub:'.length)]
        : null;
    },
    name: 'lexical-stubs',
    resolveId(id: string) {
      return id in STUBS ? `\0stub:${id}` : null;
    },
  };
}

function stripTypesPlugin(): Plugin {
  return {
    name: 'strip-types',
    transform(code: string, id: string) {
      if (!id.endsWith('.ts')) {
        return null;
      }
      return ts.transpileModule(code, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2020,
        },
        fileName: id,
      }).outputText;
    },
  };
}

// Bundle the real FacadePrism and read the Prism export out of the finished
// bundle. The language components read the bare `Prism` global, which
// Rollup reports as unresolved; that is expected, so warnings are silenced
// here.
async function bundleFacade(
  treeshake: {moduleSideEffects: boolean} | boolean,
): Promise<unknown> {
  const build = await rollup({
    input: FACADE_PATH,
    onwarn: () => {},
    plugins: [stubPlugin(), stripTypesPlugin(), nodeResolve(), commonjs()],
    treeshake,
  });
  const {output} = await build.generate({format: 'cjs'});
  const moduleExports: Record<string, unknown> = {};
  const sandbox: Record<string, unknown> = {
    exports: moduleExports,
    module: {exports: moduleExports},
  };
  // The Prism core sets `window.Prism` when it runs, so the sandbox's window
  // is the sandbox itself, as in a browser — the facade then reads the core
  // through that global.
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(output[0].code, sandbox);
  return moduleExports.Prism;
}

type PrismShape = {
  languages?: Record<string, unknown>;
};

async function bundledPrism(
  treeshake: {moduleSideEffects: boolean} | boolean,
): Promise<PrismShape | null | undefined> {
  return (await bundleFacade(treeshake)) as PrismShape | null | undefined;
}

describe('FacadePrism with moduleSideEffects: false (#9857)', () => {
  test('keeps the Prism core and its language grammars', async () => {
    const Prism = await bundledPrism({moduleSideEffects: false});
    expect(Prism).toBeDefined();
    // Only the grammars built into prism.js itself survive this layout:
    // the component languages are side-effect-only imports too, so the
    // bundler drops them, and an app that sets moduleSideEffects: false
    // has to exempt prismjs to get them back.
    expect(Prism?.languages?.clike).toBeDefined();
    expect(Prism?.languages?.javascript).toBeDefined();
    expect(Prism?.languages?.markup).toBeDefined();
  });
});

describe('FacadePrism with default tree-shaking (#9857)', () => {
  test('keeps the component language grammars', async () => {
    const Prism = await bundledPrism(true);
    expect(Prism).toBeDefined();
    // A component grammar proves the side-effect-only component imports
    // survive a normal production bundle.
    expect(Prism?.languages?.python).toBeDefined();
    expect(Prism?.languages?.diff).toBeDefined();
  });
});
