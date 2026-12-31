/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';

import {
  checkDescriptions,
  checkFlowExports,
  checkPublicExports,
} from '../../changesets/check-public-exports.mjs';

// Each case makes several Git commits, which is slow on a busy machine.
vi.setConfig({testTimeout: 60_000});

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

describe('checkFlowExports', () => {
  const flow = 'packages/lexical/flow/Lexical.js.flow';

  function flowFixture() {
    const f = fixture();
    const entry = {default: './dist/Lexical.js', source: './src/index.ts'};
    f.manifest('lexical', {'.': entry});
    f.write(f.api, 'export const shared = 1, old = 1;');
    // `old` is missing from Flow before the change under test.
    f.write(flow, 'declare export const shared: number;');
    return {...f, base: f.commit()};
  }

  it('reports a new export or type that Flow lacks, not an old gap', () => {
    const {api, base, commit, root, write} = flowFixture();
    write(
      api,
      'export const shared = 1, old = 1, added = 1; export type T = 1;',
    );
    expect(checkFlowExports(root, base, commit())).toEqual([
      `T is missing from ${flow}`,
      `added is missing from ${flow}`,
    ]);
    write(
      flow,
      'declare export const shared: number; declare export const added: number; export type T = 1;',
    );
    expect(checkFlowExports(root, base, commit())).toEqual([]);
  });

  it('reports a name only Flow still has, and a change to Flow alone', () => {
    const {api, base, commit, root, write} = flowFixture();
    write(api, 'export const old = 1;');
    expect(checkFlowExports(root, base, commit())).toEqual([
      `shared is in ${flow} but lexical doesn't export it`,
    ]);
    write(api, 'export const shared = 1, old = 1;');
    write(flow, 'declare export const renamed: number;');
    expect(checkFlowExports(root, base, commit())).toEqual([
      `renamed is in ${flow} but lexical doesn't export it`,
      `shared is missing from ${flow}`,
    ]);
  });

  it('follows export * between Flow files, across packages', () => {
    const {api, base, commit, manifest, root, write} = flowFixture();
    const entry = {default: './dist/Facade.js', source: './src/index.ts'};
    manifest('facade', {'.': entry});
    write('packages/facade/src/index.ts', "export {shared} from 'lexical';");
    write(
      'packages/facade/flow/Facade.js.flow',
      "declare export * from 'lexical';",
    );
    write(api, 'export const shared = 1, old = 1;');
    expect(checkFlowExports(root, base, commit())).toEqual([]);
  });

  it('keeps an old gap old when its Flow file is renamed', () => {
    const {base, commit, git, manifest, root} = flowFixture();
    const renamed = flow.replace('Lexical.js', 'Renamed.js');
    const entry = {default: './dist/Renamed.js', source: './src/index.ts'};
    manifest('lexical', {'.': entry});
    git('mv', flow, renamed);
    expect(checkFlowExports(root, base, commit())).toEqual([]);
    // A new import path with the same gap is new. Its .js alias isn't counted.
    manifest('lexical', {'.': entry, './sub': entry, './sub.js': entry});
    expect(checkFlowExports(root, base, commit())).toEqual([
      `old is missing from ${renamed}`,
    ]);
  });

  it('reads namespace exports and relative paths in Flow files', () => {
    const {api, base, commit, root, write} = flowFixture();
    write('packages/lexical/src/more.ts', 'export const more = 1;');
    write(
      api,
      "export const shared = 1, old = 1; export * from './more'; export * as ns from './more'; export * as dns from './more';",
    );
    write(
      'packages/lexical/flow/More.js.flow',
      'declare export const more: number;',
    );
    write(
      flow,
      "declare export const shared: number; export * from './More'; export * as ns from './More'; declare export * as dns from './More';",
    );
    expect(checkFlowExports(root, base, commit())).toEqual([]);
    write(
      flow,
      "declare export const shared: number; export * from './More.js'; export * as ns from './More'; declare export * as dns from './More';",
    );
    expect(checkFlowExports(root, base, commit())).toEqual([]);
  });

  it('skips internal names and the ESLint plugin', () => {
    const {api, base, commit, manifest, root, write} = flowFixture();
    write(
      flow,
      'declare export const shared: number; declare export const INTERNAL_x: number;',
    );
    write(api, 'export const shared = 1, old = 1, INTERNAL_y = 1;');
    const entry = {default: './dist/Plugin.js', source: './src/index.ts'};
    manifest('@lexical/eslint-plugin', {'.': entry});
    write('packages/lexical-eslint-plugin/src/index.ts', 'export const a = 1;');
    write('packages/lexical-eslint-plugin/flow/Plugin.js.flow', '');
    expect(checkFlowExports(root, base, commit())).toEqual([]);
  });
});

