/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {$createCodeNode, CodeExtension} from '@lexical/code-core';
import {
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createListItemBodyNode,
  $createListItemNode,
  $createListNode,
  $isListItemBodyNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
} from '@lexical/list';
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  TRANSFORMERS,
} from '@lexical/markdown';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  defineExtension,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

/*
 * A list item's body (`ListItemBodyNode`) in @lexical/markdown: a body of
 * code blocks is written under its item, indented to the item's content, and
 * read back into the item's body; any other body is written at the margin
 * after its item, where the line-based import reads its blocks as blocks of
 * their own (nothing is lost). Ported from the block item tests of
 * meta/lexical#10090.
 */

function createEditor() {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListExtension,
        CodeExtension,
        NodeStructureExtension,
      ],
      name: 'markdown-list-item-body',
    }),
  );
}

function $shape(node: LexicalNode): unknown {
  if ($isListNode(node)) {
    return {[node.getListType()]: node.getChildren().map($shape)};
  }
  if ($isListItemNode(node)) {
    return node.getChildren().map($shape);
  }
  if ($isListItemBodyNode(node)) {
    return {body: node.getChildren().map($shape)};
  }
  if ($isElementNode(node) && !node.isInline()) {
    return node.getType();
  }
  return node.getTextContent();
}

const $root = () => $getRoot().getChildren().map($shape);

