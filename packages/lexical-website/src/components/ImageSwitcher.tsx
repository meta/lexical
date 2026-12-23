/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import React from 'react';

interface ImageSwitcherProps {
  light: React.ComponentType<{className?: string}>;
  dark: React.ComponentType<{className?: string}>;
}

export default function ImageSwitcher({light, dark}: ImageSwitcherProps) {
  const Light = light;
  const Dark = dark;
  return (
    <>
      <Light className="dark:hidden" />
      <Dark className="not-dark:hidden" />
    </>
  );
}
