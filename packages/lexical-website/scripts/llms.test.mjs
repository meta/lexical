/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';

import {BUILD_DIR, startServer} from './serve-built-website.mjs';

test('the built site serves a short index and the full documentation', async t => {
  const server = await startServer();
  t.after(() => server.close());
  async function get(file) {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/${file}`,
    );
    assert.equal(response.status, 200, file);
    assert.match(response.headers.get('content-type'), /^text\/plain/);
    const text = await response.text();
    assert.match(text, /^# Lexical\n/);
    t.diagnostic(
      `${file}: ${response.status}, ${Buffer.byteLength(text)} bytes`,
    );
    return text;
  }

  const index = await get('llms.txt');
  const full = await get('llms-full.txt');
  const sitemap = readFileSync(path.join(BUILD_DIR, 'sitemap.xml'), 'utf8');
  const docs = new Set(
    Array.from(
      sitemap.matchAll(/<loc>(https:\/\/lexical\.dev\/docs\/[^<]+)<\/loc>/g),
      match => match[1],
    ),
  );
  // This interactive error decoder has no article text.
  docs.delete('https://lexical.dev/docs/error');
  const urls = Array.from(full.matchAll(/^URL: (\S+)$/gm), match => match[1]);
  assert.equal(urls.length, docs.size);
  assert.deepEqual(new Set(urls), docs);

  const links = Array.from(
    index.matchAll(/^- \[.+?\]\(([^)]+)\)/gm),
    match => match[1],
  );
  const indexed = new Set(links);
  assert.ok(indexed.has('https://lexical.dev/llms-full.txt'));
  assert.ok(
    indexed.has('https://lexical.dev/docs/getting-started/quick-start'),
  );
  assert.ok(indexed.has('https://lexical.dev/docs/serialization/'));
  assert.ok(!indexed.has('https://lexical.dev/docs/api/modules/lexical'));
  assert.ok(!indexed.has('https://lexical.dev/docs/collaboration/y'));
  for (const link of links) {
    assert.ok(
      docs.has(link) || link === 'https://lexical.dev/llms-full.txt',
      link,
    );
  }
  t.diagnostic(`${links.length} index links, ${urls.length} documents`);
  assert.ok(
    full.includes(
      "editor.setRootElement(document.getElementById('lexical-editor'));",
    ),
  );
  assert.ok(
    full.includes(
      '[Getting Started with React](https://lexical.dev/docs/getting-started/react)',
    ),
  );
  for (const [, target] of full.matchAll(
    /\]\((https:\/\/lexical\.dev\/docs\/[^)#\s]+)/g,
  )) {
    assert.ok(docs.has(target), target);
  }
  assert.ok(full.includes('### DecoratorNode'));
  assert.ok(
    !/<(?:TabItem|CodeBlock|GettingStartedExample|LiveExample)|@site\/|\{#|^:::|!!example-source|\/\/ highlight-next-line/m.test(
      full,
    ),
  );
});
