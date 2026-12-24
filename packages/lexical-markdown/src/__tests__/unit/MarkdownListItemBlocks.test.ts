/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createCodeNode, CodeExtension} from '@lexical/code-core';
import {
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {$generateHtmlFromNodes} from '@lexical/html';
import {LinkExtension} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  $isListItemHead,
  $isListItemNode,
  $isListNode,
  CheckListExtension,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {
  $convertFromMarkdownString,
  $convertSelectionToMarkdownString,
  $convertToMarkdownString,
  CHECK_LIST,
  registerMarkdownShortcuts,
  TRANSFORMERS as BASE_TRANSFORMERS,
} from '@lexical/markdown';
import {$createHeadingNode, RichTextExtension} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  type AnyLexicalExtension,
  defineExtension,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

/*
 * List items that hold blocks (`ListItemBlocksExtension`) in
 * @lexical/markdown: an item's blocks after its head are written under it,
 * indented to its content as CommonMark nests a block in a list item, and
 * read back into it. Ported from the list item body tests of #10141.
 */

function createEditor(...extra: AnyLexicalExtension[]) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListExtension,
        ListItemBlocksExtension,
        CheckListExtension,
        CodeExtension,
        NodeStructureExtension,
        ...extra,
      ],
      name: 'markdown-list-item-blocks',
    }),
  );
}

const TRANSFORMERS = [CHECK_LIST, ...BASE_TRANSFORMERS];

/** An item is its head's text, then the type of each block after it. */
function $shape(node: LexicalNode): unknown {
  if ($isListNode(node)) {
    return {[node.getListType()]: node.getChildren().map($shape)};
  }
  if ($isListItemNode(node)) {
    const children = node.getChildren().map($shape);
    return node.getChecked() === undefined
      ? children
      : [node.getChecked() ? '[x]' : '[ ]', ...children];
  }
  if ($isListItemHead(node)) {
    return node.getTextContent();
  }
  if ($isElementNode(node) && !node.isInline()) {
    return node.getType();
  }
  return node.getTextContent();
}

const $root = () => $getRoot().getChildren().map($shape);

function importMarkdown(
  editor: LexicalEditor,
  markdown: string,
  shouldPreserveNewLines = false,
): void {
  editor.update(
    () =>
      $convertFromMarkdownString(
        markdown,
        TRANSFORMERS,
        undefined,
        shouldPreserveNewLines,
      ),
    {discrete: true},
  );
}

function exportMarkdown(editor: LexicalEditor): string {
  return editor.read(() => $convertToMarkdownString(TRANSFORMERS));
}

/** Reads `markdown`, checks the shape, and that it writes back as is. */
function expectRoundTrip(markdown: string, shape: unknown[]): void {
  using editor = createEditor();
  importMarkdown(editor, markdown);
  expect(editor.read($root)).toEqual(shape);
  expect(exportMarkdown(editor)).toBe(markdown);
}

