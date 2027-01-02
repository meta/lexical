/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import fs from 'node:fs';
import path from 'node:path';

import {extractRegion} from '../example-source/loader.cjs';
import {MARKDOWN_NAMESPACE, relativeMarkdownPath} from './markdownPath.mjs';

// Keep large guides and the generated package and API inventories in the full
// text. The index follows the site's own navigation, not a second list of URLs.
const MAX_INDEXED_BYTES = 64 * 1024;

function documentationIndex(pages, sidebar, root, ordered) {
  const overview = [
    `- [Full documentation](${root}llms-full.txt): All guides, package documentation and API references in one file.`,
  ];
  const modules = pages.get('api/modules');
  if (modules) {
    overview.push(
      `- [API reference](${modules.url}): Browse by package and module.`,
    );
  }
  const sections = new Map([['Overview', overview]]);
  function visit(items, section) {
    for (const item of items) {
      if (item.type === 'category') {
        visit(item.items, item.label);
      } else if (item.type === 'doc' && pages.has(item.id)) {
        const page = pages.get(item.id);
        ordered.add(page);
        if (
          item.id.startsWith('packages/') ||
          Buffer.byteLength(page.body) > MAX_INDEXED_BYTES
        ) {
          continue;
        }
        if (!sections.has(section)) {
          sections.set(section, []);
        }
        sections.get(section).push(`- [${page.title}](${page.url})`);
      }
    }
  }
  visit(sidebar, 'Overview');
  const intro = pages.get('intro');
  const markdown =
    intro && relativeMarkdownPath(new URL(intro.url).pathname, root.pathname);
  return [
    '# Lexical',
    '> Lexical is an extensible text editor framework for the web. Its core works with or without React.',
    ...(markdown
      ? [
          `Each page also has a Markdown copy under \`/${MARKDOWN_NAMESPACE}/\`, for example [Introduction](${root}${MARKDOWN_NAMESPACE}/${markdown}.md).`,
        ]
      : []),
    ...Array.from(
      sections,
      ([heading, links]) => `## ${heading}\n\n${links.join('\n')}`,
    ),
  ].join('\n\n');
}

// The getting-started guides import named regions from runnable examples.
// Use the same extraction as the website, not the MDX placeholder or entire file.
function expandExamples({body, imports}, resolveSource) {
  const examples = new Map();
  for (const [, name, region, source] of imports.matchAll(
    /^import (\w+) from ['"]!!example-source\?region=([\w-]+)!(@site\/[^'"]+)['"]/gm,
  )) {
    const file = resolveSource(source);
    examples.set(
      name,
      extractRegion(fs.readFileSync(file, 'utf8'), region, file),
    );
  }
  return body.replace(
    /^<CodeBlock\s+language="(\w+)"\s+title="([^"]+)">\s*\{(\w+)\}\s*<\/CodeBlock>/gm,
    (_, language, title, name) => {
      if (!examples.has(name)) {
        throw new Error(`Missing example source for ${name} in ${title}`);
      }
      return `\`${title}\`\n\n\`\`\`${language}\n${examples.get(name)}\n\`\`\``;
    },
  );
}

// An example that runs on the page of packages/lexical-website-astro.
const expandLiveExamples = (body, resolveSource) =>
  body.replace(
    /^<LiveExample file="([^"]+)".*$/gm,
    (_, name) =>
      `\`\`\`tsx title="${path.basename(name)}"\n${fs
        .readFileSync(
          resolveSource(`@site/../lexical-website-astro/src/examples/${name}`),
          'utf8',
        )
        .replace(/^\/\*\*[\s\S]*?\*\/\s*|^\/\/ \[\/?docs:.*\n/gm, '')
        .trim()}\n\`\`\``,
  );

function article(page, urls, resolveSource) {
  const {title, url, sourcePath} = page;
  const dir = path.dirname(sourcePath);
  function link(match, href) {
    const [file, anchor] = href.split('#');
    const target = urls.get(file) ?? urls.get(path.resolve(dir, file));
    if (target) {
      return `](${target}${anchor ? `#${anchor}` : ''})`;
    }
    if (/^(?:[.#/]|pathname:\/\/)/.test(href)) {
      return `](${new URL(href.replace(/^pathname:\/\//, ''), url).href})`;
    }
    return match;
  }

  // Only transform prose. Code fences can contain imports, JSX and literal links.
  function prose(text) {
    return text
      .replace(/^Defined in: \[.*$/gm, '')
      .replace(/^(#+ .+?) \{#[^}]+\}$/gm, '$1')
      .replace(/^:::([a-z]+)(.*)$/gm, '**$1$2**')
      .replace(/^:::$/gm, '')
      .replace(/^<TabItem .*label="([^"]+)">$/gm, '**$1**')
      .replace(/^<\/?(?:Tabs|TabItem|UpdateLifecycle)\b.*$/gm, '')
      .replace(
        /^<GettingStartedExample example="([^"]+)".*$/gm,
        '[Run example](/examples/$1/)',
      )
      .replace(/^<iframe .*?src="([^"?]+).*$/gm, '[Run example]($1)')
      .replace(/<a\s+[^>]*href="([^"]+)">\s*\{`([^`]+)`\}\s*<\/a>/g, '[$2]($1)')
      .replace(
        /<!--[\s\S]*?-->|<p align="center">[\s\S]*?<\/p>|^<a href=.*<img .*$/gm,
        '',
      )
      .replace(
        /^[ \t]*<\/?(?:details|summary|figure|figcaption|div|img|br|i|b)\b.*$/gm,
        '',
      )
      .replace(/<img [^>]*alt="([^"]+)"[^>]*>/g, '$1')
      .replace(/\[<img [^>]*>\]\[[^\]]+\]/g, '')
      .replace(/\[!\[([^\]]+)\]\([^)]+\)\]/g, '[$1]')
      .replace(/\]\(([^\s)]+)\)/g, link)
      .replace(/\n{3,}/g, '\n\n');
  }
  const text = expandLiveExamples(
    expandExamples(page, resolveSource),
    resolveSource,
  )
    .replaceAll('\r\n', '\n')
    .replace(/^# .+\n/, '')
    .replace(
      /^[ \t]*(?:\/\/|\{\/\*) highlight-(?:start|end|next-line)(?: \*\/\})?\n/gm,
      '',
    )
    .split(/(^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$)/m)
    .map((part, i) => (i % 2 ? part : prose(part)))
    .join('');
  return `# ${title}\n\nURL: ${url}\n\n${text.trim()}`;
}

export function writeLlmsFiles({
  outDir,
  pages,
  resolveSource,
  siteConfig,
  version,
}) {
  const root = new URL(siteConfig.baseUrl, siteConfig.url);
  const ordered = new Set();
  const index = documentationIndex(pages, version.sidebars.docs, root, ordered);
  // Include non-sidebar pages and API modules after the guides. Map both source
  // links and links by doc ID to the real permalink (e.g. /docs/serialization/).
  const urls = new Map();
  for (const [id, page] of pages) {
    urls.set(page.sourcePath, page.url);
    urls.set(new URL(`${version.path}/${id}`, root).href, page.url);
    ordered.add(page);
  }
  const articles = Array.from(ordered, page =>
    article(page, urls, resolveSource),
  );
  fs.writeFileSync(path.join(outDir, 'llms.txt'), index + '\n');
  fs.writeFileSync(
    path.join(outDir, 'llms-full.txt'),
    `# Lexical\n\n${articles.join('\n\n---\n\n')}\n`,
  );
}
