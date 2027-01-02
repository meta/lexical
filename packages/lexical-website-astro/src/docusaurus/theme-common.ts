/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {useSyncExternalStore} from 'react';

const CHANGED = 'query-string';

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(CHANGED, listener);
  };
}

const useSearch = () =>
  useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => '',
  );

function change(edit: (params: URLSearchParams) => void) {
  const params = new URLSearchParams(window.location.search);
  edit(params);
  const query = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (query && `?${query}`),
  );
  window.dispatchEvent(new Event(CHANGED));
}

export function useQueryString(name: string) {
  const value = new URLSearchParams(useSearch()).get(name) ?? '';
  const set = (next: string) =>
    change(params => (next ? params.set(name, next) : params.delete(name)));
  return [value, set] as const;
}

export function useQueryStringList(name: string) {
  const list = new URLSearchParams(useSearch()).getAll(name);
  const set = (update: (values: string[]) => string[]) =>
    change(params => {
      const next = update(params.getAll(name));
      params.delete(name);
      next.forEach(value => params.append(name, value));
    });
  return [list, set] as const;
}
