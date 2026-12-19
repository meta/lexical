/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The inline rule's "wrap, not lift": a block in a holder of inline content
// whose class lists a class that always holds blocks as a shadow root (the
// holder's body class) goes into a node of that class, instead of being
// lifted out with the holder split around it. Generic and driven by the
// declarations alone: these classes are not lists.

import {
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createQuoteContainerNode,
  QuoteContainerNode,
} from '@lexical/rich-text';
import {
  $createTableNodeWithDimensions,
  TableCellNode,
  TableExtension,
} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
  ElementNode,
  INTERNAL_$getBlockHolderClass,
  INTERNAL_isBlockShadowRootClass,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

/** Holds blocks, always as a shadow root: a body class. */
class NoteBody extends ElementNode {
  $config() {
    return this.config('test-note-body', {
      children: 'block',
      extends: ElementNode,
    });
  }
  isShadowRoot(): true {
    return true;
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

/** Declares that it holds blocks, but is not a shadow root. */
class Box extends ElementNode {
  $config() {
    return this.config('test-plain-box', {
      children: 'block',
      extends: ElementNode,
    });
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

/** A holder of inline content with a body. */
class Note extends ElementNode {
  $config() {
    return this.config('test-note', {
      children: ['inline', NoteBody],
      extends: ElementNode,
    });
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

/** A holder of inline content that lists a block class that is no body. */
class Labeled extends ElementNode {
  $config() {
    return this.config('test-labeled', {
      children: ['inline', Box],
      extends: ElementNode,
    });
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

function shape(node: LexicalNode): unknown {
  if (node instanceof ElementNode) {
    return [node.getType(), ...node.getChildren().map(shape)];
  }
  return node.getTextContent();
}

function build(withBody = true): LexicalEditor & Disposable {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [TableExtension, NodeStructureExtension],
      name: 'wrap-not-lift',
      nodes: withBody
        ? [Note, NoteBody, Labeled, Box, QuoteContainerNode]
        : [Note, Labeled, Box, QuoteContainerNode],
      onError: e => {
        throw e;
      },
    }),
  );
}

const $put = <T extends ElementNode>(node: T, children: LexicalNode[]): T =>
  ElementNode.prototype.splice.call(node, 0, 0, children) as T;
const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

function load(editor: LexicalEditor, $build: () => LexicalNode[]): unknown[] {
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(...$build());
    },
    {discrete: true},
  );
  return editor.read(() => $getRoot().getChildren().map(shape));
}

describe('which classes are body classes', () => {
  test('a class that declares blocks and is always a shadow root', () => {
    expect(INTERNAL_isBlockShadowRootClass(NoteBody)).toBe(true);
    expect(INTERNAL_isBlockShadowRootClass(TableCellNode)).toBe(true);
    expect(INTERNAL_isBlockShadowRootClass(QuoteContainerNode)).toBe(true);
    // Declares blocks, but is no shadow root.
    expect(INTERNAL_isBlockShadowRootClass(Box)).toBe(false);
    expect(INTERNAL_isBlockShadowRootClass(ParagraphNode)).toBe(false);
    expect(INTERNAL_isBlockShadowRootClass(Note)).toBe(false);
  });

  test("a holder's body class is one the editor registers", () => {
    using editor = build();
    editor.update(() => {
      expect(INTERNAL_$getBlockHolderClass($create(Note))).toBe(NoteBody);
      expect(INTERNAL_$getBlockHolderClass($create(Labeled))).toBe(null);
      expect(INTERNAL_$getBlockHolderClass($createParagraphNode())).toBe(null);
    });
    using without = build(false);
    without.update(() => {
      expect(INTERNAL_$getBlockHolderClass($create(Note))).toBe(null);
    });
  });
});

describe('wrap, not lift', () => {
  test('a block in a holder with a body goes into a new body after its text', () => {
    using editor = build();
    expect(
      load(editor, () => [
        $put($create(Note), [
          $createTextNode('text'),
          $create(Box).append($p('in a box')),
        ]),
      ]),
    ).toEqual([
      [
        'test-note',
        'text',
        ['test-note-body', ['test-plain-box', ['paragraph', 'in a box']]],
      ],
    ]);
  });

  test('a run of blocks goes into one body, and a paragraph after them too', () => {
    using editor = build();
    expect(
      load(editor, () => [
        $put($create(Note), [
          $createTextNode('a'),
          $p('joined'),
          $create(Box).append($p('b')),
          $createQuoteContainerNode().append($p('c')),
          $p('after'),
        ]),
      ]),
    ).toEqual([
      [
        'test-note',
        'a',
        '\n',
        'joined',
        [
          'test-note-body',
          ['test-plain-box', ['paragraph', 'b']],
          ['quote-container', ['paragraph', 'c']],
          ['paragraph', 'after'],
        ],
      ],
    ]);
  });

  test('without the body class registered, the block is lifted out as before', () => {
    using editor = build(false);
    expect(
      load(editor, () => [
        $put($create(Note), [
          $createTextNode('a'),
          $create(Box).append($p('b')),
          $createTextNode('c'),
        ]),
      ]),
    ).toEqual([
      ['test-note', 'a'],
      ['test-plain-box', ['paragraph', 'b']],
      ['test-note', 'c'],
    ]);
  });

  test('a listed block class that is no body is kept, as any allowed child', () => {
    using editor = build();
    expect(
      load(editor, () => [
        $put($create(Labeled), [
          $createTextNode('a'),
          $create(Box).append($p('b')),
          $createTableNodeWithDimensions(1, 1, false),
        ]),
      ]),
    ).toEqual([
      ['test-labeled', 'a', ['test-plain-box', ['paragraph', 'b']]],
      ['table', ['tablerow', ['tablecell', ['paragraph']]]],
    ]);
  });

  test('the normalization is a fixed point: a second pass changes nothing', () => {
    using editor = build();
    const first = load(editor, () => [
      $put($create(Note), [
        $createTextNode('a'),
        $create(Box).append($p('b')),
        $createTextNode('c'),
        $createTableNodeWithDimensions(1, 1, false),
      ]),
    ]);
    editor.update(
      () => {
        for (const node of $getRoot().getChildren()) {
          node.markDirty();
        }
      },
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map(shape))).toEqual(
      first,
    );
  });
});

describe('inserting a block at a caret in a holder with a body', () => {
  test('goes at the start of the body; the text stays whole in the holder', () => {
    using editor = build();
    load(editor, () => [$put($create(Note), [$createTextNode('abcd')])]);
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(2, 2);
        $insertNodeToNearestRoot($create(Box).append($p('box')));
      },
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map(shape))).toEqual([
      [
        'test-note',
        'abcd',
        [
          'test-note-body',
          ['test-plain-box', ['paragraph', 'box']],
          ['paragraph'],
        ],
      ],
    ]);
  });

  test('without the body class, the holder is split as before', () => {
    using editor = build(false);
    load(editor, () => [$put($create(Note), [$createTextNode('abcd')])]);
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(2, 2);
        $insertNodeToNearestRoot($create(Box).append($p('box')));
      },
      {discrete: true},
    );
    expect(editor.read(() => $getRoot().getChildren().map(shape))).toEqual([
      ['test-note', 'ab'],
      ['test-plain-box', ['paragraph', 'box']],
      ['test-note', 'cd'],
    ]);
  });
});
