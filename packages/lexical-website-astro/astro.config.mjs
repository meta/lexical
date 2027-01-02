/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {satteri} from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import {
  defineConfig,
  fontProviders,
  passthroughImageService,
} from 'astro/config';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import moduleResolution from '../../scripts/vite/viteModuleResolution.ts';
import {pureAnnotations} from '../lexical-compiler/src/passes/pureAnnotations.mjs';
import {generate, guides} from './scripts/generate.mjs';
import {SITE_URL, STACKBLITZ_PREFIX} from './src/lib/site.mjs';
import {autoImport, code} from './src/plugins/markdown.mjs';
import {svgComponents} from './src/plugins/svg-components.mjs';

const require = createRequire(import.meta.url);
const {version} = require('./package.json');

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(root, '../..');

const current = path.join(repo, 'packages/lexical-website');

await generate();

/** A font from npm, whose file holds all its weights. */
const font = (name, cssVariable, weight, fallbacks) => ({
  cssVariable,
  fallbacks,
  name,
  options: {
    variants: [
      {
        src: [
          require.resolve(
            `@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`,
          ),
        ],
        style: 'normal',
        weight,
      },
    ],
  },
  provider: fontProviders.local(),
});

export default defineConfig({
  // The default drops the space between a word and a link on the next line.
  compressHTML: true,

  fonts: [
    font('mona-sans', '--text-font', '200 900', ['system-ui', 'sans-serif']),
    font('commit-mono', '--code-font', '200 700', [
      'ui-monospace',
      'monospace',
    ]),
  ],

  // Nothing here needs sharp, which this repository replaces with a stub.
  image: {service: passthroughImageService()},

  integrations: [
    react(),
    mdx(),
    sitemap({filter: page => !/\/(?:search|404)\/?$/.test(page)}),
    guides(),
  ],

  markdown: {
    processor: satteri({mdastPlugins: [code, autoImport]}),
    smartypants: false,
    // Done by the plugin, as the Docusaurus site does it.
    syntaxHighlight: false,
  },
  prefetch: {defaultStrategy: 'hover', prefetchAll: true},
  // The Docusaurus site's images, and the example apps built for its pages.
  publicDir: '../lexical-website/static',
  site: SITE_URL,
  trailingSlash: 'never',
  vite: {
    define: {
      __DEV__: 'false',
      'import.meta.env.STACKBLITZ_PREFIX': JSON.stringify(STACKBLITZ_PREFIX),
      'process.env.FB_INTERNAL': "''",
      'process.env.IS_PREACT': 'false',
      'process.env.LEXICAL_VERSION': JSON.stringify(`${version}+git`),
    },
    plugins: [
      tailwindcss(),
      svgComponents(),
      // Lexical comes from this checkout's source, not from a build of it.
      pureAnnotations({inline: true, strict: true}),
    ],
    resolve: {
      alias: [
        ...moduleResolution('source'),
        {find: /^@examples\/([^/]+)/, replacement: `${repo}/examples/$1/src`},
        // The Docusaurus site's components, with stand-ins for what they take from
        // Docusaurus.
        {find: '@site', replacement: current},
        {
          find: /^@(?:docusaurus|theme)\/(\w[\w-]*)$/,
          replacement: path.join(root, 'src/docusaurus/$1'),
        },
      ],
      // One copy each, whichever folder the import is in.
      dedupe: ['@huggingface/transformers', 'react', 'react-dom'],
    },
  },
});
