/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import fs from 'node:fs';

const STATIC = '../lexical-website/static';

/** Keeps an image's place until it loads. */
function sizeOf(src: string): string {
  if (!/^\/img\/.*\.(?:png|svg)$/.test(src)) {
    return '';
  }
  const file = fs.readFileSync(STATIC + src);
  const [width, height] = src.endsWith('.png')
    ? [file.readUInt32BE(16), file.readUInt32BE(20)]
    : ['width', 'height'].map(name =>
        Math.floor(
          Number(
            new RegExp(`<svg[^>]* ${name}="([\\d.]+)"`).exec(
              file.toString(),
            )?.[1],
          ),
        ),
      );
  return width && height ? ` width="${width}" height="${height}"` : '';
}

const textOf = (html: string) =>
  html
    .split('<')
    .map(part => part.slice(part.indexOf('>') + 1))
    .join('')
    .trim();

const EXTERNAL = /^(?:https?:)?\/\//;

/** What the Docusaurus site's Markdown has besides plain HTML. */
export const finish = (html: string): string =>
  html
    // An id that a guide gives to a heading comes before it.
    .replace(
      /(?:<p>)?<a id="([^"]+)"><\/a>(?:<\/p>)?\s*<h([1-6])(?: id="[^"]*")?/g,
      '<h$2 id="$1"',
    )
    .replace(
      /<h([2-6]) id="([^"]+)">([\s\S]*?)<\/h\1>/g,
      (_, level, id, content) => {
        const label = `Direct link to ${textOf(content)}`;
        return `<h${level} class="anchor" id="${id}">${content}<a href="#${id}" class="hash-link" aria-label="${label}" title="${label}" translate="no">\u200b</a></h${level}>`;
      },
    )
    .replace(
      /<a ([^>]*?)href="([^"]*)"([^>]*)>/g,
      (link, before, href, after) =>
        EXTERNAL.test(href) && !link.includes('target=')
          ? `<a ${before}href="${href}"${after} target="_blank" rel="noopener noreferrer">`
          : link,
    )
    .replaceAll('<details>', '<details class="alert alert--info">')
    .replaceAll('</summary>', '</summary><div class="details-content">')
    .replaceAll('</details>', '</div></details>')
    .replace(
      /<img (?![^>]*(?:loading|width)=)([^>]*?src="([^"]*)")/g,
      (_, attributes, src) => `<img loading="lazy"${sizeOf(src)} ${attributes}`,
    );

export interface TocItem {
  children: TocItem[];
  html: string;
  id: string;
}

/** The second and third level headings of finished HTML. */
export function tocOf(html: string): TocItem[] {
  const toc: TocItem[] = [];
  // Third level ones go under the second level one before them, if any.
  let parent: TocItem | undefined;
  for (const [, level, id, content] of html.matchAll(
    /<h([23]) class="anchor" id="([^"]+)">([\s\S]*?)<a href="#[^"]*" class="hash-link"/g,
  )) {
    const item = {
      children: [],
      html: content.replace(/<\/?a\b[^>]*>/g, ''),
      id,
    };
    if (level === '3' && parent) {
      parent.children.push(item);
    } else {
      toc.push(item);
      parent = level === '2' ? item : parent;
    }
  }
  return toc;
}
