/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ReactNode} from 'react';

/** The site is in English only. */
export default function Translate({
  children,
}: {
  children: ReactNode;
  description?: string;
  id?: string;
}) {
  return children;
}
