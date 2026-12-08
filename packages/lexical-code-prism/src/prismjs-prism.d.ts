/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// 'prismjs/prism.js' is the same file the 'prismjs' entry point resolves
// to, but it ships no types of its own: declare it as that same Prism
// object so FacadePrism.ts can import the core through that specifier.
declare module 'prismjs/prism.js' {
  const Prism: typeof import('prismjs');
  export = Prism;
}