describe('without a head commit', () => {
  it('reads the working tree, new files included, and changes nothing in Git', () => {
    const {api, commit, git, root, write} = fixture();
    const base = commit();
    write(api, "export * from './moved';");
    git('add', api);
    write('packages/lexical/src/moved.ts', 'export const newName = 1;');
    const state = () => [
      git('status', '--porcelain'),
      git('count-objects', '-v'),
    ];
    const before = state();
    expect(checkPublicExports(root, base)).toEqual(['lexical: oldName']);
    write('packages/lexical/src/moved.ts', 'export const oldName = 1;');
    expect(checkPublicExports(root, base)).toEqual([]);
    expect(state()).toEqual(before);
  });

  it('accepts an uncommitted changeset, but not a pending one with other line endings', () => {
    const {api, commit, root, write} = fixture();
    write('.changeset/pending.md', breaking);
    const base = commit();
    write(api, 'export const newName = 1;');
    write('.changeset/pending.md', breaking.replace(/\n/g, '\r\n'));
    expect(checkPublicExports(root, base)).toEqual(['lexical: oldName']);
    const windows = commit();
    write('.changeset/pending.md', breaking);
    write(api, 'export const newerName = 1;');
    expect(checkPublicExports(root, windows)).toEqual(['lexical: newName']);
    write('.changeset/replacement.md', `${breaking}\nVerify: the import.\n`);
    expect(checkPublicExports(root, base)).toEqual([]);
  });

  it('reads a deleted file as deleted, staged or not', () => {
    const {api, commit, git, root, write} = fixture();
    write(
      'packages/lexical/src/index.ts',
      "export * from './api';\nexport {};",
    );
    const base = commit();
    write('packages/lexical/src/index.ts', 'export {};');
    rmSync(join(root, api));
    expect(checkPublicExports(root, base)).toEqual(['lexical: oldName']);
    git('rm', '-q', '--cached', api);
    expect(checkPublicExports(root, base)).toEqual(['lexical: oldName']);
  });

  function run(root: string, args: string[] = [], env = {}) {
    const script = 'scripts/changesets/check-public-exports.mjs';
    const {status, stderr, stdout} = spawnSync(
      process.execPath,
      [script, '--root', root, ...args],
      {encoding: 'utf8', env: {...process.env, GITHUB_ACTIONS: '', ...env}},
    );
    return {output: stdout + stderr, status};
  }

  it("compares with main, or a fork's upstream, from where the head left it", () => {
    const {api, commit, git, root, write} = fixture();
    const old = commit();
    write(api, 'export const oldName = 1; export const added = 1;');
    const recent = commit();
    write(api, 'export const oldName = 1;');
    const topic = commit();
    git('update-ref', 'refs/remotes/origin/main', recent);
    expect(run(root).output).toContain(
      'Comparing the working tree with origin/main.',
    );
    expect(run(root).output).toContain('lexical: added');
    // Whatever is checked out, the head decides where the change starts.
    git('checkout', '-q', '--detach', old);
    expect(run(root).status).toBe(0);
    expect(run(root, ['--head', topic]).output).toContain('lexical: added');
    git('checkout', '-q', '--orphan', 'unrelated');
    commit();
    expect(run(root).output).toContain('Skipped');
    expect(run(root, ['--head', topic]).output).toContain('lexical: added');
    // The change is on the fork's own main, which has been pushed.
    git('checkout', '-q', '--detach', topic);
    git('update-ref', 'refs/remotes/origin/main', topic);
    expect(run(root).status).toBe(0);
    git('update-ref', 'refs/remotes/upstream/main', recent);
    const {output, status} = run(root);
    expect(output).toContain('with upstream/main.');
    expect(output).toContain('lexical: added');
    expect(status).toBe(1);
  });

  it("doesn't blame the branch for what main removed in an uncommitted merge", () => {
    const {api, commit, git, root, write} = fixture();
    write(api, 'export const oldName = 1; export const kept = 1;');
    const start = commit();
    // Main removed an export, and a release has since deleted its changeset.
    write(api, 'export const kept = 1;');
    git('update-ref', 'refs/remotes/origin/main', commit());
    git('checkout', '-q', '-b', 'topic', start);
    write('packages/lexical/src/other.ts', 'export const other = 1;');
    commit();
    git('merge', '-q', '--no-commit', '--no-ff', 'origin/main');
    expect(run(root).output).not.toContain('oldName');
    expect(run(root).status).toBe(0);
    // It still reports what the branch itself removes.
    write(api, 'export {};');
    expect(run(root).output).toContain('lexical: kept');
  });

  it('leaves the base to the workflow in CI', () => {
    const {api, commit, git, root, write} = fixture();
    git('update-ref', 'refs/remotes/origin/main', commit());
    write(api, 'export const newName = 1;');
    const inCI = {GITHUB_ACTIONS: 'true'};
    expect(run(root, [], inCI)).toEqual({
      output: 'Skipped the public export check: pass --base <ref> in CI.\n',
      status: 0,
    });
    expect(run(root, ['--base', 'HEAD'], inCI).status).toBe(1);
  });

  it('says so when there is nothing to compare with', () => {
    const {commit, root} = fixture();
    commit();
    const {output, status} = run(root);
    expect(status).toBe(0);
    expect(output).toContain('Skipped');
    expect(output).not.toContain('No unannounced');
    expect(run(root, ['--base', 'missing']).status).not.toBe(0);
  });
});

