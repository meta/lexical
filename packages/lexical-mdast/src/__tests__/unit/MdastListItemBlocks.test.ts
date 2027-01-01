/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  type AnyLexicalExtensionArgument,
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemHead,
  $isListItemNode,
  $isListNode,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {describe, expect, it} from 'vitest';

import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  MdastCommonMarkExtension,
  MdastExtension,
  MdastGfmExtension,
  MdastShortcutsExtension,
  MdastTableExtension,
  MdastTaskListExtension,
} from '../../index';

/*
 * List items that hold blocks (`ListItemBlocksExtension`) in @lexical/mdast:
 * a `listItem` reads as `li > paragraph block*`, its first paragraph the
 * item's head, and writes back as one. Ported from the list item body tests
 * of #10141, with their ordered-tail rule: blocks after a sublist go in an
 * item after the sublist (a nested list is all the item that holds it holds),
 * written back after the sublist in a loose item.
 */

function createEditor(
  structure = true,
  ...extra: AnyLexicalExtensionArgument[]
) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        MdastCommonMarkExtension,
        MdastExtension,
        MdastTableExtension,
        ListExtension,
        ListItemBlocksExtension,
        ...(structure ? [NodeStructureExtension] : []),
        ...extra,
      ],
      name: '[root]',
      theme: {tableScrollableWrapper: 'table-wrapper'},
    }),
  );
}

/** An item is its head's text, then the type of each block after it. */
function $shape(node: LexicalNode): unknown {
  if ($isListNode(node)) {
    return {[node.getListType()]: node.getChildren().map($shape)};
  }
  if ($isListItemNode(node)) {
    return node.getChildren().map($shape);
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

function importMarkdown(editor: LexicalEditor, markdown: string): void {
  editor.update(() => $convertFromMarkdownString(markdown), {discrete: true});
}

function exportMarkdown(editor: LexicalEditor): string {
  return editor.read(() => $convertToMarkdownString());
}

/** Writes the editor's document and reads it into a new editor. */
function expectReadBack(editor: LexicalEditor, structure = true): void {
  const out = exportMarkdown(editor);
  using again = createEditor(structure);
  importMarkdown(again, out);
  expect(again.read($root)).toEqual(editor.read($root));
}

const MARKDOWN = [
  '1. one',
  '',
  '   | a | b |',
  '   | - | - |',
  '   | 1 | 2 |',
  '',
  '2. two',
  '',
  '   ```js',
  '   x = 1',
  '   ```',
  '',
  '3. three',
].join('\n');

describe('list items that hold blocks in Markdown (mdast)', () => {
  for (const structure of [true, false]) {
    it(`keeps a table and a code block in their items, and writes them back there (structure ${structure})`, () => {
      using editor = createEditor(structure);
      importMarkdown(editor, MARKDOWN);
      expect(editor.read($root)).toEqual([
        {number: [['one', 'table'], ['two', 'code'], ['three']]},
      ]);
      const out = exportMarkdown(editor);
      // Each block is written indented under its item.
      expect(out).toMatch(/1\. one\n+ {3}\| a/);
      expect(out).toMatch(/2\. two\n+ {3}```js/);
      expect(out).toContain('3. three');
      expectReadBack(editor, structure);
    });
  }

  it('an item that holds only a block keeps its number, after an empty head', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['1. one', '2. ```js', '   x = 1', '   ```', '3. three'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {number: [['one'], ['', 'code'], ['three']]},
    ]);
    const out = exportMarkdown(editor);
    expect(out).toContain('2. ```js');
    expect(out).toContain('3. three');
    expectReadBack(editor);
  });

  it('an item that opens with a block keeps the text after it', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      [
        '1. one',
        '2. ```js',
        '   x = 1',
        '   ```',
        '',
        '   after',
        '3. three',
      ].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {number: [['one'], ['', 'code', 'paragraph'], ['three']]},
    ]);
    expectReadBack(editor);
  });

  it('a heading and a paragraph after the first paragraph stay in the item, in order', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- text', '', '  ## Title', '', '  more', '- next'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['text', 'heading', 'paragraph'], ['next']]},
    ]);
    expectReadBack(editor);
  });

  it('a block after a sublist goes in an item after the sublist, and is written back after it', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- a', '  - b', '  ```js', '  x = 1', '  ```', '- c'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['a'], [{bullet: [['b']]}], ['', 'code'], ['c']]},
    ]);
    const out = exportMarkdown(editor);
    // The order the Markdown had: the sublist, then the code block, in `a`.
    expect(out.indexOf('- b')).toBeLessThan(out.indexOf('```js'));
    expect(out).not.toMatch(/^- *$/m);
    expectReadBack(editor);
  });

  it('outer, sublist, heading keeps its order through import and export', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- outer', '  - sub', '', '  ## H', '- next'].join('\n'),
    );
    const out = exportMarkdown(editor);
    expect(out.indexOf('outer')).toBeLessThan(out.indexOf('sub'));
    expect(out.indexOf('sub')).toBeLessThan(out.indexOf('## H'));
    expect(out.indexOf('## H')).toBeLessThan(out.indexOf('next'));
    expectReadBack(editor);
  });

  it('a table after a sublist round-trips as a table: the item is written loose', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- outer', '  - sub', '', '  | A |', '  | - |', '  | B |'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['outer'], [{bullet: [['sub']]}], ['', 'table']]},
    ]);
    expectReadBack(editor);
  });

  it('a sublist with nothing after it stays an item of its own (indent nesting)', () => {
    using editor = createEditor();
    importMarkdown(
      editor,
      ['- a', '', '  ## H', '', '  - b', '- c'].join('\n'),
    );
    expect(editor.read($root)).toEqual([
      {bullet: [['a', 'heading'], [{bullet: [['b']]}], ['c']]},
    ]);
    expectReadBack(editor);
  });

  it('a paragraph after a sublist stays in its item, written back after the sublist', () => {
    using editor = createEditor();
    const markdown = '- a\n  - b\n\n  c\n- d';
    importMarkdown(editor, markdown);
    expect(editor.read($root)).toEqual([
      {bullet: [['a'], [{bullet: [['b']]}], ['', 'paragraph'], ['d']]},
    ]);
    // Written back in item `a`, loose (a blank line before its sublist
    // too), so it reads back the same.
    expect(exportMarkdown(editor)).toBe('- a\n\n  - b\n\n  c\n- d');
    expectReadBack(editor);
  });

  for (const checked of [true, false]) {
    it(`a paragraph after the sublist of a task item keeps its checked state (${checked}), and is written back after the sublist`, () => {
      using editor = createEditor(true, MdastTaskListExtension);
      const box = checked ? '[x]' : '[ ]';
      const other = checked ? '[ ]' : '[x]';
      const markdown = `- ${box} a\n\n  - b\n\n  c\n- ${other} d`;
      importMarkdown(editor, markdown);
      const items = () =>
        editor.read(() => {
          const list = $getRoot().getFirstChild();
          return $isListNode(list)
            ? list
                .getChildren()
                .filter($isListItemNode)
                .filter(item => !$isListNode(item.getFirstChild()))
                .map(item => [item.getTextContent().trim(), item.getChecked()])
            : null;
        });
      const expected = [
        ['a', checked],
        ['c', checked],
        ['d', !checked],
      ];
      expect(items()).toEqual(expected);
      expect(exportMarkdown(editor)).toBe(markdown);
      importMarkdown(editor, exportMarkdown(editor));
      expect(items()).toEqual(expected);
    });
  }

  it('a lazy line continues the paragraph of an item it follows', () => {
    using editor = createEditor();
    importMarkdown(editor, '- a\n\n  para\nlazy\n- b');
    expect(editor.read($root)).toEqual([{bullet: [['a', 'paragraph'], ['b']]}]);
    expectReadBack(editor);
  });

  it('two paragraphs of an item are two paragraphs, read back as such', () => {
    using editor = createEditor();
    importMarkdown(editor, '- a\n\n  b\n- c');
    expect(editor.read($root)).toEqual([{bullet: [['a', 'paragraph'], ['c']]}]);
    expectReadBack(editor);
  });

  it('a plain list writes as before', () => {
    using editor = createEditor();
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode().append(
                $createListNode('number').append(
                  $createListItemNode().append($createTextNode('b')),
                ),
              ),
              $createListItemNode().append($createTextNode('c')),
            ),
          );
      },
      {discrete: true},
    );
    expect(exportMarkdown(editor)).toBe('- a\n  1. b\n- c');
  });
});

