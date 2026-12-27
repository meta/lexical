/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $insertDataTransferForRichText,
  ClipboardDOMImportExtension,
} from '@lexical/clipboard';
import {
  type AnyLexicalExtensionArgument,
  BlockIdExtension,
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
  HorizontalRuleExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  $generateNodesFromDOM,
  DOMImportExtension,
  domOverride,
  DOMRenderExtension,
} from '@lexical/html';
import {BlockIdHTMLExtension} from '@lexical/html/BlockIdHTMLExtension';
import {LinkExtension} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  CheckListExtension,
  ListExtension,
  ListItemBlocksExtension,
  WordListImportExtension,
} from '@lexical/list';
import {
  $createHeadingNode,
  $isHeadingNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {$createTableNodeWithDimensions, TableExtension} from '@lexical/table';
import {JSDOM} from 'jsdom';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  configExtension,
  defineExtension,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

/*
 * HTML export and import of list items that hold blocks
 * (`ListItemBlocksExtension`), through every importer: the DOMImportExtension
 * pipeline, the legacy `importDOM` conversions, clipboard paste and the Word
 * paste overlay.
 */

const BLOCK_MODE = process.env.LEXICAL_LIST_ITEM_BLOCKS === '1';

function build(blocks: boolean, ...extra: AnyLexicalExtensionArgument[]) {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListExtension,
        CheckListExtension,
        TableExtension,
        HorizontalRuleExtension,
        ...(blocks ? [ListItemBlocksExtension] : []),
        ...extra,
      ],
      name: blocks ? 'block-items' : 'inline-items',
      theme: {tableScrollableWrapper: 'table-wrapper'},
    }),
  );
}

type Importer = 'pipeline' | 'legacy';
const IMPORTERS: Importer[] = ['pipeline', 'legacy'];