it('asks for a description on what a change exports, and not on what was there', () => {
  const {api, commit, manifest, root, write} = fixture();
  const base = commit();
  write(
    api,
    `export const oldName = 1;
/** What it is for. */
export function described() {}
/** @deprecated Use described. */
export const old = 1;
export function silent() {}
export interface Silent {}
export * as other from 'not-in-the-repository';`,
  );
  expect(checkDescriptions(root, base, commit())).toEqual([
    'Silent in packages/lexical/src/api.ts',
    'silent in packages/lexical/src/api.ts',
  ]);
  // A name that moves to another package is not new, nor is an alias silent.
  write(api, "export {} from './api';");
  manifest('@lexical/new');
  write(
    'packages/lexical-new/src/index.ts',
    `export const oldName = 1;
/** What it is for. */
export const described = 1;
export {described as alias};`,
  );
  expect(checkDescriptions(root, base, commit())).toEqual([]);
});

it('asks for a description on a name that only another package had', () => {
  const {commit, manifest, root, write} = fixture();
  manifest('@lexical/a');
  manifest('@lexical/b');
  write('packages/lexical-a/src/index.ts', 'export const shared = 1;');
  write('packages/lexical-b/src/index.ts', 'export {};');
  const base = commit();
  write('packages/lexical-b/src/index.ts', 'export const shared = 2;');
  expect(checkDescriptions(root, base, commit())).toEqual([
    'shared in packages/lexical-b/src/index.ts',
  ]);
  // The same one, exported from a second place, is not new.
  write(
    'packages/lexical-b/src/index.ts',
    "export {shared} from '@lexical/a';",
  );
  expect(checkDescriptions(root, base, commit())).toEqual([]);
});

it('finds a description wherever one is, and takes nothing else for one', () => {
  const {api, commit, manifest, root, write} = fixture();
  const source = {source: './src/version.ts'};
  manifest('@lexical/internal', {'./version': source});
  write('packages/lexical-internal/src/version.ts', 'export const v = 1;');
  const base = commit();
  const license = `/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
`;
  write('packages/lexical/src/old.ts', 'const a = 1; export {a, a as b};');
  write(
    'packages/lexical/src/overloads.ts',
    `/** @deprecated Pass a number. */
export function someOld(a: string): void;
export function someOld(a: number): void;
export function someOld(a: unknown) {}
/** For a string. */
export function described(a: string): void;
export function described(a: number): void;
export function described(a: unknown) {}
export function atTheEnd(a: string): void;
export function atTheEnd(a: number): void;
/** For both. */
export function atTheEnd(a: unknown) {}
/** @deprecated Pass a number. */
export function allOld(a: string): void;
/** @deprecated Pass a number. */
export function allOld(a: number): void;
export function allOld(a: unknown) {}
`,
  );
  write(
    api,
    `${license}
export function underLicense() {}
/** @experimental Says what it is for. */
export const afterTag = 1;
/** @see somewhere */
export const onlyTag = 1;
export {/** @deprecated Use other. */ a as renamed, /** What it is. */ b as told} from './old';
export {v as version} from '@lexical/internal/version';
export * from './overloads';
/** @public Says what it is for. */
export const isPublic = 1;
/** What it is. */
export {a as inStatement} from './old';
/** What they are. */
export * as space from './old';
export const oldName = 1;`,
  );
  expect(checkDescriptions(root, base, commit())).toEqual([
    'onlyTag in packages/lexical/src/api.ts',
    'someOld in packages/lexical/src/overloads.ts',
    'underLicense in packages/lexical/src/api.ts',
    'version in packages/lexical-internal/src/version.ts',
  ]);
});
