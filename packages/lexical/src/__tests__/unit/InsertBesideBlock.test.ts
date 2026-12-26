/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A block that holds a block first and then text (a list item with a heading
// and text after it): inline nodes are inserted at the caret in that text.

import {$insertDataTransferForRichText} from '@lexical/clipboard';
import {$createCodeNode, CodeExtension} from '@lexical/code-core';
import {
  type AnyLexicalExtension,
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  TableExtension,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  defineExtension,
  type ElementNode,
  INSERT_LINE_BREAK_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type RangeSelection,
} from 'lexical';
import {assert, describe, expect, test, vi} from 'vitest';

const SETUPS: [string, AnyLexicalExtension[]][] = [
  ['ListExtension', []],
  ['NodeStructureExtension', [NodeStructureExtension]],
  ['ListItemBlocksExtension', [ListItemBlocksExtension]],
  [
    'ListItemBlocksExtension and NodeStructureExtension',
    [ListItemBlocksExtension, NodeStructureExtension],
  ],
];

const $text = (text: string) => $createTextNode(text);
const $item = (...content: LexicalNode[]) =>
  $createListItemNode().splice(0, 0, content);

const $table = (...content: LexicalNode[]) =>
  $createTableNode().append(
    $createTableRowNode().append($createTableCellNode().splice(0, 0, content)),
  );

const BLOCKS: [string, () => ElementNode][] = [
  ['a code block', () => $createCodeNode().append($text('block'))],
  ['a heading', () => $createHeadingNode('h1').append($text('block'))],
  ['a quote', () => $createQuoteNode().append($text('block'))],
  ['a list', () => $createListNode('bullet').append($item($text('block')))],
  ['a table', () => $table($createParagraphNode().append($text('block')))],
];

const HOLDERS: [string, (content: LexicalNode[]) => LexicalNode][] = [
  [
    'a list item',
    content => $createListNode('bullet').append($item(...content)),
  ],
  ['a paragraph', content => $createParagraphNode().append(...content)],
  [
    'a list item in an item with text',
    content =>
      $createListNode('bullet').append(
        $item(
          $text('outer'),
          $createListNode('bullet').append($item(...content)),
        ),
      ),
  ],
];

function build(
  extensions: AnyLexicalExtension[],
  $holder: (content: LexicalNode[]) => LexicalNode,
  $content: () => LexicalNode[],
) {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListExtension,
        LinkExtension,
        CodeExtension,
        TableExtension,
        ...extensions,
      ],
      name: 'host',
      onError: error => {
        throw error;
      },
    }),
  );
  editor.setRootElement(document.createElement('div'));
  editor.update(
    () => void $getRoot().clear().append($holder($content())),
    // As a document read from storage: an edit may lift the block out.
    {discrete: true, skipTransforms: true},
  );
  return editor;
}

const $select = (text: string, start: number, end: number): RangeSelection => {
  const node = $getRoot()
    .getAllTextNodes()
    .find(n => n.getTextContent() === text);
  assert(node !== undefined, text);
  return node.select(start, end);
};

/** The inline content of the block around the caret, `|` the caret. */
const line = (editor: LexicalEditor) =>
  editor.read(() => {
    const selection = $getSelection();
    assert($isRangeSelection(selection) && selection.isCollapsed(), 'a caret');
    const {anchor} = selection;
    let block: LexicalNode = anchor.getNode();
    while (!$isElementNode(block) || block.isInline()) {
      block = block.getParentOrThrow();
    }
    const $show = (node: LexicalNode): string => {
      const at = anchor.key === node.getKey() ? anchor.offset : -1;
      if ($isElementNode(node)) {
        const parts = node
          .getChildren()
          .filter(child => !$isElementNode(child) || child.isInline() || at < 0)
          .map($show);
        if (at >= 0) {
          parts.splice(at, 0, '|');
        }
        return node.isInline() ? `<${parts.join('')}>` : parts.join('');
      }
      const text = $isLineBreakNode(node) ? '/' : node.getTextContent();
      return at < 0 ? text : `${text.slice(0, at)}|${text.slice(at)}`;
    };
    return block
      .getChildren()
      .filter(child => !$isElementNode(child) || child.isInline())
      .map($show)
      .join('');
  });

const paste = (editor: LexicalEditor, start: number, end: number, plain = '') =>
  editor.update(
    () => {
      const data = new DataTransfer();
      data.setData('text/html', '<b>new</b>');
      if (plain !== '') {
        data.setData('text/plain', plain);
      }
      $insertDataTransferForRichText(data, $select('word', start, end), editor);
    },
    {discrete: true},
  );

