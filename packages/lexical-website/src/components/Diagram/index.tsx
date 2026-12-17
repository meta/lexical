/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {useBaseUrlUtils} from '@docusaurus/useBaseUrl';
import ThemedImage from '@theme/ThemedImage';
import React from 'react';

import styles from './styles.module.css';

/**
 * A diagram drawn by scripts/diagrams.mjs, in the reader's colours: the wide
 * drawing where the docs' column holds it whole, the narrow one elsewhere (a
 * container query, styles.module.css), each at its own size so its text is
 * never scaled down. `alt` is the diagram's description,
 * word for word (the check in scripts/diagrams.test.mjs compares them), so a
 * reader who cannot see it, or who reads the page's Markdown, loses nothing.
 * The drawing a screen does not show is `display: none`, so assistive
 * technology meets one.
 */
export default function Diagram({
  alt,
  name,
}: {
  alt: string;
  name: string;
}): React.JSX.Element {
  const {withBaseUrl} = useBaseUrlUtils();
  const file = (suffix: string) =>
    withBaseUrl(`/img/diagrams/${name}${suffix}`);
  const wide = {dark: file('.dark.svg'), light: file('.svg')};
  const narrow = {dark: file('.narrow.dark.svg'), light: file('.narrow.svg')};
  return (
    <figure className={styles.figure} data-diagram={name}>
      <ThemedImage alt={alt} className={styles.wide} sources={wide} />
      <ThemedImage alt={alt} className={styles.narrow} sources={narrow} />
    </figure>
  );
}
