/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable no-console */

// Checks a build in dist/: every page, link and anchor, the old site's links,
// and in a browser the search, the editors and what each page downloads.
//
//   pnpm run build && pnpm run test-site

import {chromium} from '@playwright/test';
import {globSync} from 'glob';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {startServer} from './serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = name =>
  JSON.parse(fs.readFileSync(path.join(ROOT, '.generated', name), 'utf8'));
const api = readJson('api.json');
const oldAnchors = readJson('old-anchors.json');
const guides = globSync('**/*.mdx', {
  cwd: path.join(ROOT, '.generated/guides'),
}).map(file => {
  const text = fs.readFileSync(
    path.join(ROOT, '.generated/guides', file),
    'utf8',
  );
  return JSON.parse(/^url: (.*)$/m.exec(text)[1]);
});

const {close, origin} = await startServer();
let failures = 0;
function report(name, problems, detail = '') {
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name} ${detail}`);
  for (const problem of problems.slice(0, 20)) {
    console.log(`       ${problem}`);
  }
  if (problems.length > 20) {
    console.log(`       and ${problems.length - 20} more`);
  }
  failures += problems.length;
}

const pageUrls = [
  '/',
  '/community',
  '/gallery',
  '/search',
  '/docs/api',
  '/docs/api/modules',
  ...guides,
  ...[...api.modules, ...api.entries].map(({url}) => url),
];
const files = [
  '/llms.txt',
  '/llms-full.txt',
  '/sitemap-index.xml',
  '/img/opengraph-image.png',
  ...pageUrls
    .filter(url => url.startsWith('/docs/'))
    .map(url => `/llms${url}.md`),
];
const pages = new Map();
const missing = [];
for (const url of [...pageUrls, ...files]) {
  const response = await fetch(origin + url);
  if (response.status !== 200 || response.redirected) {
    missing.push(`${response.status} ${url}`);
  }
  if (pageUrls.includes(url)) {
    pages.set(url, await response.text());
  }
}
report('every page is there', missing, `(${pageUrls.length + files.length})`);

const unknown = await fetch(`${origin}/docs/no-such-page`);
report(
  'an unknown page is a 404 that says so',
  unknown.status === 404 && (await unknown.text()).includes('Page Not Found')
    ? []
    : [`got ${unknown.status}`],
);

report(
  'every type in the API reference is there',
  api.entries
    .filter(
      ({code = '', members, signatures}) =>
        /= (?:undefined)?;/.test(code) ||
        (!code && !signatures) ||
        members?.some(member => member.signatures.length === 0),
    )
    .map(({url}) => url),
);
report(
  'no license is shown as a description',
  Array.from(pages)
    .filter(([, html]) => html.includes('Copyright (c)'))
    .map(([url]) => url),
);

const leftovers = [];
for (const url of [...guides, ...api.entries.map(entry => entry.url)]) {
  const text = await (await fetch(`${origin}/llms${url}.md`)).text();
  const prose = text
    .replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm, '')
    .replace(/`[^`\n]*`/g, '');
  const found =
    /highlight-(?:next-line|start|end)/.exec(text) ??
    /<\/?(?:Callout|Tabs?|Mermaid|GettingStartedExample|UpdateLifecycle)\b/.exec(
      prose,
    );
  if (found) {
    leftovers.push(`/llms${url}.md has ${found[0]}`);
  }
  if (url !== '/docs/error' && prose.length < 60) {
    leftovers.push(`/llms${url}.md is empty`);
  }
  for (const [, link] of prose.matchAll(/\]\(([^)\s]+)/g)) {
    if (!URL.canParse(link) && !link.startsWith('#')) {
      leftovers.push(`/llms${url}.md links to ${link}`);
    }
  }
}
report('the Markdown copies are plain Markdown', leftovers);

