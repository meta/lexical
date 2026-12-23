/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {APIRoute, GetStaticPaths} from 'astro';

import oldAnchors from '../../../.generated/old-anchors.json';
import {modules} from '../../lib/api';

/**
 * One map per module page, which the page loads only when it is opened with an
 * anchor it does not have.
 */
export const getStaticPaths = (() =>
  modules.map(({slug, url}) => ({
    params: {module: slug},
    props: {
      anchors: (oldAnchors as Record<string, Record<string, string>>)[url],
    },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({props}) => Response.json(props.anchors);
