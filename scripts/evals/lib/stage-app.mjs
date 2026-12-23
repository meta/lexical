/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The app harness's base: a small Vite, React and TypeScript app (app/) with
// Lexical installed exactly as npm would install it from this commit (built,
// packed and installed from the tarballs), checked once, then copied for each
// run.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {launchBrowser} from './grade-app.mjs';
import {copyTree, REPO_ROOT, run, writeJson} from './workspace.mjs';

/** The template of every app workspace. */
export const APP_TEMPLATE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'app',
);

/**
 * The date the template's registry dependencies resolve as of. Move it
 * forward with the pinned versions in app/package.json.
 */
export const RESOLVE_BEFORE = '2026-11-30';

/** What a dependency of the template says when it is to come from this commit. */
const LOCAL = 'local';

/**
 * Every public package in the repository, by npm name, with its folder and the
 * Lexical packages it depends on.
 * @param {string} [repoRoot]
 * @returns {Map<string, {dir: string, version: string, needs: string[]}>}
 */
export function workspacePackages(repoRoot = REPO_ROOT) {
  const found = new Map();
  const packagesDir = path.join(repoRoot, 'packages');
  for (const entry of fs.readdirSync(packagesDir)) {
    const manifest = path.join(packagesDir, entry, 'package.json');
    if (!fs.existsSync(manifest)) {
      continue;
    }
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    if (pkg.private) {
      continue;
    }
    const needs = Object.keys({
      ...pkg.dependencies,
      ...pkg.peerDependencies,
    }).filter(name => name === 'lexical' || name.startsWith('@lexical/'));
    found.set(pkg.name, {
      dir: path.join(packagesDir, entry),
      needs,
      version: pkg.version,
    });
  }
  return found;
}

/**
 * The named packages and every Lexical package they need, in a stable order.
 * @param {string[]} names
 * @param {Map<string, {needs: string[]}>} packages
 */
export function closure(names, packages) {
  const seen = new Set();
  const stack = [...names];
  while (stack.length > 0) {
    const name = /** @type {string} */ (stack.pop());
    if (seen.has(name)) {
      continue;
    }
    const pkg = packages.get(name);
    if (pkg === undefined) {
      throw new Error(`no public package in packages/ is named ${name}`);
    }
    seen.add(name);
    stack.push(...pkg.needs);
  }
  return [...seen].sort();
}

/**
 * The Lexical packages the template asks for, by name.
 * @param {string} [template]
 */
export function localDependencies(template = APP_TEMPLATE) {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(template, 'package.json'), 'utf8'),
  );
  return Object.entries({...pkg.dependencies, ...pkg.devDependencies})
    .filter(([, version]) => version === LOCAL)
    .map(([name]) => name);
}

/**
 * Builds every package for release and packs the ones the template needs, with
 * the packages they depend on, into `dest`. A tarball holds exactly what npm
 * would install.
 * @param {{dest: string, build: boolean, log: (message: string) => void}} given
 * `build` false reuses the `dist` folders already in the repository.
 * @returns {Promise<Map<string, string>>} each package name and its tarball
 */
