/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {apiData, oldAnchors} from './api.mjs';
import {DOCS, EXAMPLES, writeGuides} from './guides.mjs';

const OUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../.generated',
);

let api;
let sources;

const writeJson = (name, data) =>
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(data));

/**
 * Writes what the pages are made of into `.generated`: the API reference from
 * the packages' source, and the guides with their sidebar.
 */
export async function generate() {
  fs.mkdirSync(OUT, {recursive: true});
  api = await apiData();
  writeJson('api.json', api);
  writeJson('old-anchors.json', oldAnchors(api));
  const {files, nav} = writeGuides(path.join(OUT, 'guides'), api);
  sources = files;
  writeJson('nav.json', nav);
}

/**
 * While the dev server runs, a guide that changes is written again. One that
 * is new, or gone, takes a restart to reach the sidebar.
 */
export function guides() {
  return {
    hooks: {
      'astro:build:done': async ({dir, logger}) => {
        const {createIndex} = await import('pagefind');
        const {index} = await createIndex();
        const {page_count: pages} = await index.addDirectory({
          path: fileURLToPath(dir),
        });
        await index.writeFiles({
          outputPath: fileURLToPath(new URL('pagefind/', dir)),
        });
        logger.info(`${pages} pages in the search index`);
      },
      'astro:build:start': () => {
        // The other site's build leaves its own Markdown copies in the folder
        // that both build from, where they would replace this site's.
        fs.rmSync(path.join(DOCS, '../static/llms'), {
          force: true,
          recursive: true,
        });
      },
      'astro:server:setup': ({logger, server}) => {
        const folders = [DOCS, EXAMPLES];
        server.watcher.add([...folders, ...sources]);
        server.watcher.on('all', (_, file) => {
          if (
            sources.includes(file) ||
            folders.some(folder => file.startsWith(folder + path.sep))
          ) {
            try {
              writeGuides(path.join(OUT, 'guides'), api);
            } catch (error) {
              logger.error(String(error));
            }
          }
        });
      },
    },
    name: 'guides',
  };
}
