/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {ComponentProps} from 'react';

interface LinkProps extends ComponentProps<'a'> {
  to?: string;
}

export default function Link({href, to, ...props}: LinkProps) {
  const target = to ?? href;
  return (
    <a
      href={target}
      {...(target && /^(?:https?:)?\/\//.test(target)
        ? {rel: 'noopener noreferrer', target: '_blank'}
        : null)}
      {...props}
    />
  );
}