const EDITS: [string, (editor: LexicalEditor) => void, RegExp][] = [
  [
    'a line break',
    editor => {
      editor.update(() => void $select('word', 2, 2), {discrete: true});
      editor.dispatchCommand(INSERT_LINE_BREAK_COMMAND, false);
      editor.update(() => {}, {discrete: true});
    },
    /^wo\/\|?rd/,
  ],
  [
    'a link',
    editor =>
      editor.update(
        () =>
          $select('word', 2, 2).insertNodes([
            $createLinkNode('https://example.com').append($text('new')),
          ]),
        {discrete: true},
      ),
    /^wo<new\|>rd tail$/,
  ],
  ['a paste', editor => paste(editor, 2, 2), /^wonew\|rd tail$/],
  ['a paste over the word', editor => paste(editor, 0, 4), /^new\| tail$/],
];

describe.each(SETUPS)('with %s', (_setup, extensions) => {
  describe.each(HOLDERS)('in %s', (_holder, $holder) => {
    test.each(
      BLOCKS.flatMap(([block, $block]) =>
        EDITS.map(([edit, run, expected]) => ({
          $block,
          block,
          edit,
          expected,
          run,
        })),
      ),
    )('$edit after $block', ({$block, run, expected}) => {
      using editor = build(extensions, $holder, () => [
        $block(),
        $text('word'),
        $text(' tail').toggleFormat('italic'),
      ]);
      const words = () =>
        editor.read(() =>
          $getRoot()
            .getAllTextNodes()
            .map(node => node.getTextContent().trim())
            .join(' '),
        );
      const before = words();
      run(editor);
      expect(line(editor).replace(/^\|(?=wo)/, '')).toMatch(expected);
      // Nothing else is moved or lost.
      expect(words().replace(/\bwo( new)? rd\b|\bnew\b/, 'word')).toBe(before);
    });
  });
});

test('a caret between the block and the text, and one in a link', () => {
  const $content = () => [
    $createHeadingNode('h1').append($text('block')),
    $createLinkNode('https://example.com').append($text('word')),
  ];
  using between = build([], HOLDERS[0][1], $content);
  between.update(
    () => {
      const link = $select('word', 0, 0).anchor.getNode().getParentOrThrow();
      link
        .getParentOrThrow()
        .select(1, 1)
        .insertNodes([$text('new')]);
    },
    {discrete: true},
  );
  expect(line(between)).toBe('new|<word>');
  using inLink = build([], HOLDERS[0][1], $content);
  inLink.update(() => $select('word', 2, 2).insertNodes([$text('new')]), {
    discrete: true,
  });
  expect(line(inLink)).toBe('<wo>new|<rd>');
});

test.each(BLOCKS)(
  'a paste over all the text there is after %s',
  (_block, $block) => {
    for (const [, $holder] of HOLDERS) {
      using editor = build([], $holder, () => [$block(), $text('word')]);
      paste(editor, 0, 4);
      expect(line(editor)).toBe('new|');
    }
  },
);

test('a paste over a backward selection that ends in the text after the block', () => {
  using editor = build([], HOLDERS[0][1], () => [
    $createHeadingNode('h1').append($text('block')),
    $text('word'),
  ]);
  editor.update(
    () => {
      $getRoot().append($createParagraphNode().append($text('next')));
      const {anchor} = $select('word', 0, 0);
      const {key} = anchor;
      const selection = $select('next', 2, 2);
      selection.focus.set(key, 0, 'text');
      expect(selection.isBackward()).toBe(true);
      const data = new DataTransfer();
      data.setData('text/html', '<b>new</b>');
      $insertDataTransferForRichText(data, selection, editor);
    },
    {discrete: true},
  );
  // Whether what is left of the next paragraph joins this line is up to
  // `removeText`, and not checked here.
  expect(line(editor)).toMatch(/^new\|/);
  expect(editor.read(() => $getRoot().getTextContent()).trim()).toMatch(
    /^block\s+new\s*xt$/,
  );
});

describe('where the caret is not in such a block, a paste is what it was', () => {
  // These have no text block: the paste falls back to plain text.
  const pasted = (editor: LexicalEditor, run: () => void) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    run();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
    return editor.read(() =>
      $getRoot()
        .getAllTextNodes()
        .map(node => node.getTextContent()),
    );
  };

  test('text right in a table cell, in a list item that holds blocks', () => {
    using editor = build([ListItemBlocksExtension], HOLDERS[0][1], () => [
      $createParagraphNode(),
      $table($text('word')),
    ]);
    expect(pasted(editor, () => paste(editor, 4, 4, 'new'))).toEqual([
      'wordnew',
    ]);
  });

  test('between two blocks, with no text beside them', () => {
    using editor = build([], HOLDERS[0][1], () => [
      $createParagraphNode().append($text('one')),
      $createParagraphNode().append($text('two')),
    ]);
    const shown = pasted(editor, () =>
      editor.update(
        () => {
          const item = $select('one', 0, 0).anchor.getNode().getParentOrThrow();
          const selection = item.getParentOrThrow().select(1, 1);
          const data = new DataTransfer();
          data.setData('text/html', '<b>new</b>');
          data.setData('text/plain', 'new');
          $insertDataTransferForRichText(data, selection, editor);
        },
        {discrete: true},
      ),
    );
    expect(shown).toEqual(['one', 'newtwo']);
  });
});
