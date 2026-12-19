/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// `node scripts/diagrams.mjs`: draws every diagram of the docs from its module
// in scripts/diagrams/ (listed in scripts/diagrams/index.mjs, placed by hand
// with scripts/diagrams/draw.mjs) into static/img/diagrams/: <name>.svg and
// <name>.dark.svg for the docs' column, <name>.narrow.svg and
// <name>.narrow.dark.svg for a phone's. It removes a drawing no module draws
// any more. The docs embed them with <Diagram name alt> (src/components/
// Diagram), which shows the one for the reader's screen and colours.
// `--check` changes nothing and fails on a problem (scripts/diagrams.test.mjs
// runs it in test-examples).

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

import {draw} from './diagrams/draw.mjs';
import {DIAGRAMS} from './diagrams/index.mjs';

const site = fileURLToPath(new URL('..', import.meta.url));
const folder = join(site, 'static', 'img', 'diagrams');
const docs = join(site, 'docs');

/** A diagram's name: lowercase words and digits joined by single hyphens. */
const diagramName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Every file the modules draw, by file name, and the drawing problems. */
export function drawings() {
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {string[]} */
  const problems = [];
  for (const [name, diagram] of Object.entries(DIAGRAMS)) {
    if (!diagramName.test(name)) {
      problems.push(
        `scripts/diagrams/index.mjs: "${name}" is not a diagram's name (lowercase words and single hyphens).`,
      );
    }
    const drawn = draw(diagram);
    for (const problem of drawn.problems) {
      problems.push(`scripts/diagrams/${name}.mjs: ${problem}.`);
    }
    for (const [suffix, svg] of Object.entries(drawn.files)) {
      files.set(`${name}${suffix}`, svg);
    }
  }
  return {files, problems};
}

/** The Markdown files of the docs, generated API pages aside. */
function markdownFiles(/** @type {string} */ dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (path !== join(docs, 'api')) {
        out.push(...markdownFiles(path));
      }
    } else if (/\.mdx?$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** JSX attribute text as its string: the entities an author may write. */
const unescape = (/** @type {string} */ text) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/**
 * The problems with static/img/diagrams/ and the docs' embeds: a drawing that
 * is not what its module draws, or that no module draws; an embed of a
 * diagram that does not exist, or whose alt text is not its description,
 * word for word, so a reader who cannot see it loses nothing.
 */
export function check() {
  const {files, problems} = drawings();
  const there = existsSync(folder)
    ? readdirSync(folder).filter(f => f.endsWith('.svg'))
    : [];
  for (const [file, svg] of files) {
    const committed = there.includes(file)
      ? readFileSync(join(folder, file), 'utf8')
      : undefined;
    if (committed !== svg) {
      problems.push(
        `static/img/diagrams/${file}: not what its module draws. Fix: run \`node scripts/diagrams.mjs\` and commit the result.`,
      );
    }
  }
  for (const file of there) {
    if (!files.has(file)) {
      problems.push(
        `static/img/diagrams/${file}: no module draws it. Fix: run \`node scripts/diagrams.mjs\`, which removes it.`,
      );
    }
  }
  for (const path of markdownFiles(docs)) {
    const text = readFileSync(path, 'utf8');
    for (const [tag] of text.matchAll(/<Diagram\b[^>]*\/>/g)) {
      const nameMatch = /\bname="([^"]*)"/.exec(tag);
      const altMatch = /\balt="([^"]*)"/.exec(tag);
      const name = nameMatch === null ? '' : nameMatch[1];
      const alt = altMatch === null ? undefined : altMatch[1];
      const where = relative(site, path);
      const diagram = DIAGRAMS[name];
      if (diagram === undefined) {
        problems.push(
          `${where}: <Diagram name="${name}"> is not a diagram scripts/diagrams/index.mjs lists.`,
        );
        continue;
      }
      if (alt === undefined || unescape(alt) !== diagram.description) {
        problems.push(
          `${where}: the alt text of <Diagram name="${name}"> is not its description. Fix: copy it from scripts/diagrams/${name}.mjs.`,
        );
      }
    }
  }
  return problems;
}

/** Writes every drawing, and removes the ones no module draws. */
function write() {
  const {files, problems} = drawings();
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  mkdirSync(folder, {recursive: true});
  for (const file of readdirSync(folder)) {
    if (file.endsWith('.svg') && !files.has(file)) {
      rmSync(join(folder, file));
    }
  }
  for (const [file, svg] of files) {
    writeFileSync(join(folder, file), svg);
  }
  return files.size;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const problems = check();
    for (const problem of problems) {
      console.error(problem);
    }
    process.exit(problems.length > 0 ? 1 : 0);
  } else {
    process.stdout.write(`Drew ${write()} files into static/img/diagrams/.\n`);
  }
}
