/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {$createMarkNode, MarkNode} from '@lexical/mark';
import {$unwrapNode} from '@lexical/utils';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isParagraphNode,
  defineExtension,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

describe('$unwrapNode', () => {
  test.for([
    {after: true, before: true, name: 'between siblings'},
    {after: true, before: false, name: 'first'},
    {after: false, before: true, name: 'last'},
    {after: false, before: false, name: 'the only child'},
  ])(
    'puts the children of a node that is $name in its place',
    ({after, before}) => {
      using editor = buildEditorFromExtensions(
        defineExtension({name: '[root]', nodes: [MarkNode]}),
      );
      // Each text node has its own format so that none of them merge.
      let expected: NodeKey[] = [];
      editor.update(
        () => {
          const children: TextNode[] = [
            $createTextNode('one').toggleFormat('bold'),
            $createTextNode('two').toggleFormat('italic'),
          ];
          const wrapper = $createMarkNode(['a']).append(...children);
          const paragraph = $createParagraphNode();
          if (before) {
            paragraph.append($createTextNode('before'));
          }
          paragraph.append(wrapper);
          if (after) {
            paragraph.append($createTextNode('after'));
          }
          $getRoot().clear().append(paragraph);
          expected = paragraph
            .getChildren()
            .flatMap(node =>
              node.is(wrapper)
                ? children.map(child => child.getKey())
                : [node.getKey()],
            );
          $unwrapNode(wrapper);
        },
        {discrete: true},
      );
      editor.read(() => {
        const paragraph = $getRoot().getFirstChild();
        assert($isParagraphNode(paragraph));
        expect(paragraph.getChildren().map(node => node.getKey())).toEqual(
          expected,
        );
        expect(paragraph.getTextContent()).toBe(
          `${before ? 'before' : ''}onetwo${after ? 'after' : ''}`,
        );
      });
    },
  );
});
