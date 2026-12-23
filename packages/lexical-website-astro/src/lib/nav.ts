/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {getCollection} from 'astro:content';

import nav from '../../.generated/nav.json';

export interface NavItem {
  items?: NavItem[];
  label: string;
  url?: string;
}
/** A guide, or a group of them, as `scripts/guides.mjs` writes it. */
export interface RawItem {
  items?: RawItem[];
  label?: string;
  url?: string;
}

const guides = new Map(
  (await getCollection('docs')).map(({data, id}) => [`/${id}`, data]),
);

const named = ({items, label, url}: RawItem): NavItem => {
  const guide = guides.get(url ?? '');
  return {
    items: items?.map(named),
    label: label ?? guide?.sidebar_label ?? guide?.title ?? '',
    url,
  };
};

/** The guides' sidebar. */
export const guideNav: NavItem[] = (nav as RawItem[]).map(named);

/** The way from the top of a sidebar to a page, with the page itself. */
export function pathTo(items: NavItem[], url: string): NavItem[] | undefined {
  for (const item of items) {
    if (item.url === url) {
      return [item];
    }
    const rest = item.items && pathTo(item.items, url);
    if (rest) {
      return [item, ...rest];
    }
  }
  return undefined;
}

/** The pages in the order of a sidebar. */
export const pagesOf = (items: NavItem[]): NavItem[] =>
  items.flatMap(item => [
    ...(item.url ? [item] : []),
    ...pagesOf(item.items ?? []),
  ]);
