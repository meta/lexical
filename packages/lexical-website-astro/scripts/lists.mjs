/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The lists that a guide asks for with a comment, `<!-- list: extensions -->`.
// They are made from the doc comments, so an export is in its list from the
// day it is there.

/**
 * The first sentence of a description. One that ends in the middle of code or
 * of a link is not over.
 * @param {string} text Markdown
 */
export function firstSentence(text) {
  const plain = text.replace(
    /`[^`]*`|\]\([^)]*\)|\b(?:e\.g|i\.e|etc|vs)\./g,
    part => '_'.repeat(part.length),
  );
  const end = /[.!?](?=\s+[^a-z\s]|\s*$)/.exec(plain);
  return (end ? text.slice(0, end.index) : text).trim();
}

const line = ({name, summary, tags, url}) => {
  const has = tag => tags.some(found => found.tag === tag);
  const note = has('deprecated')
    ? ' (deprecated)'
    : has('experimental')
      ? ' (experimental)'
      : '';
  return `- [\`${name}\`](${url})${note}${summary && `: ${firstSentence(summary)}`}`;
};

/** Every extension of the packages, and what makes one of a kind. */
function extensions({entries, modules}) {
  const names = [...new Set(modules.map(module => module.package))];
  return names
    .map(name => ({
      items: entries.filter(
        entry =>
          (entry.module === name || entry.module.startsWith(`${name}/`)) &&
          (entry.kind === 'variable'
            ? /Extension$/.test(entry.name)
            : /^define\w+Extension$/.test(entry.name)),
      ),
      name,
      url: modules.find(module => module.name === name)?.url,
    }))
    .filter(({items}) => items.length > 0)
    .map(
      ({items, name, url}) =>
        `## ${url ? `[${name}](${url})` : name}\n\n${items.map(line).join('\n')}`,
    )
    .join('\n\n');
}

/** Whether an export of `@lexical/react` is a component. */
export const isComponent = ({code = '', kind, module, name}) =>
  module.startsWith('@lexical/react/') &&
  /^[A-Z]/.test(name) &&
  (kind === 'function' ||
    // One made with `forwardRef`.
    new RegExp(`^const ${name}: \\w*ExoticComponent<`).test(code));

/** Every React component that the packages export. */
const components = ({entries}) =>
  entries
    .filter(isComponent)
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .map(line)
    .join('\n');

const LISTS = {components, extensions};

/**
 * @param {string} text a guide
 * @param {{entries: object[], modules: object[]}} api
 */
export const withLists = (text, api) =>
  text.replace(/<!--\s*list:\s*(\w+)\s*-->/g, (_, name) => {
    if (!Object.hasOwn(LISTS, name)) {
      throw new Error(`No list is called ${name}`);
    }
    return LISTS[name](api);
  });