const decode = text =>
  text
    .replace(/&#(x?)([\da-f]+);/gi, (_, hex, digits) =>
      String.fromCodePoint(parseInt(digits, hex ? 16 : 10)),
    )
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
const idsOf = html =>
  new Set(Array.from(html.matchAll(/\sid="([^"]*)"/g), ([, id]) => decode(id)));
const ids = new Map(Array.from(pages, ([url, html]) => [url, idsOf(html)]));
const broken = new Set();
const others = new Map();
for (const [url, html] of pages) {
  for (const [, raw] of html.matchAll(
    /<(?:a|img|iframe)\s[^>]*?(?:href|src)="([^"]*)"/g,
  )) {
    const link = new URL(decode(raw), new URL(url, origin));
    if (link.origin !== origin) {
      continue;
    }
    const target = link.pathname;
    const hash = decodeURIComponent(link.hash.slice(1));
    if (ids.has(target)) {
      if (hash && !ids.get(target).has(hash)) {
        broken.add(`${url} -> ${raw} (no such anchor)`);
      }
      continue;
    }
    if (!others.has(target)) {
      const response = await fetch(origin + target);
      others.set(
        target,
        response.status !== 200
          ? String(response.status)
          : response.redirected
            ? `redirects to ${new URL(response.url).pathname}`
            : null,
      );
    }
    if (others.get(target)) {
      broken.add(`${url} -> ${raw} (${others.get(target)})`);
    }
  }
}
report('every link and anchor', [...broken]);

const lost = [];
let count = 0;
for (const [page, anchors] of Object.entries(oldAnchors)) {
  for (const [anchor, target] of Object.entries(anchors)) {
    const [url, hash] = target.split('#');
    count++;
    if (!ids.has(url) || (hash && !ids.get(url).has(hash))) {
      lost.push(`${page}#${anchor} -> ${target}`);
    }
  }
}
report('every old API anchor has a place', lost, `(${count})`);

const browser = await chromium.launch();
async function open(url, options) {
  const page = await browser.newPage(options);
  const seen = {problems: [], requests: []};
  page.on('console', message => {
    if (message.type() === 'error') {
      seen.problems.push(`${url}: ${message.text()}`);
    }
  });
  page.on('pageerror', error => seen.problems.push(`${url}: ${error.message}`));
  page.on('request', request => seen.requests.push(request.url()));
  // Only this site: avatars and badges come from elsewhere.
  await page.route('**/*', route =>
    route.request().url().startsWith(origin) ||
    !/^http/.test(route.request().url())
      ? route.continue()
      : route.fulfill({body: ''}),
  );
  await page.goto(origin + url, {waitUntil: 'networkidle'});
  return {...seen, page};
}

const landed = [];
for (const [from, to] of [
  [
    '/docs/api/modules/lexical#createeditor',
    '/docs/api/modules/lexical/createEditor',
  ],
  [
    '/docs/api/modules/lexical#getwritable-3',
    '/docs/api/modules/lexical/LexicalNode#getWritable',
  ],
  [
    '/docs/api/modules/lexical#clone',
    '/docs/api/modules/lexical/DecoratorNode#clone',
  ],
  [
    '/docs/api/modules/lexical_link#constructor',
    '/docs/api/modules/lexical_link/AutoLinkNode#constructor',
  ],
  // More of them than there are: the first.
  [
    '/docs/api/modules/lexical#getwritable-99',
    '/docs/api/modules/lexical/DecoratorNode#getWritable',
  ],
]) {
  const {page} = await open(from);
  await page.waitForURL(origin + to, {timeout: 5000}).catch(() => {});
  if (page.url() !== origin + to) {
    landed.push(`${from} -> ${page.url().slice(origin.length)}, not ${to}`);
  }
  await page.close();
}
report('old links land in the browser', landed);

