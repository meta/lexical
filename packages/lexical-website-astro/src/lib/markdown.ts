/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {
  ApiData,
  ApiEntry,
  ApiModule,
  Param,
  Signature,
  Tag,
} from './api-types';

import {type CollectionEntry, getCollection} from 'astro:content';

import readme from '../../../../README.md?raw';
import data from '../../.generated/api.json';
import {SITE_URL} from './site.mjs';

/** The API reference before its Markdown is rendered. */
const api = data as unknown as ApiData;

export interface MarkdownPage {
  /** The page's path, without the leading slash. */
  id: string;
  title: string;
  text: string;
}

const NAMES: Record<string, string> = {
  caution: 'Caution',
  info: 'Info',
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
};

/** The code of a live example: all of it once, and after that only its part. */
function liveExamples(body: string): string {
  const seen = new Set<string>();
  return body.replace(
    /^(```\w+ title="[^"]*") live="([^"]*)"(?: part="(\d+)-(\d+)")?\n([\s\S]*?)^```$/gm,
    (_, start, file, first, last, code) => {
      const lines = code.split('\n');
      const shown =
        seen.has(file) && first
          ? `${lines.slice(first - 1, last).join('\n')}\n`
          : code;
      seen.add(file);
      return `${start}\n${shown}\`\`\``;
    },
  );
}

/** A guide's Markdown without the components that only its page can show. */
function plain(body: string): string {
  return liveExamples(body)
    .split(/(^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$)/m)
    .map((part, index) =>
      index % 2
        ? part.replace(
            /^[ \t]*(?:\/\/|\{\/\*) highlight-(?:start|end|next-line)(?: \*\/\})?\n/gm,
            '',
          )
        : part
            .replace(
              /^[ \t]*<Callout type="(\w+)"(?: title="([^"]*)")?>$/gm,
              (_, type, title) =>
                `**${title ? `${NAMES[type]}: ${title}` : NAMES[type]}**`,
            )
            .replace(/^[ \t]*<Tab label="([^"]+)">$/gm, '**$1**')
            .replace(
              /^<GettingStartedExample example="([^"]+)".*$/gm,
              `[Run example](${SITE_URL}/examples/$1/)`,
            )
            .replace(
              /^<iframe .*?src="([^"]+).*$/gm,
              (_, src) => `[Run example](${new URL(src, SITE_URL)})`,
            )
            .replace(
              /<a\b[^>]*\bhref="([^"]+)"[^>]*>\s*\{`([^`]*)`\}\s*<\/a>/g,
              '[$2]($1)',
            )
            .replace(
              /<img\b[^>]*>/g,
              image => /\balt="([^"]*)"/.exec(image)?.[1] ?? '',
            )
            .replace(/^[ \t]*<\/?(?:Callout|Tabs?|UpdateLifecycle)\b.*$/gm, '')
            // A line of HTML keeps its text.
            .replace(
              /^[ \t]*<\/?(?:details|summary|figure|figcaption|div|p|br|i|b)\b.*$/gm,
              line =>
                line
                  .split('<')
                  .map(text => text.slice(text.indexOf('>') + 1))
                  .join(''),
            )
            .replace(/<a id="[^"]*"><\/a>/g, '')
            .replace(/\]\((\/[^\s)]*)\)/g, `](${SITE_URL}$1)`),
    )
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const page = (id: string, title: string, text: string): MarkdownPage => ({
  id,
  text: `# ${title}\n\nURL: ${SITE_URL}/${id}\n\n${text}\n`,
  title,
});

/** The API reference's front page and its list of modules. */
export const apiPages = [
  page('docs/api', '@lexical/monorepo', plain(readme)),
  page(
    'docs/api/modules',
    'Modules',
    api.modules
      .map(({name, url}) => `- [${name}](${SITE_URL}${url})`)
      .join('\n'),
  ),
];

const guidePage = ({body = '', data: {title}, id}: CollectionEntry<'docs'>) =>
  page(id, title, plain(body));

const list = (lines: (string | undefined | false)[]) =>
  lines.filter(Boolean).join('\n\n');
const code = (text: string) => `\`\`\`ts\n${text}\n\`\`\``;

/** What is documented about a function, or a member of a class. */
function signatureText({code: text, doc, params, returns, tags}: Signature) {
  return list([
    code(text),
    doc,
    fields(params),
    returns?.doc && `Returns: ${returns.doc}`,
    ...tags.map(tagText),
  ]);
}

function fields(params: Param[] = []) {
  const documented = params.filter(param => param.doc);
  return (
    documented.length > 0 &&
    documented.map(({doc, name}) => `- \`${name}\`: ${doc}`).join('\n')
  );
}

const tagText = ({md, tag}: Tag) =>
  `**${tag}**${md && (md.startsWith('```') ? '\n\n' : ': ')}${md}`;

function entryPage(entry: ApiEntry) {
  const {members = [], signatures = []} = entry;
  const text = list([
    `${/^[aeiou]/.test(entry.kind) ? 'An' : 'A'} ${entry.kind} of \`${entry.module}\`.`,
    entry.code && code(entry.code),
    entry.doc,
    fields(entry.fields),
    entry.returns?.doc && `Returns: ${entry.returns.doc}`,
    ...signatures.map(signatureText),
    ...entry.tags.map(tagText),
    ...members.map(member =>
      list([
        `## ${member.name}`,
        member.doc,
        ...member.signatures.map(signature =>
          signatureText({
            ...signature,
            code: `${member.static ? 'static ' : ''}${signature.code}`,
          }),
        ),
      ]),
    ),
  ]);
  return page(entry.url.slice(1), entry.name, plain(text));
}

function modulePage(module: ApiModule) {
  const text = list([
    module.doc,
    ...module.groups.map(
      ({doc, items, title}) =>
        `## ${title}\n\n${doc && `${doc}\n\n`}${items
          .map(
            ({name, summary, url}) =>
              `- [\`${name}\`](${url})${summary ? `: ${summary}` : ''}`,
          )
          .join('\n')}`,
    ),
  ]);
  return page(module.url.slice(1), module.name, plain(text));
}

/** Not a constant: a guide can change while the dev server runs. */
export const guidePages = async () =>
  (await getCollection('docs')).map(guidePage);
export const modulePages = api.modules.map(modulePage);
export const entryPages = api.entries.map(entryPage);
