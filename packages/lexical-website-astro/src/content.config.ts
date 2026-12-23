/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {glob} from 'astro/loaders';
import {z} from 'astro/zod';
import {defineCollection} from 'astro:content';

import {apiLoader} from './lib/api-loader';

export const collections = {
  api: defineCollection({loader: apiLoader()}),
  docs: defineCollection({
    loader: glob({
      base: './.generated/guides',
      generateId: ({data, entry}) =>
        typeof data.url === 'string'
          ? data.url.slice(1)
          : entry.replace(/\.mdx$/, ''),
      pattern: '**/*.mdx',
    }),
    schema: z.object({
      description: z.string().optional(),
      /** The title in Markdown, when it has code in it. */
      heading: z.string().optional(),
      sidebar_label: z.string().optional(),
      /** Path of the source file in the repository, for "Edit this page". */
      source: z.string(),
      title: z.string(),
      /** The path the page is published at. */
      url: z.string(),
    }),
  }),
};