const search = await open('/docs/intro');
report(
  'search loads only when it opens',
  search.requests.filter(url => /pagefind/.test(url)),
);
await search.page.keyboard.press('Control+k');
for (const [query, expected] of [
  ['createEditor', '/docs/api/modules/lexical/createEditor'],
  ['$getRoot', '/docs/api/modules/lexical/$getRoot'],
  ['LexicalExtension', '/docs/api/modules/lexical/LexicalExtension'],
  ['Signal', '/docs/api/modules/lexical_extension/Signal-type'],
  ['node cloning', '/docs/concepts/node-cloning'],
  ['markdown', '/docs/serialization/markdown-mdast'],
  ['getting started', '/docs/getting-started/react'],
]) {
  await search.page.getByRole('combobox', {name: 'Search'}).fill(query);
  const first = search.page.locator('.search-hit').first();
  await search.page
    .waitForFunction(
      url =>
        document.querySelector('.search-hit')?.getAttribute('href') === url,
      expected,
      {timeout: 10_000},
    )
    .catch(() => {});
  const found = await first.getAttribute('href');
  report(
    `search finds "${query}" first`,
    found === expected ? [] : [`found ${found}`],
  );
}
await search.page.close();

const copied = await open('/docs/intro', {
  permissions: ['clipboard-read', 'clipboard-write'],
});
await copied.page
  .getByRole('button', {name: 'Copy this page as Markdown'})
  .filter({visible: true})
  .click();
await copied.page.getByRole('menuitem', {name: 'Copy as Markdown'}).click();
await copied.page
  .getByText('Copied!')
  .waitFor({timeout: 5000})
  .catch(() => {});
const clipboard = await copied.page.evaluate(() =>
  navigator.clipboard.readText(),
);
report(
  '"Copy page" copies the Markdown',
  clipboard.startsWith('# Introduction') ? [] : [clipboard.slice(0, 80)],
);
await copied.page.close();

const home = await open('/');
const editors = [];
for (const name of [
  'website-toolbar',
  'website-notion',
  'website-chat',
  'website-rich-input',
  'agent-example',
]) {
  const example = home.page.locator(`[data-example="${name}"]`);
  await example.scrollIntoViewIfNeeded();
  const input = example.locator('[contenteditable=true]').last();
  try {
    await input.click({timeout: 15_000});
    await home.page.keyboard.type('typed here');
    if (!(await input.innerText()).includes('typed here')) {
      editors.push(`${name}: the text did not arrive`);
    }
  } catch (error) {
    editors.push(`${name}: ${error.message.split('\n')[0]}`);
  }
  if (await example.locator('[data-example-error]').count()) {
    editors.push(`${name}: crashed`);
  }
}
report('the editors on the home page take text', editors);
report('no errors on the home page', home.problems);
await home.page.close();

const gallery = await open('/gallery?tags=collab');
const cards = gallery.page.locator('main .card');
const filters = [];
if ((await cards.count()) !== 1) {
  filters.push(`?tags=collab shows ${await cards.count()} examples`);
}
await gallery.page.locator('label', {hasText: 'Collab'}).first().click();
await gallery.page.getByPlaceholder('Search for plugin').fill('table');
if (
  (await cards.count()) !== 2 ||
  !gallery.page.url().includes('title=table')
) {
  filters.push(`"table" shows ${await cards.count()} at ${gallery.page.url()}`);
}
report('the gallery filters by its address', [...filters, ...gallery.problems]);
await gallery.page.close();

const decoder = await open('/docs/error?code=5&v=table');
const message = await decoder.page.locator('.markdown').innerText();
report(
  'the error decoder shows a message',
  message.includes('Error code #5\n') && message.includes('type "table"')
    ? decoder.problems
    : [message],
);
await decoder.page.close();

const errors = [];
const extra = [];
for (const url of [
  '/community',
  '/docs/intro',
  '/docs/concepts/nodes',
  '/docs/concepts/updates',
  '/docs/getting-started/react',
  '/docs/api',
  '/docs/api/modules/lexical',
  '/docs/api/modules/lexical/LexicalNode',
]) {
  const {page, problems, requests} = await open(url);
  errors.push(...problems);
  const scripts = requests.filter(
    request => /\.m?js$/.test(request) && !request.includes('/examples/'),
  );
  for (const script of scripts) {
    const text = await (await fetch(script)).text();
    for (const library of [
      'data-lexical-editor',
      'react.transitional.element',
    ]) {
      if (text.includes(library)) {
        extra.push(`${url}: ${library} in ${path.basename(script)}`);
      }
    }
  }
  await page.close();
}
report('no errors on other pages', errors);
report('pages without them load no React and no Lexical', extra);

