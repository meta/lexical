/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Colours code as the Docusaurus site does: Prism, GitHub's theme in light and
// Dracula in dark.

import {Highlight, Prism, themes} from 'prism-react-renderer';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const escape = text =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** The lines of tokens, each with its style in a theme. */
function tokenize(code, language, theme) {
  let lines = [];
  renderToStaticMarkup(
    createElement(Highlight, {code, language, prism: Prism, theme}, props => {
      lines = props.tokens.map(line =>
        line.map(token => props.getTokenProps({token})),
      );
      return null;
    }),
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

function tokenHtml(light, dark) {
  const style = [
    ['--l', light.style?.color],
    ['--li', light.style?.fontStyle],
    ['--d', dark.style?.color],
    ['--di', dark.style?.fontStyle],
  ]
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}:${value.replaceAll(' ', '')}`)
    .join(';');
  const text = escape(light.children);
  return style ? `<span class="token" style="${style}">${text}</span>` : text;
}

/**
 * A code block's HTML.
 * @param {string} source
 * @param {string | null | undefined} [lang]
 * @param {string | null | undefined} [meta] what follows the language
 */
export function codeBlock(source, lang, meta) {
  const language = lang || 'text';
  const title = /title="([^"]*)"/.exec(meta ?? '')?.[1];
  const {code, marked} = highlighted(source);
  const light = tokenize(code, language, themes.github);
  const dark = tokenize(code, language, themes.dracula);
  const lines = light
    .map((line, index) => {
      const html = line
        .map((token, n) => tokenHtml(token, dark[index][n]))
        .join('')
        // The token of an empty line.
        .replace(/^\n$/, '');
      return marked.has(index)
        ? `<span class="theme-code-block-highlighted-line">${html}\n</span>`
        : `${html}\n`;
    })
    .join('');
  return `<div class="language-${language} theme-code-block">${
    title ? `<div class="code-block-title">${escape(title)}</div>` : ''
  }<div class="code-block-content"><pre tabindex="0" class="thin-scrollbar"><code>${lines}</code></pre></div></div>`;
}
