/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ApiData} from './api-types';
import type {Loader, LoaderContext} from 'astro/loaders';

import {readFile} from 'node:fs/promises';

import {REPO_URL} from './site.mjs';

/**
 * Loads the API reference as one collection entry per page (a module or an
 * export), with the Markdown in it rendered as the guides' is. A page that
 * did not change comes from Astro's cache.
 */
export function apiLoader(): Loader {
  return {
    async load({
      config,
      generateDigest,
      logger,
      renderMarkdown,
      store,
    }: LoaderContext) {
      const file = new URL('./.generated/api.json', config.root);
      const {entries, modules}: ApiData = JSON.parse(
        await readFile(file, 'utf8'),
      );
      const render = async (value: unknown, key = ''): Promise<unknown> => {
        if (typeof value === 'string') {
          return /^(?:doc|summary|md)$/.test(key) && value.trim() !== ''
            ? (await renderMarkdown(value)).html
            : value;
        }
        if (Array.isArray(value)) {
          return Promise.all(value.map(item => render(item)));
        }
        if (value === null || typeof value !== 'object') {
          return value;
        }
        return Object.fromEntries(
          await Promise.all(
            Object.entries(value).map(async ([name, inner]) => [
              name,
              await render(inner, name),
            ]),
          ),
        );
      };
      const readme = await readFile(
        new URL('../../README.md', config.root),
        'utf8',
      );
      const pages = [
        {
          // Its links are to files of the repository.
          doc: readme.replace(
            /\]\(\.?\/?(?![a-z]+:|#)/g,
            `](${REPO_URL}/blob/main/`,
          ),
          page: 'readme',
          url: '/docs/api',
        },
        ...modules.map(module => ({...module, page: 'module'})),
        ...entries.map(entry => ({...entry, page: 'entry'})),
      ];
      const seen = new Set<string>();
      let rendered = 0;
      for (const page of pages) {
        const id = page.url.slice(1);
        const digest = generateDigest({...page});
        seen.add(id);
        if (store.get(id)?.digest !== digest) {
          const data = (await render(page)) as Record<string, unknown>;
          store.set({data, digest, id});
          rendered++;
        }
      }
      for (const id of store.keys()) {
        if (!seen.has(id)) {
          store.delete(id);
        }
      }
      logger.info(`${pages.length} API pages, ${rendered} rendered`);
    },
    name: 'lexical-api',
  };
}
