/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {Highlight, Prism} from 'prism-react-renderer';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const escape = text =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** The few kinds of code that have a colour. Everything else is plain. */
const KINDS = [
  ['comment', /^(?:comment|prolog|doctype|cdata)$/],
  ['string', /^(?:string|char|attr-value|template-string|inserted|url)$/],
  [
    'keyword',
    /^(?:keyword|boolean|atrule|tag|selector|important|builtin|deleted)$/,
  ],
];

/** The lines of tokens, each with its text and its kind. */
function tokenize(code, language) {
  let lines = [];
  renderToStaticMarkup(
    createElement(
      Highlight,
      {code, language, prism: Prism, theme: {plain: {}, styles: []}},
      ({tokens}) => {
        lines = tokens.map(line =>
          line.map(({content, types}) => {
            // The innermost one: a tag has code in its attributes.
            const type = types.filter(name => name !== 'punctuation').at(-1);
            return {
              kind: KINDS.find(([, names]) => names.test(type))?.[0],
              text: content,
            };
          }),
        );
        return null;
      },
    ),
  );
  return lines;
}

const isMarked =
  /^\s*(?:\/\/|\{?\/\*|<!--|#)\s*highlight-(next-line|start|end)\b/;

/**
 * Takes out the comments that highlight lines, and says which lines they do.
 * @param {string} source
 */
function highlighted(source) {
  const lines = [];
  const marked = new Set();
  let on = false;
  let next = false;
  for (const line of source.split('\n')) {
    const kind = isMarked.exec(line)?.[1];
    if (kind === 'next-line') {
      next = true;
    } else if (kind) {
      on = kind === 'start';
    } else {
      if (on || next) {
        marked.add(lines.length);
      }
      next = false;
      lines.push(line);
    }
  }
  return {code: lines.join('\n'), marked};
}

const COPY =
  '<button type="button" class="copy-code" data-pagefind-ignore>Copy</button>';

/**
 * A code block's HTML. With `part="2-9"` only those lines show, until the
 * reader asks for the whole file. Copy always gives all of it.
 * @param {string} source
 * @param {string | null | undefined} [lang]
 * @param {string | null | undefined} [meta] what follows the language
 */
export function codeBlock(source, lang, meta) {
  const language = lang || 'text';
  const title =
    /title="([^"]*)"/.exec(meta ?? '')?.[1] ??
    (/^(?:ba)?sh$/.test(language) ? 'Terminal' : undefined);
  const [, first, last] = (/part="(\d+)-(\d+)"/.exec(meta ?? '') ?? []).map(
    Number,
  );
  const {code, marked} = highlighted(source);
  const lines = tokenize(code, language).map((line, index) => {
    const html = line
      .map(({kind, text}) =>
        kind
          ? `<span class="code-${kind}">${escape(text)}</span>`
          : escape(text),
      )
      .join('')
      // The token of an empty line.
      .replace(/^\n$/, '');
    return marked.has(index)
      ? `<span class="code-marked">${html}\n</span>`
      : `${html}\n`;
  });
  const shown = first
    ? [
        ['rest', lines.slice(0, first - 1)],
        ['part', lines.slice(first - 1, last)],
        ['rest', lines.slice(last)],
      ]
        .map(
          ([name, part]) =>
            `<span class="code-${name}">${part.join('')}</span>`,
        )
        .join('')
    : lines.join('');
  const more = first
    ? '<button type="button" class="whole-file" aria-expanded="false" data-pagefind-ignore>Show the whole file</button>'
    : '';
  const bar = title
    ? `<div class="code-bar"><span>${escape(title)}</span>${more}${COPY}</div>`
    : COPY;
  return `<div class="code-block language-${language}">${bar}<pre tabindex="0"><code>${shown}</code></pre></div>`;
}
