/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

const context = {
  siteConfig: {
    customFields: {STACKBLITZ_PREFIX: import.meta.env.STACKBLITZ_PREFIX},
  },
};

export default function useDocusaurusContext() {
  return context;
}
