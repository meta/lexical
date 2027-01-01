/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Reading a container reads the containers in it, so the stack bounds how
// deep a document can nest: on the main thread (this project's isolated fork,
// as on a server) sooner than in a worker. What a level takes is the frames of
// the functions that call each other, and a frame has room for every local
// variable of its function, those of its finished parts included. Work done
// once per container belongs in functions of its own, outside of that cycle
// (Reader#$placeEntries, Writer#$itemNames).

import {
  $createQuoteContainerNode,
  QuoteContainerNode,
  QuoteNode,
} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type ElementNode,
} from 'lexical';
import {setFlagsFromString} from 'node:v8';
import {expect, test} from 'vitest';

import {editYState, readYState, seedYState} from '../../headless';

// Compiled code has smaller frames, and when V8 compiles a function depends
// on the run. A first read, as here, is interpreted.
for (const flag of ['--no-opt', '--no-maglev', '--no-sparkplug']) {
  setFlagsFromString(flag);
}

/** Between what fits (more than 700) and what fit before (about 600). */
const LEVELS = 680;

const config = {
  nodes: [QuoteNode, QuoteContainerNode],
  onWarn: null,
  schemaVersion: 1,
};

const $nested = (levels: number): ElementNode => {
  let node: ElementNode = $createParagraphNode().append(
    $createTextNode('deep'),
  );
  for (let i = 0; i < levels; i++) {
    node = $createQuoteContainerNode().append(node);
  }
  return node;
};
const $innermost = (): {depth: number; node: ElementNode} => {
  let depth = 0;
  let node: ElementNode = $getRoot();
  for (
    let child = node.getFirstChild();
    child instanceof QuoteContainerNode;
    child = node.getFirstChild()
  ) {
    node = child;
    depth++;
  }
  return {depth, node};
};

test(`a document of ${LEVELS} nested quotes opens`, () => {
  // Made in steps: a write of all of it at once nests less deep than a read.
  const step = 85;
  let state = seedYState(config, () => $getRoot().append($nested(step)));
  for (let depth = step; depth < LEVELS; depth += step) {
    state = editYState(
      state,
      config,
      () => {
        $innermost().node.splice(0, 1, [$nested(step)]);
      },
      {writer: null},
    ).state;
  }
  const read = readYState(state, config, () => {
    const {depth, node} = $innermost();
    return {depth, text: node.getTextContent()};
  });
  expect(read).toEqual({depth: LEVELS, text: 'deep'});
});
