/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable no-console */

// Serves dist/ as Vercel would, with the redirects of vercel.json.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
};

/**
 * @param {number} [port] 0 for any
 * @param {string} [dist]
 */
export async function startServer(port = 0, dist = path.join(ROOT, 'dist')) {
  const {redirects} = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'),
  );
  const moved = new Map(
    redirects.flatMap(({destination, source}) => {
      // `{/}?` is a slash that can be there or not.
      const bare = source.replace(/\{\/\}\?$/, '');
      const paths = bare === source ? [source] : [bare, `${bare}/`];
      return paths.map(from => [from, destination]);
    }),
  );
  const isFile = file =>
    file.startsWith(dist + path.sep) &&
    fs.statSync(file, {throwIfNoEntry: false})?.isFile();
  const server = http.createServer((request, response) => {
    const {pathname, search} = new URL(request.url, 'http://localhost');
    const bare = pathname.replace(/(.)\/$/, '$1');
    // Astro makes no page whose name has to be encoded.
    const folder = path.join(dist, bare);
    if (moved.has(pathname)) {
      response.writeHead(307, {location: moved.get(pathname) + search}).end();
      return;
    }
    const file = [folder, `${folder}/index.html`, `${folder}.html`].find(
      isFile,
    );
    const found = file ?? path.join(dist, '404.html');
    response.writeHead(file ? 200 : 404, {
      'content-type': TYPES[path.extname(found)] ?? 'application/octet-stream',
    });
    fs.createReadStream(found).pipe(response);
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return {
    close: () => server.close(),
    origin: `http://127.0.0.1:${server.address().port}`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {origin} = await startServer(Number(process.argv[2] ?? 3002));
  console.log(origin);
}