const phone = await open('/docs/concepts/nodes', {
  viewport: {height: 844, width: 390},
});
await phone.page
  .getByRole('button', {name: /navigation/})
  .first()
  .click();
const drawer = phone.page.locator('.navbar-sidebar');
const menu = [];
try {
  await drawer.getByRole('link', {name: 'Node Cloning'}).click({trial: true});
  await drawer.getByRole('button', {name: 'Extensions'}).click();
  await drawer.getByRole('link', {name: 'Signals'}).click({trial: true});
  await drawer.getByRole('button', {name: 'Back to main menu'}).click();
  await drawer.getByRole('link', {name: 'Community'}).click();
  await phone.page.waitForURL(`${origin}/community`, {timeout: 5000});
} catch (error) {
  menu.push(error.message.split('\n')[0]);
}
report('the menu works on a phone', [...menu, ...phone.problems]);

const docs = await open('/docs/concepts/nodes');
const controls = [];
const check = async (name, action, expression) => {
  try {
    await action();
    await docs.page.waitForFunction(expression, null, {timeout: 3000});
  } catch (error) {
    controls.push(`${name}: ${error.message.split('\n')[0]}`);
  }
};
await check(
  'the sidebar shows the page',
  () => {},
  `document.querySelector('.doc-sidebar .menu__link--active[aria-current=page]')?.textContent.trim() === 'Nodes'`,
);
await check(
  'one category is open at a time',
  () =>
    docs.page
      .locator('.doc-sidebar')
      .getByRole('button', {name: 'Extensions'})
      .click(),
  `document.querySelectorAll('.doc-sidebar .menu > ul > li > :first-child [aria-expanded=true]').length === 1`,
);
await check(
  'the sidebar hides',
  () => docs.page.getByRole('button', {name: 'Collapse sidebar'}).click(),
  `document.querySelector('.doc-sidebar').offsetWidth < 60`,
);
await check(
  'dark mode is kept',
  async () => {
    await docs.page
      .locator('.color-mode-toggle button')
      .filter({visible: true})
      .click();
    await docs.page.reload();
  },
  `document.documentElement.dataset.theme === 'dark' && document.querySelector('.doc-sidebar').offsetWidth < 60`,
);
await check(
  'copied code is the code',
  async () => {
    await docs.page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    await docs.page.goto(`${origin}/docs/extensions/migration`);
    const block = docs.page.locator('.theme-code-block').first();
    await block.hover();
    await block.getByRole('button', {name: 'Copy code'}).click();
    if (
      /\n\s*\n\s*\n/.test(
        await docs.page.evaluate(() => navigator.clipboard.readText()),
      )
    ) {
      throw new Error('it has blank lines of its own');
    }
  },
  'true',
);
await check(
  'a diagram leaves the heading of the address in place',
  () => docs.page.goto(`${origin}/docs/concepts/transforms#preconditions`),
  `document.querySelector('.mermaid svg') && document.getElementById('preconditions').getBoundingClientRect().top >= 0`,
);
report('the controls of the docs work', [...controls, ...docs.problems]);
await docs.page.close();

const wide = [];
for (const url of [
  '/',
  '/community',
  '/gallery',
  '/docs/concepts/nodes',
  '/docs/api/modules/lexical/LexicalNode',
]) {
  const {page} = await open(url, {viewport: {height: 844, width: 390}});
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (over > 0) {
    wide.push(`${url}: ${over}px too wide`);
  }
  await page.close();
}
report('no page is wider than a phone', wide);

await browser.close();
close();
process.exitCode = failures > 0 ? 1 : 0;