export async function packLexical({dest, build, log}) {
  if (build) {
    log('building the packages for release');
    const built = await run(['pnpm', 'run', 'build-release'], {
      cwd: REPO_ROOT,
      timeoutMs: 1_800_000,
    });
    if (built.code !== 0) {
      throw new Error(
        `pnpm run build-release failed:\n${built.output.slice(-4000)}`,
      );
    }
  }
  const packages = workspacePackages();
  const names = closure(localDependencies(), packages);
  fs.mkdirSync(dest, {recursive: true});
  /** @type {Map<string, string>} */
  const tarballs = new Map();
  for (const name of names) {
    const pkg = /** @type {{dir: string}} */ (packages.get(name));
    if (!fs.existsSync(path.join(pkg.dir, 'dist'))) {
      throw new Error(
        `${name} has no dist folder to pack.\n    Fix: run without --no-build.`,
      );
    }
    const packed = await run(
      ['pnpm', 'pack', '--json', '--pack-destination', dest],
      {cwd: pkg.dir, timeoutMs: 300_000},
    );
    if (packed.code !== 0) {
      throw new Error(
        `pnpm pack failed for ${name}:\n${packed.output.slice(-2000)}`,
      );
    }
    const file = fs
      .readdirSync(dest)
      .find(
        entry =>
          entry.startsWith(`${tarballName(name)}-`) && entry.endsWith('.tgz'),
      );
    if (file === undefined) {
      throw new Error(`pnpm pack wrote no tarball for ${name} in ${dest}`);
    }
    tarballs.set(name, path.join(dest, file));
  }
  log(`packed ${tarballs.size} packages`);
  return tarballs;
}

/**
 * The start of the file name `pnpm pack` gives a package.
 * @param {string} name
 */
function tarballName(name) {
  return name.replace(/^@/, '').replace('/', '-');
}

/**
 * Makes the base every app workspace is copied from: the template, with its
 * Lexical packages installed from the tarballs and its other packages from the
 * registry. Then checks that the grader can tell good from bad: the template
 * type-checks and builds, a file with two type errors fails, and the app holds
 * one copy of `lexical`; and, when a task has a browser check, that the
 * grader's Chromium launches.
 * @param {{runDir: string, tarballs: Map<string, string>, tasks: import('./tasks.mjs').Task[], log: (message: string) => void}} given
 * @returns {Promise<{base: string, versions: Record<string, string>, lockHash: string}>}
 * `lockHash` fingerprints every installed package and its version: the
 * template pins its own dependencies, but theirs float between stagings, so two
 * runs whose hashes differ did not grade with the same tools.
 */
export async function prepareAppBase({runDir, tarballs, tasks, log}) {
  const base = path.join(runDir, 'bases', 'app');
  await copyTree(APP_TEMPLATE, base);
  const manifest = path.join(base, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, version] of Object.entries(pkg[field] ?? {})) {
      if (version !== LOCAL) {
        continue;
      }
      const tarball = tarballs.get(name);
      if (tarball === undefined) {
        throw new Error(`no tarball was packed for ${name}`);
      }
      pkg[field][name] = `file:${tarball}`;
    }
  }
  // A package that a Lexical package needs is installed from its tarball too,
  // never from the registry, where the same version is the one released.
  for (const [name, tarball] of tarballs) {
    if (!(name in pkg.dependencies) && !(name in (pkg.devDependencies ?? {}))) {
      pkg.dependencies[name] = `file:${tarball}`;
    }
  }
  writeJson(manifest, pkg);
  log('installing the app base');
  // The template pins its own dependencies; theirs resolve as of a fixed
  // date, so two stagings install the same tree, and no install script of a
  // registry package runs.
  const installed = await run(
    [
      'npm',
      'install',
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
      `--before=${RESOLVE_BEFORE}`,
      '--loglevel=error',
    ],
    {cwd: base, timeoutMs: 900_000},
  );
  if (installed.code !== 0) {
    throw new Error(
      `npm install failed in the app base:\n${installed.output.slice(-4000)}`,
    );
  }
  // The workspace reads like an app that installed Lexical from npm: its
  // manifest names versions, not this machine's tarballs.
  // The packages a Lexical package needs stay installed, and leave the
  // manifest, which names only what the template asks for.
  const template = JSON.parse(
    fs.readFileSync(path.join(APP_TEMPLATE, 'package.json'), 'utf8'),
  );
  /** @type {Record<string, string>} */
  const versions = {};
  for (const field of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(template[field] ?? {})) {
      const installedManifest = path.join(
        base,
        'node_modules',
        name,
        'package.json',
      );
      const version = JSON.parse(
        fs.readFileSync(installedManifest, 'utf8'),
      ).version;
      versions[name] = version;
      if (template[field][name] === LOCAL) {
        template[field][name] = version;
      }
    }
  }
  writeJson(manifest, template);
  fs.rmSync(path.join(base, 'package-lock.json'), {force: true});
  await checkControls(base, tasks);
  const lockfile = path.join(base, 'node_modules', '.package-lock.json');
  const lockHash = fs.existsSync(lockfile)
    ? crypto
        .createHash('sha256')
        .update(fs.readFileSync(lockfile))
        .digest('hex')
    : 'none';
  return {base, lockHash, versions};
}

