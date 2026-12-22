/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
const {visit} = require('unist-util-visit');

/**
 * Resolve links to lexical functions that have $ in them. typedoc labels only allow `[a-z_][a-z0-9_]*`
 * so any time we link to a symbol that starts with $ it generates a broken link in the final output.
 * This plugin resolves these at link resolution time rather than requiring awkward links in the docs.
 *
 *
 */
module.exports = function lexicalRemarkSlugifyAnchors() {
  return (/** @type import('mdast').Root */ tree) => {
    visit(tree, node => {
      if (node.type === 'link') {
        // Fix url anchors with a preceding $, e.g. #$getroot to #getroot
        node.url = node.url.replace(/#\$/, '#');
        // Remove module names from references, e.g. @lexical/html!$generateHtmlFromNodes to $generateHtmlFromNodes
        if (node.children.length === 1) {
          const [child] = node.children;
          if (child.type === 'text') {
            child.value = child.value.replace(
              /^(lexical|@lexical\/[^!]+)!/,
              '',
            );
          }
        }
      }
    });
    reserveExplicitIds(tree);
    return tree;
  };
};

/**
 * Docusaurus numbers the headings that have no `{#id}` (`point`, `point-1`)
 * without looking at the ids that do. A parameter called `point` then takes
 * `#point` from the `Point` type, if it comes first. Follow the same numbering,
 * and give such a heading an unused id instead. The others keep theirs.
 *
 * @param {import('mdast').Root} tree
 */
function reserveExplicitIds(tree) {
  const explicit = new Set();
  const others = [];
  visit(tree, 'heading', node => {
    const text = headingText(node).trim();
    const match = /\{#([^}]+)\}$/.exec(text);
    if (match) {
      explicit.add(match[1]);
    } else {
      others.push({node, slug: slugify(text)});
    }
  });
  // The ids Docusaurus would give them.
  const numbers = new Map();
  const taken = new Set(explicit);
  const clashes = new Set();
  for (const heading of others) {
    const {slug} = heading;
    heading.id = slug;
    while (numbers.has(heading.id)) {
      numbers.set(slug, numbers.get(slug) + 1);
      heading.id = `${slug}-${numbers.get(slug)}`;
    }
    numbers.set(heading.id, 0);
    taken.add(heading.id);
    if (explicit.has(heading.id)) {
      clashes.add(slug);
    }
  }
  for (const {id, node, slug} of others) {
    // Set every id with this slug, or Docusaurus would renumber the rest.
    if (clashes.has(slug)) {
      let unique = id;
      for (let i = 1; explicit.has(id) && taken.has(unique); i++) {
        unique = `${id}_${i}`;
      }
      taken.add(unique);
      node.data = {...node.data, hProperties: {id: unique}};
    }
  }
}

const headingText = node =>
  node.children ? node.children.map(headingText).join('') : node.value || '';

const slugify = text =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_ -]/gu, '')
    .replace(/ /g, '-');
