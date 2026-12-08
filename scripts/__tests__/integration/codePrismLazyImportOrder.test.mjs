/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @ts-check
import {transformSync} from '@babel/core';
import lazyPlugin from '@babel/plugin-transform-modules-commonjs';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, test} from 'vitest';

import {packagesManager} from '../../shared/packagesManager.mjs';

/**
 * The published build of @lexical/code-prism: the absolute paths of the
 * files its `production` (and, when a release build produced one,
 * `development`) import condition resolves to.
 *
 * @returns {Array<string>}
 */
function codePrismDistFiles() {
  /** @type {Array<string>} */
  const files = [];
  for (const pkg of packagesManager.getPublicPackages()) {
    if (pkg.getNpmName() !== '@lexical/code-prism') {
      continue;
    }
    for (const [, exports] of pkg.getNormalizedNpmModuleExportEntries()) {
      for (const file of [exports.production, exports.development]) {
        if (typeof file === 'string' && fs.existsSync(pkg.resolve(file))) {
          files.push(pkg.resolve(file));
        }
      }
    }
  }
  return files;
}

// The published build must keep the bare `import 'prismjs'` ahead of the
// component imports (#9877): loaders that defer named requires until first
// use (Metro `inlineRequires`, Babel `lazy`) evaluate the components before
// the core without it, and the components throw `Prism is not defined`.
// Unit tests cannot see this — Vitest evaluates imports eagerly — so load
// the built dist through Babel `lazy` and check it loads with every
// language the facade imports.
describe('@lexical/code-prism built dist loads under Babel lazy (#9877)', () => {
  const files = codePrismDistFiles();

  test('a built dist exists', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    test(`${path.relative(process.cwd(), file)}`, () => {
      const esm = fs.readFileSync(file, 'utf8');
      const {code: cjs} = transformSync(esm, {
        configFile: false,
        plugins: [[lazyPlugin, {lazy: true}]],
      });
      if (typeof cjs !== 'string') {
        throw new Error('Babel transform produced no output');
      }
      // Write the transformed module next to the dist so its `prismjs`
      // imports resolve from the package, then load it in a child process
      // so the global Prism it sets stays out of this test process.
      const tmpFile = `${file}.lazy.cjs`;
      fs.writeFileSync(tmpFile, cjs);
      try {
        const runner = `
          globalThis.window = globalThis;
          const m = require(${JSON.stringify(tmpFile)});
          // Prism itself is not exported from the package index: read it
          // through the public helpers instead.
          const langs = m.getCodeLanguages();
          for (const lang of ['clike', 'javascript', 'markup', 'python', 'go', 'typescript', 'diff']) {
            if (!m.isCodeLanguageLoaded(lang)) {
              throw new Error('missing language: ' + lang);
            }
          }
          console.log('OK ' + langs.length + ' ' + langs.join(','));
        `;
        const res = spawnSync(process.execPath, ['-e', runner], {
          encoding: 'utf8',
        });
        expect(res.status, res.stderr || res.stdout).toBe(0);
        expect(res.stdout).toMatch(/^OK /);
      } finally {
        fs.unlinkSync(tmpFile);
      }
    });
  }
});

// The www build (node scripts/build.mjs --www) writes CommonJS into the
// same dist/ files, so this block only runs when a www build is present:
// the npm ESM dist has no `require('prismjs')` to check. Run
// `pnpm run build-www` first. The www output cannot be loaded in plain
// Node (its requires use www module names such as 'prism-clike'), so this
// checks the require order statically: the bare require first, the
// namespace require after the component requires.
describe.skipIf(
  codePrismDistFiles().every(file => {
    const src = fs.readFileSync(file, 'utf8');
    return !/require\(\s*['"]prismjs['"]\s*\)/.test(src);
  }),
)(
  '@lexical/code-prism www dist keeps the bare prismjs require first (#9877)',
  () => {
    const files = codePrismDistFiles().filter(file => {
      const src = fs.readFileSync(file, 'utf8');
      return /require\(\s*['"]prismjs['"]\s*\)/.test(src);
    });

    test('a www build exists', () => {
      expect(files.length).toBeGreaterThan(0);
    });

    for (const file of files) {
      test(`${path.relative(process.cwd(), file)}`, () => {
        const src = fs.readFileSync(file, 'utf8');
        const prismRequires = [
          ...src.matchAll(/require\(\s*['"]prismjs['"]\s*\)/g),
        ].map(match => match.index);
        const clikeRequire = src.search(/require\(\s*['"]prism-clike['"]\s*\)/);
        expect(clikeRequire).toBeGreaterThan(-1);
        expect(prismRequires.length).toBeGreaterThanOrEqual(2);
        // The bare require loads the core before the components extend it.
        expect(prismRequires[0]).toBeLessThan(clikeRequire);
        // The namespace require (the PrismCore binding) comes after the
        // components, so it reads the core with the grammars attached.
        expect(prismRequires[prismRequires.length - 1]).toBeGreaterThan(
          clikeRequire,
        );
      });
    }
  },
);
