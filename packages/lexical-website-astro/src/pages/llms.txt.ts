/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {RawItem} from '../lib/nav';
import type {APIRoute} from 'astro';

import {getCollection} from 'astro:content';

import nav from '../../.generated/nav.json';
import {modules} from '../lib/api';
import {SITE_URL} from '../lib/site.mjs';

const link = (title: string, url: string, note?: string) =>
  `- [${title}](${SITE_URL}/llms${url}.md)${note ? `: ${note}` : ''}`;

/** The guides in the sidebar's order, under its headings. */
export const GET: APIRoute = async () => {
  const guides = new Map(
    (await getCollection('docs')).map(({data, id}) => [`/${id}`, data]),
  );
  const guideLinks = (items: RawItem[]): string[] =>
    items.flatMap(({items: inner, url}) => {
      const guide = guides.get(url ?? '');
      return inner
        ? guideLinks(inner)
        : guide && url
          ? [link(guide.title, url, guide.description)]
          : [];
    });
  const section = (title: string, lines: string[]) =>
    `## ${title}\n\n${lines.join('\n')}`;
  const items: RawItem[] = nav;
  const text = [
    '# Lexical',
    '> Lexical is an extensible text editor framework for the web. Its core works with or without React.',
    'These links are to Markdown copies of the pages. The page itself has the same address without `/llms` and `.md`.',
    section('Overview', [
      `- [Full documentation](${SITE_URL}/llms-full.txt): All guides, package documentation and API reference in one file.`,
      ...guideLinks(items.filter(({url}) => url)),
    ]),
    ...items
      .filter(({url}) => !url)
      .map(({items: inner = [], label = ''}) =>
        section(label, guideLinks(inner)),
      ),
    section(
      'API reference',
      modules.map(({groups, name, url}) => {
        const count = groups.flatMap(group => group.items).length;
        return link(name, url, `${count} export${count === 1 ? '' : 's'}`);
      }),
    ),
  ];
  return new Response(`${text.join('\n\n')}\n`);
};
