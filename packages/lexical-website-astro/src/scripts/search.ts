/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

interface Page {
  excerpt: string;
  meta: {section?: string; title: string};
  sub_results: {title: string; url: string}[];
  url: string;
}
interface Results {
  results: {data(): Promise<Page>; id: string}[];
}
interface Pagefind {
  debouncedSearch(
    query: string,
    options: object,
    delay: number,
  ): Promise<Results | null>;
  init(): Promise<void>;
  options(options: object): Promise<void>;
  search(
    query: null,
    options: {filters: Record<string, string>},
  ): Promise<Results>;
}

export interface Hit {
  excerpt: string;
  /** Headings in the page that have one of the words. */
  headings: {title: string; url: string}[];
  section: string;
  title: string;
  url: string;
}

let pagefind: Promise<Pagefind> | undefined;
let attempts = 0;

/** Downloads the index's start: nothing of it is on a page before that. */
export const load = () =>
  (pagefind ??= (async () => {
    // Chrome keeps a failed import, so another try needs another address.
    const path = `/pagefind/pagefind.js${attempts ? `?${attempts}` : ''}`;
    attempts++;
    const module: Pagefind = await import(/* @vite-ignore */ path);
    // A guide is as good a find as the short page of an export.
    const ranking = {
      metaWeights: {title: 10},
      pageLength: 0,
      termFrequency: 0,
    };
    await module.options({ranking});
    await module.init();
    return module;
  })().catch(error => {
    pagefind = undefined;
    throw error;
  }));

const clean = (url: string) => url.replace(/(?:\.html|(.)\/)(?=#|$)/, '$1');

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/** The text as HTML, with the words of a query marked. */
export function mark(text: string, query: string) {
  const words = query.split(/\s+/).filter(Boolean);
  const pattern = words.map(word => word.replace(/[^\w\s]/g, '\\$&')).join('|');
  return text
    .split(new RegExp(`(${pattern})`, 'i'))
    .map((part, n) => (n % 2 ? `<mark>${escape(part)}</mark>` : escape(part)))
    .join('');
}

/** @returns null when a newer search replaced this one */
export async function find(query: string, limit: number) {
  // Pagefind keeps no `$`, and finds nothing for a word that has one.
  const words = query.replaceAll('$', '').trim();
  const engine = await load();
  const found = words
    ? await engine.debouncedSearch(words, {}, 120)
    : {results: []};
  if (!found) {
    return null;
  }
  // The export of that name, which a common word would put far down.
  const named = words
    ? await engine.search(null, {
        filters: {export: query.replace(/\(.*$/, '')},
      })
    : found;
  const ids = new Set(named.results.map(({id}) => id));
  const best = [
    ...named.results,
    ...found.results.filter(({id}) => !ids.has(id)),
  ];
  const pages = await Promise.all(
    best.slice(0, Math.max(30, limit)).map(result => result.data()),
  );
  // `Signal` and `signal` are two exports.
  const exact = ({meta: {title}}: Page) =>
    title === query ? 2 : title.toLowerCase() === query.toLowerCase() ? 1 : 0;
  pages.sort((a, b) => exact(b) - exact(a));
  return {
    hits: pages
      .slice(0, limit)
      .map(({excerpt, meta, sub_results: subs, url}): Hit => ({
        excerpt,
        headings: subs
          .filter(
            ({title, url: place}) =>
              place.includes('#') &&
              title !== meta.title &&
              title.toLowerCase().includes(query.toLowerCase()),
          )
          .slice(0, 4)
          .map(({title, url: place}) => ({title, url: clean(place)})),
        section: meta.section ?? '',
        title: meta.title,
        url: clean(url),
      })),
    total: best.length,
  };
}
