/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createMarkNode,
  $isMarkNode,
  $wrapSelectionInMarkNode,
  MarkNode,
} from '@lexical/mark';
import {registerNestedElementResolver} from '@lexical/utils';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isParagraphNode,
  $isTextNode,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// The callbacks the playground CommentPlugin passes: a split-off part of the
// outer mark keeps its ids, and the extracted inner mark takes them as well.
function $cloneMark(from: MarkNode): MarkNode {
  return $createMarkNode(from.getIDs());
}

function $mergeIDs(from: MarkNode, to: MarkNode): void {
  for (const id of from.getIDs()) {
    to.addID(id);
  }
}

const MarkExtension = defineExtension({
  name: '[test]/Mark',
  nodes: [MarkNode],
});

const CommentResolverExtension = defineExtension({
  dependencies: [MarkExtension],
  name: '[test]/CommentResolver',
  register: editor =>
    registerNestedElementResolver<MarkNode>(
      editor,
      MarkNode,
      $cloneMark,
      $mergeIDs,
    ),
});

/**
 * Describes a node as `mark[ids](children)` or `"text"`. The ids are sorted:
 * their order comes from the callbacks and MarkNode, not from the resolver.
 */
function $describe(node: LexicalNode): string {
  if ($isMarkNode(node)) {
    const ids = [...node.getIDs()].sort().join(',');
    return `mark[${ids}](${node.getChildren().map($describe).join(' ')})`;
  }
  if ($isElementNode(node)) {
    return `${node.getType()}(${node.getChildren().map($describe).join(' ')})`;
  }
  return JSON.stringify(node.getTextContent());
}

function describeParagraph(editor: LexicalEditor): string {
  return editor.read(() => {
    const paragraph = $getRoot().getFirstChild();
    assert($isParagraphNode(paragraph));
    return paragraph.getChildren().map($describe).join(' ');
  });
}

function $mark(ids: string[], ...children: LexicalNode[]): MarkNode {
  return $createMarkNode(ids).append(...children);
}

function $setParagraph(...children: LexicalNode[]): void {
  $getRoot()
    .clear()
    .append($createParagraphNode().append(...children));
}

describe('registerNestedElementResolver', () => {
  test.for([
    {
      $build: () =>
        $mark(
          ['a'],
          $createTextNode('x'),
          $mark(['b'], $createTextNode('y')),
          $createTextNode('z'),
        ),
      expected: 'mark[a]("x") mark[a,b]("y") mark[a]("z")',
      name: 'in the middle',
    },
    {
      $build: () =>
        $mark(['a'], $mark(['b'], $createTextNode('y')), $createTextNode('z')),
      expected: 'mark[a,b]("y") mark[a]("z")',
      name: 'first',
    },
    {
      $build: () =>
        $mark(['a'], $createTextNode('x'), $mark(['b'], $createTextNode('y'))),
      expected: 'mark[a]("x") mark[a,b]("y")',
      name: 'last',
    },
    {
      $build: () => $mark(['a'], $mark(['b'], $createTextNode('y'))),
      expected: 'mark[a,b]("y")',
      name: 'the only child',
    },
    {
      $build: () =>
        $mark(
          ['a'],
          $createTextNode('x'),
          $mark(
            ['b'],
            $createTextNode('y'),
            $mark(['c'], $createTextNode('v')),
          ),
          $createTextNode('z'),
        ),
      expected: 'mark[a]("x") mark[a,b]("y") mark[a,b,c]("v") mark[a]("z")',
      name: 'nested two levels deep',
    },
  ])(
    'moves an inner mark that is $name out of its outer mark',
    ({$build, expected}) => {
      using editor = buildEditorFromExtensions(CommentResolverExtension);
      editor.update(() => $setParagraph($build()), {discrete: true});
      expect(describeParagraph(editor)).toBe(expected);
    },
  );

  test('leaves a mark without a nested mark unchanged', () => {
    using editor = buildEditorFromExtensions(CommentResolverExtension);
    editor.update(() => $setParagraph($mark(['a'], $createTextNode('x'))), {
      discrete: true,
    });
    expect(describeParagraph(editor)).toBe('mark[a]("x")');
  });

  test('resolves the overlap $wrapSelectionInMarkNode leaves when comments overlap', () => {
    using editor = buildEditorFromExtensions(CommentResolverExtension);
    editor.update(
      () => {
        const text = $createTextNode('Revenue grew 4% in Q3.');
        $setParagraph(text);
        $wrapSelectionInMarkNode(text.select(8, 15), false, 'c1');
      },
      {discrete: true},
    );
    expect(describeParagraph(editor)).toBe(
      '"Revenue " mark[c1]("grew 4%") " in Q3."',
    );
    editor.update(
      () => {
        const [, mark, after] = $getRoot().getAllTextNodes();
        assert($isTextNode(mark) && $isTextNode(after));
        $wrapSelectionInMarkNode(
          mark.select().setTextNodeRange(mark, 4, after, 4),
          false,
          'c2',
        );
      },
      {discrete: true},
    );
    expect(describeParagraph(editor)).toBe(
      '"Revenue " mark[c1]("grew") mark[c1,c2](" 4%") mark[c2](" in ") "Q3."',
    );
  });

  test('resolves nested marks in a state set from JSON', () => {
    using source = buildEditorFromExtensions(MarkExtension);
    source.update(
      () =>
        $setParagraph(
          $mark(
            ['a'],
            $createTextNode('x'),
            $mark(['b'], $createTextNode('y')),
            $createTextNode('z'),
          ),
        ),
      {discrete: true},
    );
    expect(describeParagraph(source)).toBe('mark[a]("x" mark[b]("y") "z")');
    const json = JSON.stringify(source.getEditorState().toJSON());

    using editor = buildEditorFromExtensions(CommentResolverExtension);
    editor.setEditorState(editor.parseEditorState(json));
    expect(describeParagraph(editor)).toBe(
      'mark[a]("x") mark[a,b]("y") mark[a]("z")',
    );
  });

  test('leaves nested marks alone after it is unregistered', () => {
    using editor = buildEditorFromExtensions(MarkExtension);
    const unregister = registerNestedElementResolver<MarkNode>(
      editor,
      MarkNode,
      $cloneMark,
      $mergeIDs,
    );
    unregister();
    editor.update(
      () =>
        $setParagraph(
          $mark(
            ['a'],
            $createTextNode('x'),
            $mark(['b'], $createTextNode('y')),
            $createTextNode('z'),
          ),
        ),
      {discrete: true},
    );
    expect(describeParagraph(editor)).toBe('mark[a]("x" mark[b]("y") "z")');
  });
});
