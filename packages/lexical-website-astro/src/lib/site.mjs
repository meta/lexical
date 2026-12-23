/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

export const DISCORD_URL = 'https://discord.gg/KmG4wQnnD9';
export const REPO_URL = 'https://github.com/meta/lexical';
export const SITE_URL = 'https://lexical.dev';

const {
  VERCEL_GIT_COMMIT_REF: ref = 'main',
  VERCEL_GIT_COMMIT_SHA: commit = 'main',
  VERCEL_GIT_PULL_REQUEST_ID: pullRequest,
  VERCEL_GIT_REPO_OWNER: owner = 'meta',
  VERCEL_GIT_REPO_SLUG: repo = 'lexical',
} = process.env;

/**
 * Where "Open in StackBlitz" finds the examples: the branch on main and on
 * release branches, the exact commit on a preview.
 */
export const STACKBLITZ_PREFIX = `https://stackblitz.com/github/${owner}/${repo}/tree/${
  // Vercel gives a pull request from a fork the wrong owner, so its branch
  // name can't be trusted.
  (ref === 'main' && !pullRequest) || ref.endsWith('__release') ? ref : commit
}/`;