function parse(html: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body>${html}</body></html>`,
    'text/html',
  );
}

function importHTML(
  editor: LexicalEditor,
  html: string | Document,
  importer: Importer = 'pipeline',
): void {
  editor.update(
    () => {
      const dom = typeof html === 'string' ? parse(html) : html;
      const nodes =
        importer === 'legacy'
          ? $generateNodesFromDOM(editor, dom)
          : getExtensionDependencyFromEditor(
              editor,
              DOMImportExtension,
            ).output.$generateNodesFromDOM(dom);
      $getRoot().clear().splice(0, 0, nodes);
    },
    {discrete: true},
  );
}

function exportHTML(editor: LexicalEditor): string {
  return editor.read(() => $generateHtmlFromNodes(editor));
}

/** `list(li(p("a"), h2("T")))`: the tree, with alignment and checks. */
function $shape(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return JSON.stringify(node.getTextContent());
  }
  if (!$isElementNode(node)) {
    return node.getType();
  }
  let name = $isHeadingNode(node)
    ? node.getTag()
    : $isListItemNode(node)
      ? 'li'
      : node.getType() === 'paragraph'
        ? 'p'
        : node.getType();
  if ($isListItemNode(node) && node.getChecked() !== undefined) {
    name += node.getChecked() ? '[x]' : '[ ]';
  }
  // A list's alignment is left out: the legacy importer gives a nested list
  // the alignment of the `<li>` it is in, with or without blocks, and a list
  // neither shows nor exports one.
  if (node.getFormatType() && node.getType() !== 'list') {
    name += `{${node.getFormatType()}}`;
  }
  return `${name}(${node.getChildren().map($shape).join(', ')})`;
}

function tree(editor: LexicalEditor): string[] {
  return editor.read(() => $getRoot().getChildren().map($shape));
}

describe('HTML export of list items that hold blocks', () => {
  function $plainLists() {
    const bullet = $createListNode('bullet').append(
      $createListItemNode().append($createTextNode('a')),
      $createListItemNode().append($createTextNode('right')).setFormat('right'),
      $createListItemNode().append($createTextNode('rtl')).setDirection('rtl'),
      $createListItemNode().append(
        $createListNode('number').append(
          $createListItemNode().append($createTextNode('nested')),
        ),
      ),
      $createListItemNode(),
    );
    const check = $createListNode('check').append(
      $createListItemNode(true).append($createTextNode('done')),
      $createListItemNode(false).append($createTextNode('todo')),
    );
    $getRoot().clear().append(bullet, check);
  }

  test('a plain item, an empty one, a checklist and a nested list export as in an editor without blocks', () => {
    using inline = build(false);
    using blocks = build(true);
    for (const editor of [inline, blocks]) {
      editor.update($plainLists, {discrete: true});
    }
    const html = exportHTML(blocks);
    expect(html).not.toContain('<p');
    expect(html).toMatch(/<li value="\d"><\/li><\/ul>/);
    expect(html).toBe(exportHTML(inline));
  });

  test('an item with blocks exports its head as a paragraph, followed by its blocks', () => {
    using editor = build(true);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append(
                $createParagraphNode().append($createTextNode('a')),
                $createTableNodeWithDimensions(1, 1, false),
              ),
            ),
          );
      },
      {discrete: true},
    );
    expect(exportHTML(editor)).toMatch(
      /^<ul><li value="1"><p><span[^>]*>a<\/span><\/p><table/,
    );
  });

  test('a head keeps its paragraph for an attribute the item cannot carry, and gives the item its data attributes', () => {
    const $exportHead = (attr: string) =>
      configExtension(DOMRenderExtension, {
        overrides: [
          domOverride([ParagraphNode], {
            $exportDOM(node, $next) {
              const output = $next();
              if (isHTMLElement(output.element)) {
                output.element.setAttribute(attr, 'v');
              }
              return output;
            },
          }),
        ],
      });
    const $content = () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $createListItemNode().append($createTextNode('a')),
          ),
        );
    };
    using titled = build(true, $exportHead('title'));
    titled.update($content, {discrete: true});
    expect(exportHTML(titled)).toBe(
      '<ul><li value="1"><p title="v"><span style="white-space: pre-wrap;">a</span></p></li></ul>',
    );
    using data = build(true, $exportHead('data-x'));
    data.update($content, {discrete: true});
    expect(exportHTML(data)).toBe(
      '<ul><li value="1" data-x="v"><span style="white-space: pre-wrap;">a</span></li></ul>',
    );
  });

  test('the item a nested list is followed by inside its item exports inside that item', () => {
    using editor = build(true);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('a')),
              $createListItemNode().append(
                $createListNode('bullet').append(
                  $createListItemNode().append($createTextNode('b')),
                ),
              ),
              $createListItemNode().append(
                $createParagraphNode(),
                $createHeadingNode('h2').append($createTextNode('H')),
              ),
              $createListItemNode().append($createTextNode('c')),
            ),
          );
      },
      {discrete: true},
    );
    expect(tree(editor)).toEqual([
      'list(li(p("a")), li(list(li(p("b")))), li(p(), h2("H")), li(p("c")))',
    ]);
    expect(exportHTML(editor)).toBe(
      '<ul><li value="1"><span style="white-space: pre-wrap;">a</span>' +
        '<ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul>' +
        '<h2><span style="white-space: pre-wrap;">H</span></h2></li>' +
        '<li value="3"><span style="white-space: pre-wrap;">c</span></li></ul>',
    );
  });

  test('an item block id round-trips, its head unwrapped', () => {
    using source = build(true, BlockIdHTMLExtension);
    importHTML(source, '<ul><li>a</li><li><p>b</p><p>c</p></li></ul>');
    const html = exportHTML(source);
    const ids = editorIds(source);
    // The list and its items: a head has no id of its own.
    expect(ids.map(id => id.split(':')[0])).toEqual([
      'list',
      'listitem',
      'listitem',
      'paragraph',
    ]);
    // The first item's head is unwrapped: its id is on the <li>.
    expect(html).toMatch(/<li value="1" data-block-id="[^"]+"><span/);
    using target = build(true, BlockIdHTMLExtension);
    importHTML(target, html);
    expect(editorIds(target)).toEqual(ids);
  });
});

function editorIds(editor: LexicalEditor): string[] {
  const state = editor.getEditorState().toJSON() as unknown as {
    root: unknown;
  };
  const ids: string[] = [];
  const walk = (node: unknown) => {
    if (node && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      const id = (record.$ as Record<string, unknown> | undefined)?.blockId;
      if (typeof id === 'string') {
        ids.push(`${record.type}:${id}`);
      }
      if (Array.isArray(record.children)) {
        record.children.forEach(walk);
      }
    }
  };
  walk(state.root);
  return ids;
}

const GOOGLE_DOCS_HTML =
  '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-0a1b2c3d">' +
  '<ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;">' +
  '<li dir="ltr" style="list-style-type:disc;font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;" aria-level="1">' +
  '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;" role="presentation">' +
  '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">One</span></p></li>' +
  '<li dir="ltr" style="list-style-type:disc;font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;" aria-level="1">' +
  '<p dir="ltr" style="line-height:1.38;text-align:center;margin-top:0pt;margin-bottom:0pt;" role="presentation">' +
  '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:700;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">Two</span></p></li>' +
  '<ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;">' +
  '<li dir="ltr" style="list-style-type:circle;font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;" aria-level="2">' +
  '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;" role="presentation">' +
  '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;vertical-align:baseline;white-space:pre;white-space:pre-wrap;">Nested</span></p></li></ul></ul></b>';

const WORD_ONLINE_HTML =
  '<div class="ListContainerWrapper"><ul role="list" class="BulletListStyle1">' +
  '<li role="listitem" data-aria-level="1" class="OutlineElement Ltr" style="margin: 0px 0px 0px 24px;">' +
  '<p class="Paragraph" paraid="1" style="text-align: left;">' +
  '<span lang="EN-US" class="TextRun"><span class="NormalTextRun">Word item</span></span>' +
  '<span class="EOP">&nbsp;</span></p></li></ul></div>';

const PRETTY_HTML = `<ul>
  <li>
    <p>One</p>
  </li>
  <li>
    <p>Two</p>
    <br>
  </li>
  <li>
    <span>
      <p>Three</p>
    </span>
  </li>
</ul>`;

describe('HTML import into list items that hold blocks', () => {
  for (const importer of IMPORTERS) {
    describe(importer, () => {
      const cases: [string, string, string[]][] = [
        ['a plain item', '<ul><li>a</li></ul>', ['list(li(p("a")))']],
        [
          'a lone paragraph is the head',
          '<ul><li><p>a</p></li></ul>',
          ['list(li(p("a")))'],
        ],
        [
          "the head's alignment goes to the item",
          '<ul><li><p style="text-align: center">a</p></li></ul>',
          ['list(li{center}(p("a")))'],
        ],
        [
          "the item's own alignment wins",
          '<ul><li style="text-align: right"><p style="text-align: center">a</p></li></ul>',
          ['list(li{right}(p("a")))'],
        ],
        [
          'whitespace, line breaks and spans add no paragraph',
          PRETTY_HTML,
          ['list(li(p("One")), li(p("Two")), li(p("Three")))'],
        ],
        [
          'text then a table: a head and the table',
          '<ul><li>a<table><tr><td>x</td></tr></table></li></ul>',
          ['list(li(p("a"), table(tablerow(tablecell(p("x"))))))'],
        ],
        [
          'a leading heading: an empty head, then the heading',
          '<ul><li><h2>T</h2></li></ul>',
          ['list(li(p(), h2("T")))'],
        ],
        [
          'a nested list then a heading keeps their order',
          '<ul><li>a<ul><li>b</li></ul><h2>H</h2></li></ul>',
          ['list(li(p("a")), li(list(li(p("b")))), li(p(), h2("H")))'],
        ],
        [
          'a nested list then text keeps their order',
          '<ul><li>a<ul><li>b</li></ul>c</li><li>d</li></ul>',
          ['list(li(p("a")), li(list(li(p("b")))), li(p("c")), li(p("d")))'],
        ],
        [
          'a list item holding only a nested list stays a wrapper',
          '<ul><li>a</li><li><ul><li>b</li></ul></li></ul>',
          ['list(li(p("a")), li(list(li(p("b")))))'],
        ],
        [
          'text and a div are two paragraphs',
          '<ul><li>a b<div>c</div></li></ul>',
          ['list(li(p("a b"), p("c")))'],
        ],
        [
          'two paragraphs',
          '<ul><li><p>a</p><p>b</p></li></ul>',
          ['list(li(p("a"), p("b")))'],
        ],
        [
          'an empty item',
          '<ul><li></li><li><br></li></ul>',
          ['list(li(p()), li(p()))'],
        ],
        [
          'aria-checked',
          '<ul><li aria-checked="true"><p>a</p></li><li aria-checked="false">b</li></ul>',
          ['list(li[x](p("a")), li[ ](p("b")))'],
        ],
        [
          'text between items',
          '<ul>stray<li>a</li></ul>',
          ['list(li(p("stray")), li(p("a")))'],
        ],
        [
          'a div between items is the head of an item of its own',
          '<ul><div>x</div><li>y</li></ul>',
          ['list(li(p("x")), li(p("y")))'],
        ],
      ];
      for (const [name, html, expected] of cases) {
        test(name, () => {
          using editor = build(true);
          importHTML(editor, html, importer);
          expect(tree(editor)).toEqual(expected);
        });
      }

      test('Google Docs: one head per item, its alignment on the item', () => {
        using editor = build(true);
        importHTML(editor, GOOGLE_DOCS_HTML, importer);
        expect(tree(editor)[0]).toBe(
          'list(li(p("One")), li{center}(p("Two")), li(list(li(p("Nested")))))',
        );
      });

      test('Word Online: one head, no paragraph for its end mark', () => {
        using editor = build(true);
        importHTML(editor, WORD_ONLINE_HTML, importer);
        expect(tree(editor)[0]).toMatch(
          /^list\(li(\{left\})?\(p\("Word item[^"]*"\)\)\)$/,
        );
      });

      test('round trip: HTML from nodes reads back as the same nodes, and the same HTML', () => {
        const inputs = [
          '<ul><li>a</li><li><p>b</p><p>c</p></li></ul>',
          '<ol><li>a<ul><li>b</li></ul><h2>H</h2></li><li>d</li></ol>',
          '<ul><li><h2>T</h2></li></ul>',
          // (A table is left out: a cell exports `text-align: start`, which
          // reads back as an alignment of the cell's paragraph.)
          '<ul><li>a<pre>code</pre></li></ul>',
          '<ul><li aria-checked="true">a</li><li aria-checked="false"><p>b</p><blockquote>q</blockquote></li></ul>',
          '<ul><li style="text-align: center">a</li><li dir="rtl">b</li></ul>',
          GOOGLE_DOCS_HTML,
        ];
        for (const input of inputs) {
          using editor = build(true);
          importHTML(editor, input, importer);
          const once = exportHTML(editor);
          const nodes = tree(editor);
          using again = build(true);
          importHTML(again, once, importer);
          expect(tree(again)).toEqual(nodes);
          expect(exportHTML(again)).toBe(once);
        }
      });
    });
  }

  test('Word desktop: list paragraphs become items with one head each', () => {
    using editor = build(true, WordListImportExtension);
    editor.update(
      () => {
        const dom = new JSDOM(
          `<!doctype html><html><head><meta name="Generator" content="Microsoft Word 15"></head><body>
  <p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><span><span style="mso-list:Ignore">1.</span></span>One<o:p></o:p></p>
  <p class="MsoListParagraphCxSpMiddle" style="mso-list:l0 level2 lfo1"><span><span style="mso-list:Ignore">a.</span></span>Nested<o:p></o:p></p>
  <p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1"><span><span style="mso-list:Ignore">2.</span></span>Two<o:p></o:p></p>
</body></html>`,
        );
        const nodes = getExtensionDependencyFromEditor(
          editor,
          DOMImportExtension,
        ).output.$generateNodesFromDOM(dom.window.document);
        $getRoot().clear().splice(0, 0, nodes);
      },
      {discrete: true},
    );
    expect(tree(editor)).toEqual([
      'list(li(p("One")), li(list(li(p("Nested")))), li(p("Two")))',
    ]);
  });

  for (const pipeline of [false, true]) {
    test(`clipboard paste (${pipeline ? 'pipeline' : 'legacy'}): one head per item`, () => {
      using editor = build(
        true,
        ...(pipeline ? [ClipboardDOMImportExtension] : []),
      );
      editor.update(
        () => {
          $getRoot().clear().append($createParagraphNode());
          $getRoot().selectEnd();
        },
        {discrete: true},
      );
      editor.update(
        () => {
          const data = new DataTransfer();
          data.setData('text/html', PRETTY_HTML);
          $insertDataTransferForRichText(data, $getSelection()!, editor);
        },
        {discrete: true},
      );
      expect(tree(editor).filter(s => s.startsWith('list'))).toEqual([
        'list(li(p("One")), li(p("Two")), li(p("Three")))',
      ]);
    });
  }

  for (const pipeline of [false, true]) {
    for (const offset of [0, 2, 4]) {
      test(`clipboard paste (${pipeline ? 'pipeline' : 'legacy'}) of a list into an item at ${offset} of "abcd" gives what it gives in an item without blocks`, () => {
        const results = [false, true].map(blocks => {
          using editor = build(
            blocks,
            ...(pipeline ? [ClipboardDOMImportExtension] : []),
          );
          editor.update(
            () => {
              const text = $createTextNode('abcd');
              $getRoot()
                .clear()
                .append(
                  $createListNode('bullet').append(
                    $createListItemNode().append($createTextNode('before')),
                    $createListItemNode().append(text),
                    $createListItemNode().append($createTextNode('after')),
                  ),
                );
              text.select(offset, offset);
            },
            {discrete: true},
          );
          editor.update(
            () => {
              const data = new DataTransfer();
              data.setData('text/html', '<ul><li>x</li><li>y</li></ul>');
              $insertDataTransferForRichText(data, $getSelection()!, editor);
            },
            {discrete: true},
          );
          return {
            caret: editor.read(() => {
              const selection = $getSelection();
              return $isRangeSelection(selection)
                ? `${selection.anchor.getNode().getTextContent()}@${selection.anchor.offset}`
                : null;
            }),
            html: exportHTML(editor),
          };
        });
        expect(results[1]).toEqual(results[0]);
        // Sibling items of the list: no nested list, no item with blocks.
        expect(results[1].html).not.toMatch(/<ul>.*<ul>|<p/);
      });
    }
  }

  for (const structure of [false, true]) {
    test(`a pasted link around a list item stays on its text (NodeStructureExtension: ${structure})`, () => {
      using editor = build(
        true,
        LinkExtension,
        ...(structure ? [NodeStructureExtension] : []),
      );
      editor.update(
        () => {
          $getRoot().clear().append($createParagraphNode());
          $getRoot().selectEnd();
        },
        {discrete: true},
      );
      editor.update(
        () => {
          const data = new DataTransfer();
          data.setData('text/html', '<a href="https://a">l<li>x</li></a>');
          $insertDataTransferForRichText(data, $getSelection()!, editor);
        },
        {discrete: true},
      );
      expect(tree(editor)).toEqual(['p(link("l"))', 'list(li(p(link("x"))))']);
    });
  }

  test('with NodeStructureExtension, a block decorator stays in its item', () => {
    using editor = build(true, NodeStructureExtension);
    importHTML(editor, '<ol><li>x</li><li>a<hr>b</li><li>y</li></ol>');
    expect(tree(editor)).toEqual([
      'list(li(p("x")), li(p("a"), horizontalrule, p("b")), li(p("y")))',
    ]);
  });

  test('block ids survive a round trip with BlockIdExtension', () => {
    using editor = build(true, BlockIdExtension);
    importHTML(editor, '<ul><li>a</li></ul>');
    expect(tree(editor)).toEqual(['list(li(p("a")))']);
  });
});

describe.skipIf(BLOCK_MODE)(
  'HTML import of a nested list followed by content, without blocks',
  () => {
    for (const importer of IMPORTERS) {
      test(`${importer}: the content after the nested list follows it`, () => {
        using editor = build(false);
        importHTML(
          editor,
          '<ul><li>a<ul><li>b</li></ul><h2>H</h2></li><li>d</li></ul>',
          importer,
        );
        const [shape] = tree(editor);
        expect(shape.indexOf('"a"')).toBeLessThan(shape.indexOf('"b"'));
        expect(shape.indexOf('"b"')).toBeLessThan(shape.indexOf('"H"'));
        expect(shape.indexOf('"H"')).toBeLessThan(shape.indexOf('"d"'));
      });
    }

    for (const importer of IMPORTERS) {
      test(`${importer}: a paragraph between items is an item's text`, () => {
        using editor = build(false);
        importHTML(editor, '<ul><p>x</p><li>y</li></ul>', importer);
        expect(tree(editor)).toEqual(['list(li("x"), li("y"))']);
      });

      test(`${importer}: an item that holds only nested lists keeps its own item`, () => {
        using editor = build(false);
        importHTML(
          editor,
          '<ul><li><ul><li>b</li></ul><ul><li>c</li></ul></li></ul>',
          importer,
        );
        expect(tree(editor)).toEqual([
          'list(li(), li(list(li("b"))), li(list(li("c"))))',
        ]);
      });
    }

    test('pipeline: no line break is left where a nested list was', () => {
      using editor = build(false);
      importHTML(editor, '<ul><li>a<div>b</div><ul><li>c</li></ul></li></ul>');
      expect(tree(editor)).toEqual([
        'list(li("a", linebreak, "b"), li(list(li("c"))))',
      ]);
    });
  },
);
