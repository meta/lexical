/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Copies the guides of packages/lexical-website/docs, and the packages'
// READMEs, as MDX that needs no Docusaurus: its admonitions, tabs, heading ids
// and code imported from the examples become plain MDX and components.
//
// While both sites exist this runs with every build, so the guides have one
// source. When the Docusaurus site is deleted, run it once more, commit the
// result as the source, and delete this file.

import {globSync} from 'glob';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {packagesManager} from '../../../scripts/shared/packagesManager.mjs';
import {SITE_URL, STACKBLITZ_PREFIX} from '../src/lib/site.mjs';
import {oldAnchors} from './api.mjs';
import {withLists} from './lists.mjs';

const require = createRequire(import.meta.url);
const {
  extractRegion,
} = require('../../lexical-website/plugins/example-source/loader.cjs');

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const SITE = path.join(REPO, 'packages/lexical-website');
export const DOCS = path.join(SITE, 'docs');

/** `react/index` and `serialization/serialization` are their folder's page. */
const urlOf = id =>
  `/docs/${id.replace(/\/index$/, '').replace(/([^/]+)\/\1$/, '$1')}`;

/** Every guide: its source file, and its id, the path it is published at. */
function sources() {
  const guides = globSync('**/*.{md,mdx}', {
    cwd: DOCS,
    // What the Docusaurus site generates there.
    ignore: ['api/**', 'packages/**'],
  }).map(file => ({
    file: path.join(DOCS, file),
    id: file.replaceAll('\\', '/').replace(/\.mdx?$/, ''),
  }));
  const readmes = packagesManager
    .getPublicPackages()
    .map(pkg => ({
      file: pkg.resolve('README.md'),
      id: `packages/${pkg.getDirectoryName()}`,
      name: pkg.getNpmName(),
    }))
    .filter(({file}) => fs.existsSync(file));
  return {guides, readmes};
}

/**
 * Splits Markdown into fenced code and the rest, so that only prose changes.
 * @param {string} text
 * @returns {{code: boolean, text: string}[]}
 */
function fences(text) {
  const parts = [];
  let lines = [];
  let fence = null;
  const flush = code => {
    parts.push({code, text: lines.join('\n')});
    lines = [];
  };
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === null && mark) {
      flush(false);
      fence = mark;
      lines.push(line);
    } else if (
      fence !== null &&
      mark?.startsWith(fence) &&
      line.trim() === mark
    ) {
      lines.push(line);
      flush(true);
      fence = null;
    } else {
      lines.push(line);
    }
  }
  flush(fence !== null);
  return parts;
}

const mapProse = (text, change) =>
  fences(text)
    .map(part => (part.code ? part.text : change(part.text)))
    .join('\n');

/** `:::tip Title` ... `:::` -> `<Callout type="tip" title="Title">` */
function callouts(text) {
  let open = 0;
  return mapProse(text, prose =>
    prose
      .split('\n')
      .map(line => {
        const [, indent, type, rest] =
          /^(\s*):{3,}\s*(\w+)?(.*)$/.exec(line) ?? [];
        if (type) {
          open++;
          const title = rest.replace(/^\s*\[(.*)\]\s*$/, '$1').trim();
          const attribute = title
            ? ` title="${title.replaceAll('"', '&quot;')}"`
            : '';
          return `\n${indent}<Callout type="${type}"${attribute}>\n`;
        }
        if (indent !== undefined && open > 0) {
          open--;
          return `\n${indent}</Callout>\n`;
        }
        return line;
      })
      .join('\n'),
  );
}

/** Puts in the code that a guide imports from an example. */
function exampleCode(text) {
  const imports = new Map(
    Array.from(
      text.matchAll(
        /^import (\w+) from '!!example-source\?region=([\w-]+)!@site\/([^']+)';$/gm,
      ),
      ([, name, region, source]) => {
        const file = path.resolve(SITE, source);
        return [
          name,
          extractRegion(fs.readFileSync(file, 'utf8'), region, file),
        ];
      },
    ),
  );
  return mapProse(text, prose =>
    prose.replace(
      /<CodeBlock\s+language="(\w+)"\s+title="([^"]+)">\s*\{(\w+)\}\s*<\/CodeBlock>/g,
      (_, language, title, name) =>
        `\n\`\`\`${language} title="${title}"\n${imports.get(name)}\n\`\`\`\n`,
    ),
  );
}

export const EXAMPLES = path.join(
  REPO,
  'packages/lexical-website-astro/src/examples',
);

/**
 * `<LiveExample file="react/Editor.tsx" part="save" />` -> the whole file in a
 * fence, which says what runs above it and which lines to show. A part is
 * between `// [docs:save]` and `// [/docs:save]` in the file.
 */
