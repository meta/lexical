/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$insertDataTransferForRichText} from '@lexical/clipboard';
import {
  $createHorizontalRuleNode,
  buildEditorFromExtensions,
  HorizontalRuleExtension,
  HorizontalRuleNode,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createLinkNode,
  $isLinkNode,
  LinkExtension,
  LinkNode,
} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {
  $createQuoteContainerNode,
  QuoteContainerNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {TableExtension} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $nodesOfType,
  type AnyLexicalExtensionArgument,
  defineExtension,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// A link holds only inline content. Where a pasted `<a>` wraps blocks, the
// text of each of them gets the link, however deep it is.

const $describe = (node: LexicalNode): string =>
  $isElementNode(node)
    ? `${node.getType()}(${node.getChildren().map($describe).join(' ')})`
    : JSON.stringify(node.getTextContent());

const a = (html: string) => `<a href="https://example.com">${html}</a>`;
const table = (...cells: string[]) =>
  `<table><tbody><tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr></tbody></table>`;

const CASES: [string, string, string[]][] = [
  ['a list', a('<ul><li>one</li><li>two</li></ul>'), ['one', 'two']],
  [
    'a nested list',
    a('<ul><li>one<ul><li>in</li></ul></li></ul>'),
    ['one', 'in'],
  ],
  ['a list in a cell', a(table('<ul><li>one</li></ul>', 'z')), ['one', 'z']],
  [
    'lists of several items in a cell',
    a(table('<ol><li>one</li><li>two</li></ol>', 'z')),
    ['one', 'two', 'z'],
  ],
  [
    'a nested list in a cell',
    a(table('<ul><li>one<ul><li>in</li></ul></li></ul>', 'z')),
    ['one', 'in', 'z'],
  ],
  [
    'text and a list in a cell',
    a(table('t<ul><li>one</li></ul>')),
    ['t', 'one'],
  ],
  [
    'a table in a cell',
    a(table(table('<ul><li>one</li></ul>'), 'z')),
    ['one', 'z'],
  ],
  [
    'cells of every kind',
    a(
      table(
        '<blockquote>q</blockquote>',
        '<ul><li>one</li><li>two</li></ul>',
        '<h2>h</h2>txt',
        '',
      ),
    ),
    ['q', 'one', 'two', 'h', 'txt'],
  ],
  [
    'text before a list in a quote',
    a('<blockquote>t<ul><li>one</li></ul></blockquote>'),
    ['t', 'one'],
  ],
  ['a list between text', a('x<ul><li>one</li></ul>y'), ['x', 'one', 'y']],
];

/** The whole tree of `cells of every kind`, by editor. */
const cellsOfEveryKind = (items: string) =>
  `table(tablerow(tablecell(quote(link("q"))) tablecell(list(${items})) tablecell(heading(link("h")) paragraph(link("txt"))) tablecell(paragraph())))`;
const CELLS_OF_EVERY_KIND: Record<string, string> = {
  plain: cellsOfEveryKind('listitem(link("one")) listitem(link("two"))'),
  'with ListItemBlocksExtension': cellsOfEveryKind(
    'listitem(paragraph(link("one"))) listitem(paragraph(link("two")))',
  ),
  'with NodeStructureExtension': cellsOfEveryKind(
    'listitem(link("one")) listitem(link("two"))',
  ),
};

const EDITORS: [string, AnyLexicalExtensionArgument[]][] = [
  ['plain', []],
  ['with NodeStructureExtension', [NodeStructureExtension]],
  ['with ListItemBlocksExtension', [ListItemBlocksExtension]],
];

describe.each(EDITORS)('pasting a link around blocks, %s', (name, extra) => {
  test.each(CASES)(
    '%s: every text is there, once, in the link',
    (paste, html, texts) => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            LinkExtension,
            ListExtension,
            TableExtension,
            ...extra,
          ],
          name: 'host',
          nodes: () => [QuoteContainerNode],
          onError: e => {
            throw e;
          },
        }),
      );
      editor.setRootElement(document.createElement('div'));
      editor.update(
        () => {
          const selection = $getRoot().clear().selectEnd();
          const data = new DataTransfer();
          data.setData('text/html', html);
          $insertDataTransferForRichText(data, selection, editor);
          assert($getSelection() !== null, 'a selection');
        },
        {discrete: true},
      );
      const shown = editor.read(() =>
        $getRoot().getChildren().map($describe).join(' / '),
      );
      expect([...shown.matchAll(/"([^"]*)"/g)].map(m => m[1])).toEqual(texts);
      for (const text of texts) {
        expect(shown).toContain(`link("${text}")`);
      }
      // Inline content only.
      expect(shown).not.toMatch(/link\((?!")/);
      if (paste === 'cells of every kind') {
        expect(shown).toBe(CELLS_OF_EVERY_KIND[name]);
      }
    },
  );

  test('a quote that holds a list: every text is there, once, in the link', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          LinkExtension,
          ListExtension,
          TableExtension,
          ...extra,
        ],
        name: 'host',
        nodes: () => [QuoteContainerNode],
        onError: e => {
          throw e;
        },
      }),
    );
    const $li = (text: string) =>
      $createListItemNode().append($createTextNode(text));
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append(
              $createLinkNode('https://example.com').append(
                $createQuoteContainerNode().append(
                  $createParagraphNode().append($createTextNode('q')),
                  $createListNode('bullet').append($li('one'), $li('two')),
                ),
              ),
            ),
          );
      },
      {discrete: true},
    );
    const shown = editor.read(() =>
      $getRoot().getChildren().map($describe).join(' / '),
    );
    expect([...shown.matchAll(/"([^"]*)"/g)].map(m => m[1])).toEqual([
      'q',
      'one',
      'two',
    ]);
    for (const text of ['q', 'one', 'two']) {
      expect(shown).toContain(`link("${text}")`);
    }
    expect(shown).not.toMatch(/link\((?!")/);
  });

  // NodeStructureExtension lifts the blocks itself, and still puts the cell's
  // link inside the other one, as it did before.
  const testOwnLink = extra.includes(NodeStructureExtension)
    ? test.fails
    : test;
  testOwnLink(
    'a cell with a link of its own: it keeps it, and the rest gets the link around the table',
    () => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            LinkExtension,
            ListExtension,
            TableExtension,
            ...extra,
          ],
          name: 'host',
          nodes: () => [QuoteContainerNode],
          onError: e => {
            throw e;
          },
        }),
      );
      const inner = '<a href="https://inner.example.com">in</a>';
      editor.setRootElement(document.createElement('div'));
      editor.update(
        () => {
          const data = new DataTransfer();
          data.setData(
            'text/html',
            a(table(`b ${inner} c`, inner, `<ul><li>d ${inner}</li></ul>`)),
          );
          $insertDataTransferForRichText(
            data,
            $getRoot().clear().selectEnd(),
            editor,
          );
        },
        {discrete: true},
      );
      const links = editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(text => {
            const parents = text.getParents().filter($isLinkNode);
            return [
              text.getTextContent().trim(),
              ...parents.map(l => l.getURL()),
            ];
          }),
      );
      expect(links).toEqual([
        ['b', 'https://example.com'],
        ['in', 'https://inner.example.com'],
        ['c', 'https://example.com'],
        ['in', 'https://inner.example.com'],
        ['d', 'https://example.com'],
        ['in', 'https://inner.example.com'],
      ]);
    },
  );

  test.each([
    ['a cell', table('one<hr>two')],
    ['a list item', '<ul><li>one<hr>two</li></ul>'],
  ])(
    'a horizontal rule in %s: it stays outside the link, and the text around it is linked',
    (_holder, html) => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            LinkExtension,
            ListExtension,
            TableExtension,
            HorizontalRuleExtension,
            ...extra,
          ],
          name: 'host',
          onError: e => {
            throw e;
          },
        }),
      );
      editor.setRootElement(document.createElement('div'));
      editor.update(
        () => {
          const data = new DataTransfer();
          data.setData('text/html', a(html));
          $insertDataTransferForRichText(
            data,
            $getRoot().clear().selectEnd(),
            editor,
          );
        },
        {discrete: true},
      );
      editor.read(() => {
        const rules = $nodesOfType(HorizontalRuleNode);
        expect(rules.length).toBe(1);
        expect(rules[0].getParents().filter($isLinkNode)).toEqual([]);
        const texts = $getRoot().getAllTextNodes();
        expect(texts.map(text => text.getTextContent())).toEqual([
          'one',
          'two',
        ]);
        expect(texts.every(text => $isLinkNode(text.getParent()))).toBe(true);
      });
    },
  );

  test.each([0, 1, 2])(
    'a decorator that is not inline, in a linked paragraph (in %i quotes): as before, it keeps the link',
    quotes => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            RichTextExtension,
            LinkExtension,
            HorizontalRuleExtension,
            ...extra,
          ],
          name: 'host',
          nodes: () => [QuoteContainerNode],
          onError: e => {
            throw e;
          },
        }),
      );
      editor.update(
        () => {
          // As a pasted `<a><p>one<img></p></a>`, where the image is a block.
          const $paragraph = () =>
            $createParagraphNode().append(
              $createTextNode('one'),
              $createHorizontalRuleNode(),
            );
          let content: ElementNode = $paragraph();
          for (let n = 0; n < quotes; n++) {
            content = $createQuoteContainerNode().append(content);
          }
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append(
                $createLinkNode('https://example.com').append(content),
              ),
            );
        },
        {discrete: true},
      );
      editor.read(() => {
        const links = $nodesOfType(LinkNode);
        expect(links.length).toBe(1);
        // NodeStructureExtension takes it out itself, as it did before.
        expect(links[0].getChildren().map(node => node.getType())).toEqual(
          extra.includes(NodeStructureExtension)
            ? ['text']
            : ['text', 'horizontalrule'],
        );
      });
    },
  );

  const inner = '<a href="https://inner.example.com">in</a>';
  test.each([
    ['only empty cells', table('', '')],
    ['only cells with links of their own', table(inner, inner)],
  ])('a table with %s: nothing is left after it', (_c, html) => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          LinkExtension,
          ListExtension,
          TableExtension,
          ...extra,
        ],
        name: 'host',
        nodes: () => [QuoteContainerNode],
        onError: e => {
          throw e;
        },
      }),
    );
    editor.setRootElement(document.createElement('div'));
    editor.update(
      () => {
        const data = new DataTransfer();
        data.setData('text/html', a(html));
        $insertDataTransferForRichText(
          data,
          $getRoot().clear().selectEnd(),
          editor,
        );
      },
      {discrete: true},
    );
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(node => node.getType()),
      ),
    ).toEqual(['table']);
  });
});
