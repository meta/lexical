/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {expect, it, onTestFinished} from 'vitest';

import {checkPublicExports} from '../../changesets/check-public-exports.mjs';

const breaking = `---
'lexical': minor
---

[breaking] Replace \`oldName\` with \`newName\`

Migration: import \`newName\` instead.

Detect: imports of \`oldName\` from \`lexical\`.
`;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'lexical-exports-'));
  onTestFinished(() => rmSync(root, {force: true, recursive: true}));
  const git = (...args: string[]) =>
    execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
  const write = (file: string, text: string) => {
    const dest = join(root, file);
    mkdirSync(dirname(dest), {recursive: true});
    writeFileSync(dest, text);
  };
  const commit = () => {
    git('add', '-A');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgSign', 'false');
  git('config', 'core.hooksPath', join(root, 'no-hooks'));
  const manifest = (name: string, subpaths = {}, isPrivate = false) =>
    write(
      `packages/${name.replace('@lexical/', 'lexical-')}/package.json`,
      JSON.stringify({
        exports: {'.': {source: './src/index.ts'}, ...subpaths},
        name,
        private: isPrivate,
      }),
    );
  manifest('lexical');
  write('packages/lexical/src/index.ts', "export * from './api';");
  const api = 'packages/lexical/src/api.ts';
  write(api, 'export const oldName = 1;');
  return {api, commit, git, manifest, root, write};
}

it('catches an unannounced rename through a barrel but accepts a compatibility alias', () => {
  const {api, commit, root, write} = fixture();
  const base = commit();
  write(api, 'export const newName = 1;');
  const head = commit();
  write(api, 'export const newName = 1; export {newName as oldName};');
  // Neither unstaged changes nor the current checkout change a committed pair.
  expect(checkPublicExports(root, base, head)).toEqual(['lexical: oldName']);
  expect(checkPublicExports(root, base, commit())).toEqual([]);
});

it('checks type and default exports per subpath, including a removed .js alias', () => {
  const {commit, manifest, root, write} = fixture();
  const extra = {source: './src/extra.tsx'};
  manifest('lexical', {'./extra': extra, './extra.js': extra});
  write(
    'packages/lexical/src/extra.tsx',
    'export type T = number; export default 1;',
  );
  const base = commit();
  manifest('lexical', {'./extra': extra});
  write('packages/lexical/src/extra.tsx', 'export const newName = 1;');
  expect(checkPublicExports(root, base, commit())).toEqual([
    'lexical/extra.js: entry point removed',
    'lexical/extra: T, default',
  ]);
  write(
    '.changeset/extra.md',
    breaking.replaceAll('oldName', 'T`, `default` and `lexical/extra.js'),
  );
  expect(checkPublicExports(root, base, commit())).toEqual([]);
});

it('requires a valid breaking entry for the affected package in this change', () => {
  const {api, commit, git, manifest, root, write} = fixture();
  manifest('other');
  write('packages/other/src/index.ts', 'export const ok = true;');
  write('.changeset/pending.md', breaking);
  const base = commit();
  write(api, 'export const newName = 1;');
  const file = '.changeset/replacement.md';
  for (const text of [
    breaking.replace("'lexical'", "'other'"),
    breaking.replace('minor', 'patch').replace('[breaking]', '[fix]'),
    breaking.replace('Migration:', 'Notes:'),
    breaking.replace('Detect:', 'Notes:'),
    breaking.replaceAll('oldName', 'oldNameToo'),
    breaking.replaceAll('`oldName`', 'oldName'),
  ]) {
    write(file, text);
    expect(checkPublicExports(root, base, commit())).toEqual([
      'lexical: oldName',
    ]);
  }
  // Nor is an entry that was already pending, even under a new file name.
  write(file, breaking);
  git('rm', '-q', '.changeset/pending.md');
  expect(checkPublicExports(root, base, commit())).toEqual([
    'lexical: oldName',
  ]);
  write(file, breaking.replace('instead', 'from `lexical`'));
  expect(checkPublicExports(root, base, commit())).toEqual([]);
});

it('matches whole import paths, and .js aliases with the path they mirror', () => {
  const {commit, manifest, root, write} = fixture();
  const source = {source: './src/index.ts'};
  const paths = (...names: string[]) =>
    Object.fromEntries(names.map(name => [name, source]));
  manifest('lexical', paths('./menu', './menu.js', './menuUtils'));
  const base = commit();
  const announce = (name: string) =>
    write('.changeset/paths.md', breaking.replaceAll('oldName', name));

  announce('lexical/menuUtils');
  manifest('lexical');
  expect(checkPublicExports(root, base, commit())).toEqual([
    'lexical/menu.js: entry point removed',
    'lexical/menu: entry point removed',
  ]);
  announce('lexical/menu');
  manifest('lexical', paths('./menuUtils'));
  expect(checkPublicExports(root, base, commit())).toEqual([]);
  // Only the alias goes, so naming the path that stays isn't enough.
  manifest('lexical', paths('./menu', './menuUtils'));
  expect(checkPublicExports(root, base, commit())).toEqual([
    'lexical/menu.js: entry point removed',
  ]);
});

it('needs the exact name in backticks, whatever Markdown surrounds it', () => {
  const {commit, root, write} = fixture();
  const index = 'packages/lexical/src/index.ts';
  write(index, 'export const oldName = 1; export default oldName;');
  const base = commit();
  write(index, 'export {};');
  write(
    '.changeset/sample.md',
    `---
'lexical': minor
---

[breaking] Remove an unused name

Migration: delete it.

\`\`\`js
export default run(\`\`);
\`\`\`

Detect: \`import * as lexical from
'lexical'\`, then \`oldName\`.
`,
  );
  expect(checkPublicExports(root, base, commit())).toEqual([
    'lexical: default',
  ]);
});

it('follows JavaScript modules', () => {
  const {commit, root, write} = fixture();
  write('packages/lexical/src/index.ts', "export * from './rules.mjs';");
  write('packages/lexical/src/rules.mjs', 'export const rule = 1;');
  const base = commit();
  write('packages/lexical/src/rules.mjs', 'export const other = 1;');
  expect(checkPublicExports(root, base, commit())).toEqual(['lexical: rule']);
});

it('compares against the merge base, not additions made upstream', () => {
  const {api, commit, git, root, write} = fixture();
  const fork = commit();
  write(api, 'export const oldName = 1, upstream = 2;');
  const base = commit();
  git('checkout', '-q', '--detach', fork);
  write(api, 'export const oldName = 1, local = 2;');
  expect(checkPublicExports(root, base, commit())).toEqual([]);
});

it('ignores private packages and internal names, but follows public re-exports', () => {
  const {api, commit, manifest, root, write} = fixture();
  manifest('private', {}, true);
  manifest('@lexical/internal');
  manifest('facade');
  write('packages/private/src/index.ts', 'export const foo = 1;');
  write('packages/lexical-internal/src/index.ts', 'export const foo = 1;');
  write('packages/facade/src/index.ts', "export * from 'lexical';");
  write(api, 'export const oldName = 1, INTERNAL_only = 2;');
  const base = commit();
  write('packages/private/src/index.ts', 'export {};');
  write('packages/lexical-internal/src/index.ts', 'export {};');
  write(api, 'export const newName = 1;');
  write('.changeset/replacement.md', breaking);
  expect(checkPublicExports(root, base, commit())).toEqual(['facade: oldName']);
});