const liveExamples = text =>
  mapProse(text, prose =>
    prose.replace(
      /^<LiveExample file="([^"]+)"(?: part="([^"]+)")? \/>$/gm,
      (_, name, part) => {
        const file = path.join(EXAMPLES, name);
        const source = fs
          .readFileSync(file, 'utf8')
          .replace(/^\/\*\*[\s\S]*?\*\/\s*/, '');
        const code = source.replace(/^\/\/ \[\/?docs:.*\n/gm, '').trim();
        const {base, ext} = path.parse(name);
        let meta = `${ext.slice(1)} title="${base}" live="${name.slice(0, -ext.length)}"`;
        if (part) {
          const region = extractRegion(source, part, file);
          const first = code.slice(0, code.indexOf(region)).split('\n').length;
          const last = first + region.split('\n').length - 1;
          meta += ` part="${first}-${last}"`;
        }
        return `\n\`\`\`${meta}\n${code}\n\`\`\`\n`;
      },
    ),
  );

/** Drops `<!-- -->`, which MDX does not take, but not from inline code. */
const withoutComments = text =>
  text
    .split(/(`[^`\n]*`|<!--[\s\S]*?-->)/)
    .filter(part => !part.startsWith('<!--'))
    .join('');

function tabs(prose) {
  return prose
    .replace(/<Tabs\b[^>]*>/g, '<Tabs>')
    .replace(/<TabItem\s+([^>]*?)>/g, (_, attributes) => {
      const label =
        /label="([^"]*)"/.exec(attributes) ??
        /value="([^"]*)"/.exec(attributes);
      return `<Tab label="${label[1]}">`;
    })
    .replaceAll('</TabItem>', '</Tab>');
}

/** The first paragraph, for search engines and link previews. */
function descriptionOf(text) {
  const prose = fences(text)
    .filter(({code}) => !code)
    .map(part => part.text)
    .join('');
  const blocks = prose.split(/\n\s*\n/);
  const paragraph =
    // Not a heading, a list, a quote, a table, an image or a component.
    blocks.find(part =>
      /^\s*(?![-+#>|!<{]|\* |\d+\. |\[!)[^\s<][^<]*$/.test(part),
    ) ??
    blocks.find(part => /^> /.test(part))?.replace(/^> ?/gm, '') ??
    '';
  const plain = paragraph
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= 200) {
    return plain;
  }
  return `${plain.slice(0, 200).replace(/\s+\S*$/, '')}…`;
}

/**
 * Points a guide's links at pages: at a guide's URL instead of its file, and
 * at an export's own page instead of its anchor on the module's page.
 * @param {{file: string, id: string}} source
 * @param {Map<string, string>} pages the URL of each file
 * @param {string[]} assets where to add other files that a guide links to
 * @param {{entries: object[], modules: object[]}} api
 */
function linker({file, id}, pages, assets, api) {
  const anchors = oldAnchors(api);
  const exportsOf = Map.groupBy(api.entries, entry =>
    entry.url.replace(/\/[^/]+$/, ''),
  );
  /**
   * @param {string} given
   * @param {string} [name] the code the link shows
   */
  return (given, name) => {
    const href = given.startsWith(`${SITE_URL}/`)
      ? given.slice(SITE_URL.length)
      : given.replace(/^pathname:\/\//, '');
    if (/^(?:https?:|mailto:|#)/.test(href)) {
      return href;
    }
    const [target, hash] = href.split('#');
    const page = target.startsWith('/')
      ? target.replace(/^(\/docs\/.*)\/$/, '$1')
      : (pages.get(path.resolve(path.dirname(file), target)) ??
        pages.get(path.resolve(DOCS, path.dirname(id), target)));
    if (page === undefined) {
      const asset = path.resolve(path.dirname(file), target);
      if (fs.existsSync(asset)) {
        assets.push(asset);
        return href;
      }
      throw new Error(`${path.relative(REPO, file)} links to ${href}`);
    }
    if (hash === undefined) {
      return page;
    }
    // `$getDOMSlot` and `getDOMSlot` had one anchor: go by the name shown.
    const shown = exportsOf
      .get(page)
      ?.find(entry => entry.name === name?.replace(/\(.*$/, ''));
    return (
      shown?.url ??
      anchors[page]?.[hash.replace(/^\$/, '').toLowerCase()] ??
      `${page}#${hash}`
    );
  };
}

