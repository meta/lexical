/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {APIRoute, GetStaticPaths, InferGetStaticPropsType} from 'astro';

import {
  apiPages,
  entryPages,
  guidePages,
  modulePages,
} from '../../lib/markdown';

/** Every page as Markdown: `/docs/intro` is at `/llms/docs/intro.md`. */
export const getStaticPaths = (async () =>
  [...(await guidePages()), ...apiPages, ...modulePages, ...entryPages].map(
    ({id, text}) => ({params: {page: id}, props: {text}}),
  )) satisfies GetStaticPaths;

export const GET: APIRoute<InferGetStaticPropsType<typeof getStaticPaths>> = ({
  props,
}) => new Response(props.text);
