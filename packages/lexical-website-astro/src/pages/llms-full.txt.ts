/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {APIRoute} from 'astro';

import {entryPages, guidePages} from '../lib/markdown';

export const GET: APIRoute = async () =>
  new Response(
    [...(await guidePages()), ...entryPages]
      .map(({text}) => text)
      .join('\n---\n\n'),
  );
