/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * In packages/lexical-website-astro, which lexical.dev is built from, this is
 * an editor that runs, with its code. Here it only says where that is.
 */
export default function LiveExample({file}: {file: string; part?: string}) {
  return (
    <p>
      <a
        href={`https://github.com/meta/lexical/blob/main/packages/lexical-website-astro/src/examples/${file}`}>
        {file}
      </a>
    </p>
  );
}