describe('list items that hold blocks in @lexical/markdown', () => {
  it('writes a code block under its item, and reads it back into the item', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('one')),
                $createCodeNode('js').append($createTextNode('x = 1')),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = exportMarkdown(editor);
    expect(markdown).toBe('1. one\n   ```js\n   x = 1\n   ```\n2. two');
    using reader = createEditor();
    importMarkdown(reader, markdown);
    expect(reader.read($root)).toEqual([{number: [['one', 'code'], ['two']]}]);
    expect(reader.read($root)).toEqual(editor.read($root));
  });

  it('writes and reads back two code blocks, the second with a blank line in it', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('number').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('one')),
                $createCodeNode('sh').append($createTextNode('npm i')),
                $createCodeNode().append(
                  $createTextNode('added 1'),
                  $createLineBreakNode(),
                  $createLineBreakNode(),
                  $createTextNode('done'),
                ),
              ),
              $createListItemNode().append($createTextNode('two')),
            ),
          );
      },
      {discrete: true},
    );
    const markdown = exportMarkdown(editor);
    expect(markdown).toBe(
      '1. one\n   ```sh\n   npm i\n   ```\n   ```\n   added 1\n\n   done\n   ```\n2. two',
    );
    for (const shouldPreserveNewLines of [false, true]) {
      using reader = createEditor();
      importMarkdown(reader, markdown, shouldPreserveNewLines);
      expect(reader.read($root)).toEqual([
        {number: [['one', 'code', 'code'], ['two']]},
      ]);
      expect(exportMarkdown(reader)).toBe(markdown);
    }
  });

  it("keeps a code block's fence info read into an item", () => {
    expectRoundTrip('1. one\n   ```js title="x"\n   x = 1\n   ```', [
      {number: [['one', 'code']]},
    ]);
  });

  it('still writes the text of a table, which is no list item', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          ListExtension,
          ListItemBlocksExtension,
          TableExtension,
        ],
        name: 'markdown-table-cells',
        theme: {tableScrollableWrapper: 'table-wrapper'},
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
    expect(exportMarkdown(editor)).toBe('before\n\nc1c2\n\nafter');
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
                $createParagraphNode().append($createTextNode('one')),
                $createCodeNode().append($createTextNode('x')),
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

  it("writes a nested item's heading under the item, so the items after it stay items", () => {
    using editor = createEditor();
    editor.update(
      () => {
        const inner = $createListNode('bullet').append(
          $createListItemNode().append(
            $createParagraphNode().append($createTextNode('b')),
            $createHeadingNode('h2').append($createTextNode('H')),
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
    const markdown = exportMarkdown(editor);
    // CommonMark reads `- c` as an item of the nested list.
    expect(markdown).toBe('- a\n    - b\n\n      ## H\n    - c\n- d');
    using reader = createEditor();
    importMarkdown(reader, markdown);
    expect(reader.read($root)).toEqual(editor.read($root));
  });

  it("writes a top-level item's heading under the item when its sublist follows, and reads it back", () => {
    expectRoundTrip('- a\n\n  ## H\n    - b\n- c', [
      {bullet: [['a', 'heading'], [{bullet: [['b']]}], ['c']]},
    ]);
  });

  it('reads a code block under a nested item into that item', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- a', '    - b', '      ```', '      x', '      ```', '- c'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['a'], [{bullet: [['b', 'code']]}], ['c']]},
    ]);
  });

  it('a code block at the margin after a list stays a block of its own', () => {
    using editor = createEditor();
    importMarkdown(editor, ['- a', '```', 'x', '```'].join('\n'));
    expect(editor.read($root)).toEqual([{bullet: [['a']]}, 'code']);
  });

  it('writes a heading and a paragraph under their item, and reads them back into it', () => {
    expectRoundTrip('- one\n\n  ## Title\n\n  note\n- two', [
      {bullet: [['one', 'heading', 'paragraph'], ['two']]},
    ]);
  });

  it("the item's line does not include its blocks' text", () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('one')),
                $createCodeNode().append($createTextNode('code')),
              ),
            ),
          );
      },
      {discrete: true},
    );
    expect(exportMarkdown(editor).split('\n')[0]).toBe('- one');
  });

  it('a line after an item that ends with a code block is a paragraph of its own', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- one', '  ```', '  x', '  ```', 'more'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['one', 'code']]},
      'paragraph',
    ]);
  });

  it('a paragraph after a blank line under an item is a paragraph of the item', () => {
    expectRoundTrip('- a\n\n  b\n- c', [{bullet: [['a', 'paragraph'], ['c']]}]);
  });

  it('a lazy line continues the paragraph of an item it follows', () => {
    for (const structure of [true, false]) {
      using editor = structure
        ? createEditor()
        : buildEditorFromExtensions(
            defineExtension({
              dependencies: [
                RichTextExtension,
                ListExtension,
                ListItemBlocksExtension,
                CodeExtension,
              ],
              name: 'markdown-list-item-blocks-no-structure',
            }),
          );
      importMarkdown(editor, '- a\n\n  para\nlazy\n- b');
      expect(editor.read($root)).toEqual([
        {bullet: [['a', 'paragraph'], ['b']]},
      ]);
      expect(
        editor.read(() =>
          ($getRoot().getFirstChildOrThrow() as ElementNode).getTextContent(),
        ),
      ).toContain('para\nlazy');
    }
  });

  it('a line at the margin after a code block of an item is not lazy', () => {
    using editor = createEditor();
    importMarkdown(editor, '- a\n\n  ```\n  x\n  ```\nafter');
    expect(editor.read($root)).toEqual([
      {bullet: [['a', 'code']]},
      'paragraph',
    ]);
  });

  it('a heading at the margin after a paragraph of an item ends the list', () => {
    using editor = createEditor();
    importMarkdown(editor, '- a\n\n  para\n# H');
    expect(editor.read($root)).toEqual([
      {bullet: [['a', 'paragraph']]},
      'heading',
    ]);
  });

  it('a line right under an item continues its text', () => {
    for (const markdown of ['- a\n  b', '- a\nb']) {
      using editor = createEditor();
      importMarkdown(editor, markdown);
      expect(editor.read($root)).toEqual([{bullet: [['a\nb']]}]);
    }
  });

  it('a block after a sublist goes in an item after it, and is written back after the sublist', () => {
    const markdown = ['- a', '    - b', '', '  ## H', '- c'].join('\n');
    expectRoundTrip(markdown, [
      {bullet: [['a'], [{bullet: [['b']]}], ['', 'heading'], ['c']]},
    ]);
  });

  const $paragraph = (text: string) =>
    $createParagraphNode().append($createTextNode(text));
  const $li = (text: string) => $createListItemNode().append($paragraph(text));
  /**
   * A list with an item that holds `$content` between two others. Held as it is
   * by an update without transforms, as a document read from storage holds it:
   * an edit would put each part in an item of its own.
   */
  const storeItem = (
    editor: LexicalEditor,
    type: 'bullet' | 'check' | 'number',
    $content: () => LexicalNode[],
  ) =>
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode(type).append(
              $li('one'),
              $createListItemNode().splice(0, 0, $content()),
              $li('five'),
            ),
          );
      },
      {discrete: true, skipTransforms: true},
    );

  it.each([
    [
      'two lists and a paragraph',
      'bullet',
      () => [
        $createListNode('bullet').append($li('two')),
        $createListNode('number').append($li('three')),
        $paragraph('four'),
      ],
      '- one\n    - two\n    1. three\n- four\n- five',
    ],
    [
      'two lists',
      'bullet',
      () => [
        $createListNode('bullet').append($li('two')),
        $createListNode('number').append($li('three')),
      ],
      '- one\n    - two\n    1. three\n- five',
    ],
    [
      'a list and a paragraph',
      'number',
      () => [$createListNode('bullet').append($li('two')), $paragraph('three')],
      '1. one\n    - two\n2. three\n3. five',
    ],
    [
      'a paragraph between two lists',
      'check',
      () => [
        $createListNode('bullet').append($li('two')),
        $paragraph('three'),
        $createListNode('number').append($li('four')),
      ],
      '- [ ] one\n    - two\n- [ ] three\n    1. four\n- [ ] five',
    ],
  ] as const)(
    'an item stored with a nested list first is written as after an edit: %s',
    (_name, type, $content, markdown) => {
      using editor = createEditor();
      storeItem(editor, type, $content);
      expect(exportMarkdown(editor)).toBe(markdown);
      const $markDirty = (node: LexicalNode) => {
        node.markDirty();
        if ($isElementNode(node)) {
          node.getChildren().forEach($markDirty);
        }
      };
      editor.update(() => $markDirty($getRoot()), {discrete: true});
      expect(exportMarkdown(editor)).toBe(markdown);
    },
  );

  it('an item stored with a nested list first and more after it reads back', () => {
    using editor = createEditor();
    storeItem(editor, 'bullet', () => [
      $createListNode('bullet').append($li('two')),
      $createListNode('number').append($li('three')),
      $paragraph('four'),
    ]);
    expectRoundTrip(exportMarkdown(editor), [
      {
        bullet: [
          ['one'],
          [{bullet: [['two']]}],
          [{number: [['three']]}],
          ['four'],
          ['five'],
        ],
      },
    ]);
    // What a selection leaves out of the blocks is not left out of the text.
    const selected = editor.read(() => {
      const two = $getRoot().getAllTextNodes()[1];
      const selection = $createRangeSelection();
      selection.anchor.set(two.getKey(), 0, 'text');
      selection.focus.set(two.getKey(), 3, 'text');
      return $convertSelectionToMarkdownString(TRANSFORMERS, selection);
    });
    expect(selected.match(/\w{3,}/g)).toEqual(['two']);
  });

  it('a check list item keeps its blocks and its check', () => {
    expectRoundTrip('- [x] a\n\n  ## H\n- [ ] b', [
      {
        check: [
          ['[x]', 'a', 'heading'],
          ['[ ]', 'b'],
        ],
      },
    ]);
  });

  it('an item that opens with a code block reads it after an empty head', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['1. one', '2. ```js', '   x = 1', '   ```', '3. three'].join('\n'),
    );
    // The fence on the item's line is read as the item's text, as without
    // blocks.
    expect(editor.read(() => $getRoot().getTextContent())).toContain('x = 1');
  });
});

