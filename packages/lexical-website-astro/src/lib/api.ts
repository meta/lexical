/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ApiEntry, ApiModule} from './api-types';
import type {NavItem} from './nav';

import {getCollection} from 'astro:content';

const all = (await getCollection('api')).map(
  entry => entry.data as {page: string},
);
export const modules = all.filter(
  data => data.page === 'module',
) as unknown as ApiModule[];
/** The repository's README, on the front page. */
export const readme = all.find(data => data.page === 'readme') as unknown as {
  doc: string;
};
export const entries = all.filter(
  data => data.page === 'entry',
) as unknown as ApiEntry[];
export const moduleByName = new Map(
  modules.map(module => [module.name, module]),
);

const packages = Map.groupBy(modules, module => module.package);
// As the files of the Docusaurus site are sorted: `code-shiki.md`, `code.md`.
const sortKey = (name: string) => (name === 'lexical' ? '' : `${name}.`);
export const packageNames = [...packages.keys()].sort((a, b) =>
  sortKey(a) < sortKey(b) ? -1 : 1,
);
export const packageModules = (name: string) => packages.get(name) ?? [];

const byName = Map.groupBy(entries, entry => entry.name);

/**
 * The page of a type named in a module's code: that module's own export, or
 * the only one of that name.
 */
export function findExport(name: string, module: string): string | undefined {
  const found = byName.get(name);
  const own = found?.find(entry => entry.module === module);
  return (own ?? (found?.length === 1 ? found[0] : undefined))?.url;
}

/** `@lexical/react/LexicalComposer` -> `LexicalComposer` */
export const shortName = (module: ApiModule) =>
  module.name === module.package
    ? module.name
    : module.name.slice(module.package.length + 1);

/** Beside the exports of an open group: all would be over 1,600 links. */
const groupItems = (module: ApiModule, open?: string): NavItem[] =>
  module.groups.map(({id, items, title}) =>
    title === open
      ? {
          items: items.map(({name, url}) => ({label: name, url})),
          label: title,
        }
      : {label: title, url: `${module.url}#${id}`},
  );

/**
 * The API sidebar: every module, and under the current one its groups.
 * @param current the module of the page
 * @param group the group whose exports are listed
 */
export function apiNav(current?: ApiModule, group?: string): NavItem[] {
  const item = (module: ApiModule, others: NavItem[] = []): NavItem => {
    const items = [
      ...(module === current ? groupItems(module, group) : []),
      ...others,
    ];
    return {
      items: items.length > 0 ? items : undefined,
      label: others.length > 0 ? module.name : shortName(module),
      url: module.url,
    };
  };
  return [
    {label: 'Readme', url: '/docs/api'},
    {label: 'Table of Contents', url: '/docs/api/modules'},
    {
      items: packageNames.map(name => {
        const root = moduleByName.get(name);
        const inner = packageModules(name)
          .filter(module => module !== root)
          .map(module => item(module));
        return root ? item(root, inner) : {items: inner, label: name};
      }),
      label: 'Modules',
    },
  ];
}

/** Drops the paragraph around one-line HTML, to use it in a cell or an item. */
export const inline = (html = '') =>
  html.trim().replace(/^<p>((?:(?!<p>)[\s\S])*)<\/p>$/, '$1');