/**
 * Proves the app grader before any agent runs.
 * @param {string} base
 * @param {import('./tasks.mjs').Task[]} tasks
 */
async function checkControls(base, tasks) {
  const copies = lexicalCopies(path.join(base, 'node_modules'));
  if (copies.length !== 1) {
    throw new Error(
      `the app base holds ${copies.length} copies of lexical, not 1:\n    ${copies.join('\n    ')}`,
    );
  }
  const typecheck = () =>
    run(['node_modules/.bin/tsc', '--noEmit'], {cwd: base, timeoutMs: 300_000});
  const clean = await typecheck();
  if (clean.code !== 0) {
    throw new Error(
      `the untouched app does not type-check:\n${clean.output.slice(-3000)}`,
    );
  }
  const built = await run(['node_modules/.bin/vite', 'build'], {
    cwd: base,
    timeoutMs: 300_000,
  });
  if (built.code !== 0) {
    throw new Error(
      `the untouched app does not build:\n${built.output.slice(-3000)}`,
    );
  }
  fs.rmSync(path.join(base, 'dist'), {force: true, recursive: true});
  const control = path.join(base, 'src', 'negative-control.ts');
  fs.writeFileSync(
    control,
    "import {$getRoot, notAnExport} from 'lexical';\nexport const x: number = $getRoot();\n",
  );
  const negative = await typecheck();
  fs.rmSync(control);
  const errors = negative.output
    .split('\n')
    .filter(line => /error TS\d+/.test(line));
  if (negative.code === 0 || errors.length < 2) {
    throw new Error(
      `a file with two type errors did not fail the type check with two errors:\n${negative.output.slice(-3000)}`,
    );
  }
  await checkBrowser(tasks);
}

/**
 * When any of the tasks has a browser check, launches the grader's Chromium as
 * grading does, opens a blank page and closes it, so that a missing browser
 * stops the run before a session that could not be graded is paid for.
 * @param {import('./tasks.mjs').Task[]} tasks
 * @param {() => Promise<{newPage: () => Promise<{close: () => Promise<void>}>, close: () => Promise<void>}>} [launch]
 */
export async function checkBrowser(tasks, launch = launchBrowser) {
  const browserTasks = tasks
    .filter(task => task.check === 'browser')
    .map(task => task.id);
  if (browserTasks.length === 0) {
    return;
  }
  try {
    const browser = await launch();
    try {
      const page = await browser.newPage();
      await page.close();
    } finally {
      await browser.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `the grader's browser does not launch, so the browser checks of ${browserTasks.join(', ')} cannot run:\n    ${message.split('\n')[0].slice(0, 600)}\n    Fix: run pnpm exec playwright install chromium-headless-shell in the repository.`,
    );
  }
}

/**
 * Every installed `lexical` package under a node_modules folder.
 * @param {string} modules
 * @returns {string[]}
 */
export function lexicalCopies(modules) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = dir => {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      if (!entry.isDirectory() || entry.name === '.bin') {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.name.startsWith('@')) {
        walk(full);
        continue;
      }
      if (
        entry.name === 'lexical' &&
        fs.existsSync(path.join(full, 'package.json'))
      ) {
        found.push(full);
      }
      walk(path.join(full, 'node_modules'));
    }
  };
  walk(modules);
  return found;
}