describe('mdast shortcuts in list items that hold blocks', () => {
  function build(blocks: boolean) {
    return buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          MdastCommonMarkExtension,
          MdastGfmExtension,
          MdastShortcutsExtension,
          ...(blocks ? [ListItemBlocksExtension] : []),
        ],
        name: blocks ? 'blocks' : 'inline',
      }),
    );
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
  }

  for (const marker of ['# ', '> ', '- ', '1. ', '[ ] ', '[x] ', '---']) {
    it(`"${marker}" typed at the start of an item's text does what it does in an item without blocks`, () => {
      const out: string[] = [];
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
        out.push(exportMarkdown(editor));
      }
      expect(out[1]).toBe(out[0]);
    });
  }

  it('"[ ] " on a plain item of a mixed list marks only that item', () => {
    using editor = build(true);
    importMarkdown(editor, '- plain\n- [x] done');
    editor.update(
      () => {
        const list = $getRoot().getFirstChild();
        if ($isListNode(list)) {
          const item = list.getChildAtIndex(0);
          if ($isListItemNode(item)) {
            item.selectStart();
          }
        }
      },
      {discrete: true},
    );
    type(editor, '[ ] ');
    editor.read(() => {
      expect($convertToMarkdownString()).toBe('- [ ] plain\n- [x] done');
      const list = $getRoot().getFirstChild();
      if (!$isListNode(list)) {
        throw new Error('expected a list');
      }
      expect(list.getListType()).toBe('bullet');
    });
  });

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