describe('Markdown shortcuts in list items that hold blocks', () => {
  function build(blocks: boolean) {
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          ListExtension,
          CheckListExtension,
          CodeExtension,
          LinkExtension,
          ...(blocks ? [ListItemBlocksExtension] : []),
        ],
        name: blocks ? 'shortcut-blocks' : 'shortcut-inline',
      }),
    );
    registerMarkdownShortcuts(editor, TRANSFORMERS);
    return editor;
  }

  function type(editor: LexicalEditor, text: string): void {
    for (const char of text) {
      editor.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            selection.insertText(char);
          }
        },
        {discrete: true},
      );
    }
    // The shortcut runs from an update listener.
    editor.update(() => {}, {discrete: true});
  }

  for (const marker of ['# ', '> ', '``` ', '- ', '1. ', '[ ] ', '[x] ']) {
    it(`"${marker}" typed at the start of an item's text does what it does in an item without blocks`, () => {
      const html: string[] = [];
      for (const blocks of [false, true]) {
        using editor = build(blocks);
        editor.update(
          () => {
            const item = $createListItemNode().append($createTextNode('x'));
            $getRoot().clear().append($createListNode('bullet').append(item));
            item.selectStart();
          },
          {discrete: true},
        );
        type(editor, marker);
        html.push(editor.read(() => $generateHtmlFromNodes(editor)));
      }
      expect(html[1]).toBe(html[0]);
    });
  }

  it('"# " typed in a paragraph of an item after its head makes a heading there', () => {
    using editor = build(true);
    editor.update(
      () => {
        const paragraph = $createParagraphNode().append($createTextNode('x'));
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('a')),
                paragraph,
              ),
            ),
          );
        paragraph.selectStart();
      },
      {discrete: true},
    );
    type(editor, '# ');
    expect(editor.read($root)).toEqual([{bullet: [['a', 'heading']]}]);
  });
});