describe('list item bodies in @lexical/markdown', () => {
  it('writes a body of code under its item, and reads it back into the body', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createTextNode('one'),
                $createListItemBodyNode().append(
                  $createCodeNode('js').append($createTextNode('x = 1')),
                ),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown).toBe('1. one\n   ```js\n   x = 1\n   ```\n2. two');
    using reader = createEditor();
    reader.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(reader.read($root)).toEqual([
      {number: [['one', {body: ['code']}], ['two']]},
    ]);
    expect(reader.read($root)).toEqual(editor.read($root));
  });

  it('writes and reads back a body of two code blocks, the second with a blank line in it', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createTextNode('one'),
                $createListItemBodyNode().append(
                  $createCodeNode('sh').append($createTextNode('npm i')),
                  $createCodeNode().append(
                    $createTextNode('added 1'),
                    $createLineBreakNode(),
                    $createLineBreakNode(),
                    $createTextNode('done'),
                  ),
                ),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown).toBe(
      '1. one\n   ```sh\n   npm i\n   ```\n   ```\n   added 1\n\n   done\n   ```\n2. two',
    );
    for (const shouldPreserveNewLines of [false, true]) {
      using reader = createEditor();
      reader.update(
        () =>
          $convertFromMarkdownString(
            markdown,
            TRANSFORMERS,
            undefined,
            shouldPreserveNewLines,
          ),
        {discrete: true},
      );
      expect(reader.read($root)).toEqual([
        {number: [['one', {body: ['code', 'code']}], ['two']]},
      ]);
      expect(reader.read(() => $convertToMarkdownString(TRANSFORMERS))).toBe(
        markdown,
      );
    }
  });

  it("keeps a code block's fence info read into a body", () => {
    using editor = createEditor();
    const markdown = '1. one\n   ```js title="x"\n   x = 1\n   ```';
    editor.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([{number: [['one', {body: ['code']}]]}]);
    expect(editor.read(() => $convertToMarkdownString(TRANSFORMERS))).toBe(
      markdown,
    );
  });

  it('still writes the text of a table and of other shadow roots, which are no list item body', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [RichTextExtension, ListExtension, TableExtension],
        name: 'markdown-table-cells',
      }),
    );
    editor.update(
      () => {
        const table = $createTableNodeWithDimensions(1, 2, false);
        const [c1, c2] = (table.getFirstChildOrThrow() as ElementNode)
          .getChildren()
          .map(cell => (cell as ElementNode).getFirstChildOrThrow());
        (c1 as ElementNode).append($createTextNode('c1'));
        (c2 as ElementNode).append($createTextNode('c2'));
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append($createTextNode('before')),
            table,
            $createParagraphNode().append($createTextNode('after')),
          );
      },
      {discrete: true},
    );
    // As before this change: no table transformer, the cells' text in a line.
    expect(editor.read(() => $convertToMarkdownString(TRANSFORMERS))).toBe(
      'before\n\nc1c2\n\nafter',
    );
  });

  it('exports in an editor state read, with no active editor', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createTextNode('one'),
                $createListItemBodyNode().append(
                  $createCodeNode().append($createTextNode('x')),
                ),
              ),
            ),
          );
      },
      {discrete: true},
    );
    expect(
      editor
        .getEditorState()
        .read(() => $convertToMarkdownString(TRANSFORMERS)),
    ).toBe('- one\n  ```\n  x\n  ```');
  });

  it("writes a nested item's heading body under the item, so the items after it stay items", () => {
    using editor = createEditor();
    editor.update(
      () => {
        const inner = $createListNode('bullet').append(
          $createListItemNode().append(
            $createTextNode('b'),
            $createListItemBodyNode().append(
              $createHeadingNode('h2').append($createTextNode('H')),
            ),
          ),
          $createListItemNode().append($createTextNode('c')),
        );
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode().append(inner),
              $createListItemNode().append($createTextNode('d')),
            ),
          );
      },
      {discrete: true},
    );
    // CommonMark reads `- c` as an item of the nested list, not a code block.
    expect(editor.read(() => $convertToMarkdownString(TRANSFORMERS))).toBe(
      '- a\n    - b\n\n      ## H\n\n    - c\n- d',
    );
  });

  it("writes a top-level item's heading body under the item when its sublist follows", () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createTextNode('a'),
                $createListItemBodyNode().append(
                  $createHeadingNode('h2').append($createTextNode('H')),
                ),
              ),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $createListItemNode().append($createTextNode('b')),
                ),
              ),
              $createListItemNode().append($createTextNode('c')),
            ),
          );
      },
      {discrete: true},
    );
    // At the margin, the sublist after it would read as an indented code
    // block.
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown).toBe('- a\n\n  ## H\n\n    - b\n- c');
    // The line-based import reads the indented body back as text, but none
    // of the text is lost.
    using reader = createEditor();
    reader.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    const text = reader.read(() => $getRoot().getTextContent());
    for (const part of ['a', 'H', 'b', 'c']) {
      expect(text).toContain(part);
    }
  });

  it('reads a code block under a nested item into that item', () => {
    using editor = createEditor();
    const markdown = [
      '- a',
      '    - b',
      '      ```',
      '      x',
      '      ```',
      '- c',
    ].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([
      {
        bullet: [['a'], [{bullet: [['b', {body: ['code']}]]}], ['c']],
      },
    ]);
  });

  it('a code block at the margin after a list stays a block of its own', () => {
    using editor = createEditor();
    const markdown = ['- a', '```', 'x', '```'].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(editor.read($root)).toEqual([{bullet: [['a']]}, 'code']);
  });

  it('writes any other body at the margin after its item; nothing is lost', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createTextNode('one'),
                $createListItemBodyNode().append(
                  $createHeadingNode('h2').append($createTextNode('Title')),
                  $createParagraphNode().append($createTextNode('note')),
                ),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown).toBe('- one\n\n## Title\n\nnote\n\n- two');
    using reader = createEditor();
    reader.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    expect(reader.read($root)).toEqual([
      {bullet: [['one']]},
      'heading',
      'paragraph',
      {bullet: [['two']]},
    ]);
  });

  it("the item's text does not include its body's text", () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createTextNode('one'),
                $createListItemBodyNode().append(
                  $createCodeNode().append($createTextNode('code')),
                ),
              ),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    expect(markdown.split('\n')[0]).toBe('- one');
  });

  it('a line after an item that ends with a body is not put after the body in the item', () => {
    using editor = createEditor();
    const markdown = ['- one', '  ```', '  x', '  ```', 'more'].join('\n');
    editor.update(() => $convertFromMarkdownString(markdown, TRANSFORMERS), {
      discrete: true,
    });
    // The body ends with a code block, which a lazy line does not continue:
    // the line is a paragraph of its own.
    expect(editor.read($root)).toEqual([
      {bullet: [['one', {body: ['code']}]]},
      'paragraph',
    ]);
  });
});
