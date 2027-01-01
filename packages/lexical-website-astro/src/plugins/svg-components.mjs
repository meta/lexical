/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import fs from 'node:fs';
import path from 'node:path';

const PREFIX = '\0svg-component:';
// Bigger ones are images, so that they aren't in the page.
const MAX_INLINE = 20_000;

/**
 * An SVG that a React component of the Docusaurus site imports is a React
 * component there. Everywhere else Astro has its own.
 */
export const svgComponents = () => ({
  enforce: 'pre',
  load(id) {
    if (!id.startsWith(PREFIX)) {
      return undefined;
    }
    const file = id.slice(PREFIX.length, -'.jsx'.length);
    const svg = fs.readFileSync(file, 'utf8');
    const [, attributes, content] = /<svg([^>]*)>([\s\S]*)<\/svg>/.exec(svg);
    const props = Object.fromEntries(
      Array.from(
        attributes.matchAll(/([\w:-]+)="([^"]*)"/g),
        ([, name, value]) => [
          name === 'class'
            ? 'className'
            : name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()),
          value,
        ],
      ),
    );
    const start = `import {createElement} from 'react';\nexport default props => createElement(`;
    return svg.length > MAX_INLINE
      ? `${start}'img', {alt: '', height: ${JSON.stringify(props.height)}, src: '/img/${path.basename(file)}', width: ${JSON.stringify(props.width)}, ...props});`
      : `${start}'svg', {...${JSON.stringify(props)}, dangerouslySetInnerHTML: {__html: ${JSON.stringify(content)}}, ...props});`;
  },
  name: 'svg-components',
  resolveId(source, importer) {
    return source.endsWith('.svg') && importer?.endsWith('.tsx')
      ? `${PREFIX}${source.replace(/^@site/, path.resolve('../lexical-website'))}.jsx`
      : undefined;
  },
});