/** @returns {{data: Record<string, string>, body: string}} */
function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const data = {};
  for (const line of block ? block[1].split('\n') : []) {
    const [, key, value] = /^(\w+):\s*(.*)$/.exec(line) ?? [];
    if (key) {
      data[key] = value.replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return {body: block ? text.slice(block[0].length) : text, data};
}

function convert(source, link, api) {
  const {body, data} = frontmatter(
    fs
      .readFileSync(source.file, 'utf8')
      .replaceAll('\r\n', '\n')
      .replaceAll(
        'https://stackblitz.com/github/meta/lexical/tree/main/',
        STACKBLITZ_PREFIX,
      )
      // The image on a README, where it is a button.
      .replace(/^\[!\[See API Documentation\]\([^)]*\)\]/m, '[API reference]'),
  );
  let text = callouts(liveExamples(exampleCode(withLists(body, api))));
  text = mapProse(text, prose =>
    tabs(withoutComments(prose))
      .replace(/^import .* from '(?:!!|@theme\/|@site\/).*;$/gm, '')
      // An anchor of its own keeps the old one next to the heading's.
      .replace(/^(#{1,6} .*?)\s*\{#([\w-]+)\}\s*$/gm, '<a id="$2"></a>\n\n$1')
      .replace(
        // A link that shows code, other code (a link written in it is left
        // alone), and any other link.
        /\[`([^`\n]+)`\]\(([^)\s]+)\)|`[^`\n]*`|(\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g,
        (match, name, codeHref, before, href, after) =>
          name !== undefined
            ? `[\`${name}\`](${link(codeHref, name)})`
            : before !== undefined
              ? before + link(href) + after
              : match,
      )
      .replace(
        /^(\[[^\]]+\]:\s+)(\S+)/gm,
        (_, before, href) => before + link(href),
      ),
  );
  const heading = fences(text)
    .filter(({code}) => !code)
    .map(part => /^# (.+)$/m.exec(part.text))
    .find(Boolean);
  if (heading) {
    text = text.replace(heading[0], '');
  }
  const title = data.title ?? heading?.[1].replace(/[`*]/g, '') ?? source.id;
  return {
    data: {
      description: descriptionOf(text),
      // Only when the title loses something.
      heading: heading?.[1].includes('`') ? heading[1] : undefined,
      sidebar_label: data.sidebar_label,
      source: path.relative(REPO, source.file).replaceAll('\\', '/'),
      title,
      url: urlOf(source.id),
    },
    text: `${text.replace(/\n{3,}/g, '\n\n').trim()}\n`,
  };
}

/** The guides' sidebar, from the Docusaurus site's. */
function navigation(readmes) {
  const convertItem = item => {
    if (typeof item === 'string') {
      return {url: urlOf(item)};
    }
    if (item.label === 'Packages') {
      return {
        // As the files of the Docusaurus site are sorted: `code-shiki.md`, `code.md`.
        items: readmes
          .toSorted((a, b) =>
            a.name === 'lexical' ||
            (b.name !== 'lexical' && `${a.id}.` < `${b.id}.`)
              ? -1
              : 1,
          )
          .map(({id, name}) => ({
            label: name === 'lexical' ? 'lexical (core)' : name,
            url: urlOf(id),
          })),
        label: item.label,
      };
    }
    return {items: item.items.map(convertItem), label: item.label};
  };
  return require('../../lexical-website/sidebars.js').docs.map(convertItem);
}

/**
 * Writes every guide into a folder, and leaves no other file there. A file is
 * written only when it changed, so that a running dev server reloads just that
 * page.
 * @param {string} out
 * @param {{entries: object[], modules: object[]}} api
 * @returns the sidebar, and the files the guides are made of
 */
export function writeGuides(out, api) {
  const {guides, readmes} = sources();
  const all = [...guides, ...readmes];
  const pages = new Map(
    all.flatMap(({file, id}) => [
      [file, urlOf(id)],
      [file.replace(/\.mdx?$/, ''), urlOf(id)],
      // The guides link to a README by the page the Docusaurus site makes of it.
      [path.join(DOCS, `${id}.md`), urlOf(id)],
    ]),
  );
  const written = new Set();
  for (const source of all) {
    const assets = [];
    const {data, text} = convert(
      source,
      linker(source, pages, assets, api),
      api,
    );
    const file = path.join(out, `${source.id}.mdx`);
    const fields = Object.entries(data)
      .filter(([, value]) => value)
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`)
      .join('');
    const content = `---\n${fields}---\n\n${text}`;
    // An image next to the guide goes along.
    for (const asset of assets) {
      const copy = path.resolve(
        path.dirname(file),
        path.relative(path.dirname(source.file), asset),
      );
      fs.mkdirSync(path.dirname(copy), {recursive: true});
      fs.copyFileSync(asset, copy);
      written.add(path.relative(out, copy));
    }
    written.add(path.relative(out, file));
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) {
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file, content);
    }
  }
  for (const file of globSync('**/*', {cwd: out, nodir: true})) {
    if (!written.has(file)) {
      fs.rmSync(path.join(out, file));
    }
  }
  return {files: all.map(({file}) => file), nav: navigation(readmes)};
}
