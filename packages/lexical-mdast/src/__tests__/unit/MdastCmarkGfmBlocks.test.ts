/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import type {MdastConfig} from '../../index';
import type {BlockContent, ListItem, RootContent} from 'mdast';
import type {
  Construct,
  Extension as MicromarkExtension,
  State,
} from 'micromark-util-types';

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {$createListItemNode, $createListNode} from '@lexical/list';
import {$createQuoteNode, QuoteNode} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  type AnyLexicalExtension,
  configExtension,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
  TextNode,
} from 'lexical';
import {gfmStrikethroughToMarkdown} from 'mdast-util-gfm-strikethrough';
import {
  defaultHandlers,
  type Handle,
  type Options as ToMarkdownExtension,
} from 'mdast-util-to-markdown';
import {micromark} from 'micromark';
import {describe, expect, it, onTestFinished, vi} from 'vitest';

import {parseEvents} from '../../cjkFriendly';
import {createCmarkGfmModel, isModelConfiguration} from '../../cmarkGfmModel';
import {getStrictMicromarkExtensions} from '../../compile';
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  MdastExtension,
  MdastGfmExtension,
  MdastHtmlExtension,
  MdastTableExtension,
  rawHtmlBlock,
} from '../../index';

// Counts the parses of the export, which the cmark-gfm pass alone makes in
// a strict export.
vi.mock('../../cjkFriendly', async importOriginal => {
  const original = await importOriginal<typeof import('../../cjkFriendly')>();
  return {...original, parseEvents: vi.fn(original.parseEvents)};
});
vi.mock('../../cmarkGfmModel', async importOriginal => {
  const original = await importOriginal<typeof import('../../cmarkGfmModel')>();
  return {
    ...original,
    createCmarkGfmModel: vi.fn(original.createCmarkGfmModel),
    isModelConfiguration: vi.fn(original.isModelConfiguration),
  };
});

// A run that cmark-gfm reads otherwise, which a search proposes in halves
// (see MdastCmarkGfmModel.test.ts).
const SPLITS = '~~_a\\~\\~ba\\~\\~b_€a_b\\a~~___`!_.`___';
// Blocks that the gate passes over.
const FILLER = Array.from({length: 40}, (_, i) => `fill ${i}.`);
// A configuration of the serializer of your own, which searches the whole.
const WHOLE: Partial<MdastConfig> = {
  toMarkdownExtensions: [{join: [() => undefined]}],
};

/**
 * An editor with GFM and `extensions` whose export writes each text node as
 * raw HTML, unless `asText`, with `config`; with parse verdicts alone where
 * `withModel` is false.
 */
function createEditor(
  config: Partial<MdastConfig> = {},
  {
    asText = false,
    extensions = [] as AnyLexicalExtension[],
    withModel = true,
  } = {},
): LexicalEditor {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        // First, so that their handlers follow lexical's.
        ...extensions,
        MdastGfmExtension,
        configExtension(MdastExtension, {
          ...config,
          exportRules: [
            ...(config.exportRules || []),
            ...(asText
              ? []
              : [
                  {
                    $export: (node: TextNode) =>
                      $isTextNode(node)
                        ? {type: 'html' as const, value: node.getTextContent()}
                        : null,
                    type: TextNode,
                  },
                ]),
          ],
        }),
      ],
      name: '[root]',
    }),
  );
  onTestFinished(() => editor.dispose());
  if (!withModel) {
    vi.mocked(isModelConfiguration).mockReturnValueOnce(false);
  }
  // Runs the drift probe.
  exportBlocks(editor, ['©_a_']);
  return editor;
}

/**
 * How `editor` exports a paragraph for each of `blocks`, after the nodes
 * that `$first` makes.
 */
function exportBlocks(
  editor: LexicalEditor,
  blocks: string[],
  $first: () => LexicalNode[] = () => [],
): string {
  editor.update(
    () =>
      $getRoot()
        .clear()
        .append(
          ...$first(),
          ...blocks.map(text =>
            $createParagraphNode().append($createTextNode(text)),
          ),
        ),
    {discrete: true},
  );
  return editor.read('latest', () => $convertToMarkdownString());
}

/** The lengths of the documents parsed as `editor` exports `blocks`. */
function parseLengths(
  editor: LexicalEditor,
  blocks: string[],
  $first?: () => LexicalNode[],
): number[] {
  vi.mocked(parseEvents).mockClear();
  exportBlocks(editor, blocks, $first);
  return vi.mocked(parseEvents).mock.calls.map(([text]) => text.length);
}

/** The strict syntax that `editor` exports with. */
function getSyntax(editor: LexicalEditor): MicromarkExtension[] {
  const {registry} = getExtensionDependencyFromEditor(
    editor,
    MdastExtension,
  ).output;
  return getStrictMicromarkExtensions(registry)!;
}

const countReferences = (markdown: string) => markdown.split('&#x').length - 1;

/** Whether micromark with `editor`'s syntax reads `out` as `markdown`. */
function readsAs(editor: LexicalEditor, out: string, markdown: string) {
  const extensions = getSyntax(editor);
  return micromark(out, {extensions}) === micromark(markdown, {extensions});
}

// `$` up to the next `$` on its line as one token, like inline math.
const dollar: Construct = {
  name: 'dollar',
  tokenize(effects, ok, nok) {
    const inside: State = code => {
      if (code === null || code < -2) {
        return nok(code);
      }
      effects.consume(code);
      if (code === 36) {
        effects.exit('data');
        return ok;
      }
      return inside;
    };
    return code => {
      effects.enter('data');
      effects.consume(code);
      return inside;
    };
  },
};
// At `%` that starts a line, the line as a thematic break, after which a
// `©` anywhere after it is a thematic break of its own: state that a block
// leaves for the blocks after it.
const marking: Construct = {
  name: 'marking',
  tokenize(effects, ok) {
    const parser = this.parser as {isMarked?: boolean};
    const inside: State = code => {
      if (code === null || code < 0) {
        effects.exit('thematicBreak');
        parser.isMarked = true;
        return ok(code);
      }
      effects.consume(code);
      return inside;
    };
    return code => {
      effects.enter('thematicBreak');
      return inside(code);
    };
  },
};
const marked: Construct = {
  name: 'marked',
  tokenize(effects, ok, nok) {
    const {isMarked} = this.parser as {isMarked?: boolean};
    return code => {
      if (!isMarked) {
        return nok(code);
      }
      effects.enter('thematicBreak');
      effects.consume(code);
      effects.exit('thematicBreak');
      return ok;
    };
  },
};
// From `%` to the end of its line: then fails (peek), is a token where it
// saw an even number of `€` (parity), or where it saw a `&` (amp).
const toLineEnd = (kind: 'amp' | 'parity' | 'peek'): Construct => ({
  name: kind,
  tokenize(effects, ok, nok) {
    let euros = 0;
    let hasAmpersand = false;
    const rest: State = code => {
      if (code === null || code < 0) {
        if (
          (kind === 'parity' && euros % 2 === 0) ||
          (kind === 'amp' && hasAmpersand)
        ) {
          effects.exit('data');
          return ok(code);
        }
        return nok(code);
      }
      euros += code === 8364 ? 1 : 0;
      hasAmpersand ||= code === 38;
      effects.consume(code);
      return rest;
    };
    return code => {
      effects.enter('data');
      effects.consume(code);
      return rest;
    };
  },
});

describe('the cmark-gfm pass, block by block', () => {
  it('searches only the blocks the gate passes', () => {
    const editor = createEditor();
    const blocks = ['x ©_a_', ...FILLER, 'y ©_b_'];
    const out = exportBlocks(editor, blocks);
    expect(out).toBe(['x &#xA9;_a_', ...FILLER, 'y &#xA9;_b_'].join('\n\n'));
    // No parse reads half of the export.
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches only the blocks the gate passes on each export', () => {
    // Text that to-markdown escapes, with escapes that it then keeps
    // compiled, and raw HTML that needs a reference.
    const editor = createEditor(
      {
        exportRules: [
          {
            $export: (node: TextNode) =>
              node.getTextContent().startsWith('raw:')
                ? {type: 'html', value: node.getTextContent().slice(4)}
                : null,
            type: TextNode,
          },
        ],
      },
      {asText: true},
    );
    const blocks = ['raw:x ©_a_', 'a [b] *c* <d> & ~e', ...FILLER];
    const out = exportBlocks(editor, blocks);
    expect(out.startsWith('x &#xA9;_a_\n\na \\[b]')).toBe(true);
    for (let i = 0; i < 2; i++) {
      const lengths = parseLengths(editor, blocks);
      expect(lengths.length).toBeGreaterThan(0);
      expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
    }
  });

  it('reads the definitions of every block with the blocks it searches', () => {
    // The reference makes the label match the definition, many blocks away.
    const blocks = ['x [©_a_]', ...FILLER, '[&#xA9;_a_]: /url'];
    const out = exportBlocks(createEditor(), blocks);
    expect(out).toBe(exportBlocks(createEditor(WHOLE), blocks));
    expect(out.startsWith('x [©_a_]')).toBe(true);
  });

  it('reads the definitions that an export rule writes', () => {
    // A definition node, which no import makes, written for a paragraph.
    const config: Partial<MdastConfig> = {
      exportRules: [
        {
          $export: (node: ParagraphNode) =>
            node.getTextContent() === 'DEF'
              ? {
                  identifier: '&#xA9;_a_',
                  label: '&#xA9;_a_',
                  type: 'definition',
                  url: '/u',
                }
              : null,
          type: ParagraphNode,
        },
      ],
    };
    const blocks = ['x [©_a_]', ...FILLER, 'DEF'];
    const out = exportBlocks(createEditor(config), blocks);
    expect(out).toBe(exportBlocks(createEditor({...config, ...WHOLE}), blocks));
    expect(out.startsWith('x [©_a_]')).toBe(true);
  });

  it('reads the definitions that a written link reference makes', () => {
    // A shortcut reference that starts a paragraph, with `: /u` after it,
    // writes a definition: to-markdown does not escape the colon.
    const config: Partial<MdastConfig> = {
      exportRules: [
        {
          $export: (node: ParagraphNode) =>
            node.getTextContent() === 'REF'
              ? {
                  children: [
                    {
                      children: [{type: 'html', value: '&#xA9;_a_'}],
                      identifier: '&#xa9;_a_',
                      label: '&#xA9;_a_',
                      referenceType: 'shortcut',
                      type: 'linkReference',
                    },
                    {type: 'text', value: ': /u'},
                  ],
                  type: 'paragraph',
                }
              : null,
          type: ParagraphNode,
        },
      ],
    };
    const blocks = ['x [©_a_]', ...FILLER, 'REF'];
    const out = exportBlocks(createEditor(config), blocks);
    expect(out).toBe(exportBlocks(createEditor({...config, ...WHOLE}), blocks));
    expect(out.startsWith('x [©_a_]')).toBe(true);
  });

  it.each([
    ['a line ending of its own', ['a\r\nb ©_a_', ...FILLER, 'c\r\n©_b_']],
    ['a byte order mark at the start of a block', ['a', '﻿©_a_', ...FILLER]],
    ['an HTML block left open', ['<!-- open', ...FILLER, 'x ©_a_', '-->']],
    ['a script left open', ['<script>', ...FILLER, 'x ©_a_', '</script>']],
    ['a pre left open', ['<pre>', ...FILLER, 'x ©_a_', '</pre>']],
    // A definition in a list item is the document's, though its line starts
    // with a list marker.
    // Each list marker.
    ...['-', '+', '*', '1.', '1)', '10.', '> -'].map(
      marker =>
        [
          `a definition in a list item of ${marker}`,
          ['x [©_a_]', ...FILLER, `${marker} [&#xA9;_a_]: /u`],
        ] as [string, string[]],
    ),
    // A heading or a thematic break ends on its line, so that the next
    // line is a definition.
    ...['# h', '***'].map(
      line =>
        [
          `a definition after ${line} in a block`,
          ['x [©_a_]', ...FILLER, `${line}\n[&#xA9;_a_]: /u`],
        ] as [string, string[]],
    ),
    // An indented definition, and one in a block quote, are the
    // document's too.
    // A tab after the marker, and the longest number a marker has.
    ...['-\t', '1.\t', '123456789. '].map(
      marker =>
        [
          `a definition after ${JSON.stringify(marker)}`,
          ['x [©_a_]', ...FILLER, `${marker}[&#xA9;_a_]: /u`],
        ] as [string, string[]],
    ),
    ['an indented definition', ['x [©_a_]', ...FILLER, '  [&#xA9;_a_]: /u']],
    [
      'a definition in a block quote',
      ['x [©_a_]', ...FILLER, '> [&#xA9;_a_]: /u'],
    ],
    ['one block', ['x ©_a_']],
  ])('writes as for the whole with %s', (_, blocks) => {
    expect(exportBlocks(createEditor(), blocks)).toBe(
      exportBlocks(createEditor(WHOLE), blocks),
    );
  });

  it.each([
    ['four spaces', '    '],
    ['a tab', '\t'],
  ])(
    'writes as for the whole with a line after a list indented by %s',
    (_, indent) => {
      // The line continues the item of the list before it; alone, it is
      // indented code.
      const blocks = [`${indent}x ©_a_`, ...FILLER];
      const $first = () => [$list()];
      const out = exportBlocks(createEditor(), blocks, $first);
      expect(out).toBe(exportBlocks(createEditor(WHOLE), blocks, $first));
      expect(countReferences(out)).toBe(1);
    },
  );

  it('searches the whole where the blocks it reads are more than half', () => {
    const editor = createEditor();
    const blocks = ['x ©_a_', 'y ©_b_', 'fill.'];
    const out = exportBlocks(editor, blocks);
    expect(out).toBe('x &#xA9;_a_\n\ny &#xA9;_b_\n\nfill.');
    expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
  });

  it.each([
    ['<!-- open', '-->'],
    ['<script>', '</script>'],
    ['<pre>', '</pre>'],
    ['```', '```'],
    ['~~~', '~~~'],
    ['<?php', '?>'],
    // A declaration, as a comment, is left open across blank lines.
    ['<!DOCTYPE foo', '>'],
    ['<style>', '</style>'],
    ['<textarea>', '</textarea>'],
    // CommonMark reads the name of a tag in any case.
    ['<SCRIPT>', '</SCRIPT>'],
    // An indented line opens all the same.
    ['  <!-- open', '-->'],
    // An HTML block of kinds 1 to 6 interrupts a paragraph.
    ['a\n<!-- open', '-->'],
  ])('searches the whole where %s is left open', (open, close) => {
    // The text in it is raw HTML, which a reference would change.
    const editor = createEditor();
    const blocks = [open, ...FILLER, 'x ©_a_', close];
    expect(exportBlocks(editor, blocks)).toBe(blocks.join('\n\n'));
  });

  it.each([
    ['a fence', ['```', ...FILLER, 'x ©_a_']],
    ['a comment', ['<!--', ...FILLER, 'x ©_a_', '-->']],
    ['a list', ['-   a', ...FILLER.map(line => `    ${line}`), '    x ©_a_']],
  ])(
    'writes as for the whole where a handler of your own opens %s',
    (_, blocks) => {
      // The text as it is, unescaped.
      const config: Partial<MdastConfig> = {
        toMarkdownExtensions: [
          {handlers: {text: node => (node as {value: string}).value}},
        ],
      };
      const out = exportBlocks(createEditor(config, {asText: true}), blocks);
      const references = blocks[0] === '-   a' ? 1 : 0;
      expect(out).toBe(
        exportBlocks(
          createEditor(
            {
              toMarkdownExtensions: [
                ...config.toMarkdownExtensions!,
                ...WHOLE.toMarkdownExtensions!,
              ],
            },
            {asText: true},
          ),
          blocks,
        ),
      );
      expect(countReferences(out)).toBe(references);
    },
  );

  it.each<[string, Partial<MdastConfig>]>([
    ['escapes', {toMarkdownExtensions: [{unsafe: [{character: 'q'}]}]}],
    ['joins', WHOLE],
    [
      'a root handler',
      {
        toMarkdownExtensions: [
          {handlers: {root: (...args) => defaultHandlers.root(...args)}},
        ],
      },
    ],
    [
      'a handler',
      {
        toMarkdownExtensions: [
          {
            handlers: {
              paragraph: (...args) => defaultHandlers.paragraph(...args),
            },
          },
        ],
      },
    ],
  ])('searches the whole with %s of your own', (_, config) => {
    const blocks = ['x ©_a_', ...FILLER];
    const editor = createEditor(config);
    const out = exportBlocks(editor, blocks);
    expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
  });

  it.each<[string, unknown]>([
    ['character', '%'],
    ['inConstruct', 'heading'],
    ['notInConstruct', ['phrasing']],
    ['before', 'a'],
    ['after', 'a'],
    ['atBreak', true],
    ['beforeNode', 'text'],
    ['afterNode', 'text'],
    ['unicode', true],
  ])(
    'searches the whole with an escape of lexical with %s of your own',
    (field, value) => {
      // The serializer reads every field of an escape, so that this one is
      // not the one of lexical that it copies.
      const [copy] = gfmStrikethroughToMarkdown().unsafe!;
      const config: Partial<MdastConfig> = {
        toMarkdownExtensions: [{unsafe: [{...copy, [field]: value}]}],
      };
      const blocks = ['x ©_a_', ...FILLER];
      const editor = createEditor(config);
      const out = exportBlocks(editor, blocks);
      expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
      expect(out).toBe(
        exportBlocks(
          createEditor({
            toMarkdownExtensions: [
              ...config.toMarkdownExtensions!,
              ...WHOLE.toMarkdownExtensions!,
            ],
          }),
          blocks,
        ),
      );
    },
  );

  it.each<[string, ToMarkdownExtension]>([
    ['escapes', {unsafe: [{character: 'q'}]}],
    ['joins', {join: [() => undefined]}],
    ['an option', {fences: false}],
  ])(
    'searches the whole with %s of your own in an extension of one',
    (_, nested) => {
      // R2-C1: the serializer reads the extensions of an extension too.
      const config = {toMarkdownExtensions: [{extensions: [nested]}]};
      const blocks = ['x ©_a_', ...FILLER];
      const editor = createEditor(config);
      const out = exportBlocks(editor, blocks);
      expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
      expect(out).toBe(
        exportBlocks(
          createEditor({
            toMarkdownExtensions: [
              ...config.toMarkdownExtensions,
              ...WHOLE.toMarkdownExtensions!,
            ],
          }),
          blocks,
        ),
      );
    },
  );

  it("searches only the blocks the gate passes with lexical's escapes in an extension of one", () => {
    const config = {
      toMarkdownExtensions: [
        {extensions: [{unsafe: gfmStrikethroughToMarkdown().unsafe}]},
      ],
    };
    const blocks = ['x ©_a_', ...FILLER];
    const editor = createEditor(config);
    const out = exportBlocks(editor, blocks);
    expect(out).toBe(
      exportBlocks(
        createEditor({
          toMarkdownExtensions: [
            ...config.toMarkdownExtensions,
            ...WHOLE.toMarkdownExtensions!,
          ],
        }),
        blocks,
      ),
    );
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches only the blocks the gate passes beside struck text', () => {
    // Text that the editor strikes through is written as a `delete` node.
    const editor = createEditor(
      {
        exportRules: [
          {
            $export: (node: TextNode) =>
              node.getTextContent().startsWith('raw:')
                ? {type: 'html', value: node.getTextContent().slice(4)}
                : null,
            type: TextNode,
          },
        ],
      },
      {asText: true},
    );
    const blocks = ['raw:x ©_a_', ...FILLER];
    const $struck = () => [
      $createParagraphNode().append(
        $createTextNode('struck').toggleFormat('strikethrough'),
        $createTextNode(' and '),
        $createTextNode('bold').toggleFormat('bold'),
      ),
    ];
    const out = exportBlocks(editor, blocks, $struck);
    expect(out.startsWith('~~struck~~ and **bold**\n\nx &#xA9;_a_')).toBe(true);
    const lengths = parseLengths(editor, blocks, $struck);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches only the blocks the gate passes after a byte order mark at the start', () => {
    // micromark drops one at the start of the export, and the search reads
    // the blocks after it alone.
    const editor = createEditor();
    const blocks = ['\ufeffa', ...FILLER, 'x ©_a_'];
    const out = exportBlocks(editor, blocks);
    expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches only the blocks the gate passes beside brackets that start no line', () => {
    // A definition starts its line.
    const editor = createEditor();
    const blocks = [...FILLER.map(line => `${line} [x]`), 'x ©_a_'];
    const out = exportBlocks(editor, blocks);
    expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches only the blocks the gate passes with no joins of your own', () => {
    const config = {toMarkdownExtensions: [{join: []}]};
    const blocks = ['x ©_a_', ...FILLER];
    const editor = createEditor(config);
    const out = exportBlocks(editor, blocks);
    expect(out).toBe(exportBlocks(createEditor(WHOLE), blocks));
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it.each([
    // Only an opening tag of these names starts an HTML block of kind 1.
    '</script>',
    // A name that starts as one of them is another, with a letter or a
    // dash after it.
    '<scripture>',
    '<script-x>',
    // Not a fence: fewer than three backticks or tildes.
    '``x``',
    '~~x',
    // Not a list item: no space after the marker, no digit before it, or
    // a number of ten digits.
    '-x',
    '1.x',
    '. a',
    '1234567890. a',
    // Not indented code: three spaces.
    '   a',
    // Only an HTML block of lexical's holds Markdown at its edge.
    '<template data-mdast-child="0"></template>',
  ])('searches only the blocks the gate passes after %s', open => {
    const editor = createEditor();
    const blocks = [open, ...FILLER, 'x ©_a_'];
    const out = exportBlocks(editor, blocks);
    expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
    expect(out).toBe(exportBlocks(createEditor(WHOLE), blocks));
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });
});

describe('the cmark-gfm pass with a model that keeps every proposal', () => {
  it('checks the blocks it searched, and searches them again by parses', () => {
    const blocks = [SPLITS, ...FILLER];
    const expected = exportBlocks(createEditor(), blocks);
    const editor = createEditor();
    const original = vi.mocked(createCmarkGfmModel).getMockImplementation()!;
    vi.mocked(createCmarkGfmModel).mockImplementation((...args) => {
      const model = original(...args);
      return {
        ...model,
        judge: (subject, accepted, proposed) =>
          model.judge(subject, accepted, proposed) === null ? null : true,
      };
    });
    try {
      expect(exportBlocks(editor, blocks)).toBe(expected);
    } finally {
      vi.mocked(createCmarkGfmModel).mockImplementation(original);
    }
  });

  it('searches the cells of a table again by parses as cells', () => {
    // A cell with a bracket outside the label of an inline link is left as
    // it is, by the search again too.
    const $cells = () => [
      $createTableNode().append(
        ...['a', SPLITS, '[x] ©_a_'].map(text =>
          $createTableRowNode().append(
            $createTableCellNode().append(
              $createParagraphNode().append($createTextNode(text)),
            ),
          ),
        ),
      ),
    ];
    const options = {extensions: [MdastTableExtension]};
    const expected = exportBlocks(createEditor({}, options), ['y'], $cells);
    expect(expected).toContain('| [x] ©_a_ ');
    const editor = createEditor({}, options);
    const original = vi.mocked(createCmarkGfmModel).getMockImplementation()!;
    let judged = 0;
    vi.mocked(createCmarkGfmModel).mockImplementation((...args) => {
      const model = original(...args);
      return {
        ...model,
        judge: (subject, accepted, proposed) => {
          judged++;
          return model.judge(subject, accepted, proposed) === null
            ? null
            : true;
        },
      };
    });
    try {
      expect(exportBlocks(editor, ['y'], $cells)).toBe(expected);
    } finally {
      vi.mocked(createCmarkGfmModel).mockImplementation(original);
    }
    expect(judged).toBeGreaterThan(0);
  });
});

describe('the cmark-gfm pass beside syntax of your own', () => {
  // Syntax of your own may read across blocks: matching cmark-gfm beside it
  // would take parses of the whole, so the export runs no cmark-gfm pass.

  it('skips the pass, and parses nothing', () => {
    const editor = createEditor({micromarkExtensions: [{text: {36: dollar}}]});
    const blocks = ['x ©_a_ $b$', ...FILLER];
    vi.mocked(createCmarkGfmModel).mockClear();
    expect(parseLengths(editor, blocks)).toEqual([]);
    expect(exportBlocks(editor, blocks)).toBe(blocks.join('\n\n'));
    expect(createCmarkGfmModel).not.toHaveBeenCalled();
    // Without it, the pass repairs the first block.
    expect(exportBlocks(createEditor(), blocks)).toBe(
      ['x &#xA9;_a_ $b$', ...FILLER].join('\n\n'),
    );
  });

  it('keeps no edit that syntax of your own reads otherwise across blocks', () => {
    // `%` changes how the last block reads `©`, which a search of that
    // block alone would not see: the reference it wrote reads otherwise.
    const editor = createEditor({
      micromarkExtensions: [{flow: {37: marking}, text: {169: marked}}],
    });
    const blocks = ['%', ...FILLER, 'x ©_a_'];
    const out = exportBlocks(editor, blocks);
    expect(out).toBe(blocks.join('\n\n'));
  });

  it.each([38, 42, 95, 126])(
    'keeps no such edit beside a text construct of your own at %s',
    code => {
      // Codex's repro: the construct at `code` turns the model off, and the
      // syntax is not lexical's, so the blocks are not searched alone.
      const fail: Construct = {
        name: 'fail',
        tokenize: (_effects, _ok, nok) => nok,
      };
      const config = {
        micromarkExtensions: [
          {flow: {37: marking}, text: {169: marked, [code]: fail}},
        ],
      };
      const blocks = ['%', 'abcdefghijklmnopqrstuvwx', 'x ©_a_'];
      const editor = createEditor(config);
      const out = exportBlocks(editor, blocks);
      expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
      expect(out).toBe(
        exportBlocks(createEditor({...config, ...WHOLE}), blocks),
      );
    },
  );

  it.each(['peek', 'parity', 'amp'] as const)(
    'skips the pass with %s, however many runs cmark-gfm reads otherwise',
    kind => {
      const config = {micromarkExtensions: [{text: {37: toLineEnd(kind)}}]};
      // An odd number of `€` for parity, which an edit of one makes even.
      const markdown =
        '% ' +
        Array(kind === 'parity' ? 49 : 50)
          .fill(SPLITS)
          .join(' ');
      const editor = createEditor(config);
      expect(parseLengths(editor, [markdown])).toEqual([]);
      expect(exportBlocks(editor, [markdown])).toBe(markdown);
    },
  );

  it('skips the pass in the cells of a table', () => {
    // The cells are searched apart from the blocks, with the same syntax.
    const $cells = () => [
      $createTableNode().append(
        ...['a', 'x ©_a_'].map(text =>
          $createTableRowNode().append(
            $createTableCellNode().append(
              $createParagraphNode().append($createTextNode(text)),
            ),
          ),
        ),
      ),
    ];
    const write = (config: Partial<MdastConfig>) => {
      const editor = createEditor(config, {extensions: [MdastTableExtension]});
      vi.mocked(parseEvents).mockClear();
      const out = exportBlocks(editor, ['y'], $cells);
      return {out, parses: vi.mocked(parseEvents).mock.calls.length};
    };
    const known = write({});
    expect(known.out).toContain('| x &#xA9;_a_ |');
    expect(known.parses).toBeGreaterThan(0);
    const own = write({micromarkExtensions: [{text: {36: dollar}}]});
    expect(own.out).toBe('| a      |\n| ------ |\n| x ©_a_ |\n\ny');
    expect(own.parses).toBe(0);
  });
});

// A table of lexical's, and a quote that exports as an HTML block of
// lexical's (see `withHtmlBlock`).
const $table = () => [
  $createTableNode().append(
    ...['a', 'b'].map(text =>
      $createTableRowNode().append(
        $createTableCellNode().append(
          $createParagraphNode().append($createTextNode(text)),
        ),
      ),
    ),
  ),
];
const $quote = () => [$createQuoteNode().append($createTextNode('q'))];
const $list = () =>
  $createListNode('bullet').append(
    $createListItemNode().append($createTextNode('a')),
  );
const $quoteList = () => [...$quote(), $list()];
const $listQuote = () => [$list(), ...$quote()];
const PARAGRAPH: BlockContent = {
  children: [{type: 'text', value: 'in'}],
  type: 'paragraph',
};
const LIST: BlockContent = {
  children: [{children: [PARAGRAPH], type: 'listItem'}],
  type: 'list',
};
/**
 * A quote exported as an HTML block of lexical's: `raw`, a paragraph, and
 * `</div>` or, where given, `last`; or a list and `</div>` where `raw` is
 * empty.
 */
const withHtmlBlock = (
  raw: string,
  last?: BlockContent,
): Partial<MdastConfig> => ({
  exportRules: [
    {
      $export: () =>
        last
          ? rawHtmlBlock(raw, {flow: [PARAGRAPH, last]})
          : raw === ''
            ? rawHtmlBlock({flow: [LIST]}, '\n\n</div>')
            : rawHtmlBlock(raw, {flow: [PARAGRAPH]}, '\n\n</div>'),
      type: 'quote',
    },
  ],
});
const HtmlBlocks = defineExtension({
  dependencies: [MdastHtmlExtension],
  name: '[html blocks]',
  nodes: [QuoteNode],
});
const LEXICAL_BLOCKS = [
  ['a table', MdastTableExtension, $table, {}, 'table'],
  [
    'an HTML block',
    HtmlBlocks,
    $quote,
    withHtmlBlock('<div>\n\n'),
    'htmlBlock',
  ],
] as const;

describe("the cmark-gfm pass beside lexical's tables and HTML blocks", () => {
  it.each(LEXICAL_BLOCKS)(
    'searches only the blocks the gate passes after %s',
    (_, extension, $first, config) => {
      const editor = createEditor(config, {extensions: [extension]});
      const blocks = [...FILLER, 'x ©_a_'];
      const out = exportBlocks(editor, blocks, $first);
      expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
      expect(out).toBe(
        exportBlocks(
          createEditor({...config, ...WHOLE}, {extensions: [extension]}),
          blocks,
          $first,
        ),
      );
      const lengths = parseLengths(editor, blocks, $first);
      expect(lengths.length).toBeGreaterThan(0);
      expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
    },
  );

  it.each(LEXICAL_BLOCKS)(
    'searches the whole with a handler of your own for %s',
    (_, extension, $first, config, type) => {
      // Sorted before lexical's, so that its handler follows theirs.
      const own = defineExtension({
        dependencies: [
          configExtension(MdastExtension, {
            toMarkdownExtensions: [{handlers: {[type]: () => '<div></div>'}}],
          }),
        ],
        name: '[own]',
      });
      const editor = createEditor(config, {extensions: [own, extension]});
      const blocks = [...FILLER, 'x ©_a_'];
      const out = exportBlocks(editor, blocks, $first);
      expect(out.startsWith('<div></div>\n\n')).toBe(true);
      expect(Math.max(...parseLengths(editor, blocks, $first))).toBe(
        out.length,
      );
    },
  );

  it.each([
    // The comment holds the paragraph with `©` too.
    ['raw HTML left open', '<!-- open\n\n', [], $quote],
    // The list after it joins the list it holds last.
    ['a list last', '<div>\n\n', [LIST], $quoteList],
    // The list before it joins the list it holds first.
    ['a list first', '', [], $listQuote],
  ] as const)(
    "searches the whole after an HTML block of lexical's with %s",
    (_, raw, last, $first) => {
      const config = withHtmlBlock(raw, ...last);
      const blocks = [
        ...FILLER,
        'x ©_a_',
        ...(raw.startsWith('<!--') ? ['-->'] : []),
      ];
      const editor = createEditor(config, {extensions: [HtmlBlocks]});
      const out = exportBlocks(editor, blocks, $first);
      expect(out).toBe(
        exportBlocks(
          createEditor({...config, ...WHOLE}, {extensions: [HtmlBlocks]}),
          blocks,
          $first,
        ),
      );
      expect(Math.max(...parseLengths(editor, blocks, $first))).toBe(
        out.length,
      );
    },
  );
});

const text = (value: string): BlockContent => ({
  children: [{type: 'html', value}],
  type: 'paragraph',
});
const item = (...children: BlockContent[]): ListItem => ({
  children,
  spread: false,
  type: 'listItem',
});
const list = (
  items: ListItem[],
  options: {ordered?: boolean; spread?: boolean; start?: number} = {},
): BlockContent => ({
  children: items,
  ordered: false,
  spread: false,
  type: 'list',
  ...options,
});
const quote = (...children: BlockContent[]): BlockContent => ({
  children,
  type: 'blockquote',
});
const code = (value: string): BlockContent => ({
  lang: null,
  type: 'code',
  value,
});
/** Forty paragraphs, those at 5 and 25 with a `©` to repair. */
const forty = (at: (i: number) => BlockContent | null = () => null) =>
  Array.from(
    {length: 40},
    (_, i) =>
      at(i) || text(i === 5 || i === 25 ? `x ©_a_ ${i}` : `Text ${i} here.`),
  );
// For {@link forty}: one `©` to repair, at 5.
const oneRepair = (i: number) => (i === 25 ? text('Text 25 here.') : null);
const LARGE: [string, BlockContent][] = [
  ['a tight list', list(forty().map(child => item(child)))],
  [
    'a nested list',
    list(
      forty().map((child, i) =>
        item(child, list([item(text(i === 6 ? 'y ©_b_' : `sub ${i}`))])),
      ),
    ),
  ],
  [
    'a code block with a blank line in an item',
    list(
      forty().map((child, i) =>
        item(child, ...(i === 10 ? [code('a\n\nx ©_a_ in code\n\nb')] : [])),
      ),
    ),
  ],
  [
    // Lines after the first of a paragraph, which a part must hold whole,
    // and one that reads as a block quote in the item.
    'a paragraph of lines in an item',
    list(
      forty(i => (i === 12 ? text('a\nz ©_c_ b\n> d') : null)).map(child =>
        item(child),
      ),
    ),
  ],
  [
    'a paragraph of lines in a block quote',
    quote(...forty(i => (i === 12 ? text('a\nz ©_c_ b\nc') : null))),
  ],
  [
    'an ordered list from 7',
    list(
      forty().map(child => item(child)),
      {ordered: true, start: 7},
    ),
  ],
  [
    'a loose list',
    list(
      forty().map(child => ({...item(child, text('more')), spread: true})),
      {spread: true},
    ),
  ],
  ['a block quote', quote(...forty())],
  [
    'a block quote with a fence',
    quote(
      ...forty(i =>
        i === 20
          ? code('```\nx ©_a_\n\n```')
          : i === 21
            ? code('w ©_d_')
            : null,
      ),
    ),
  ],
  [
    'line endings of their own',
    list(
      forty(i => (i === 12 ? text('a\r\nz ©_c_\r\nb') : null)).map(child =>
        item(child),
      ),
    ),
  ],
];

/**
 * An editor whose paragraph `BLOCK` exports as the block that `getBlock`
 * gives, with `config` and `extensions`.
 */
function createBlockEditor(
  getBlock: () => RootContent,
  config: Partial<MdastConfig> = {},
  extensions: AnyLexicalExtension[] = [],
) {
  return createEditor(
    {
      ...config,
      exportRules: [
        {
          $export: node =>
            node.getTextContent() === 'BLOCK' ? getBlock() : null,
          type: 'paragraph',
        },
      ],
    },
    {extensions},
  );
}

describe('the cmark-gfm pass in a list or block quote larger than half', () => {
  it.each(LARGE)(
    'searches only the parts the gate passes in %s',
    (_, block) => {
      const editor = createBlockEditor(() => block);
      const blocks = ['Intro.', 'BLOCK'];
      const out = exportBlocks(editor, blocks);
      expect(countReferences(out)).toBeGreaterThan(0);
      const lengths = parseLengths(editor, blocks);
      expect(lengths.length).toBeGreaterThan(0);
      expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
    },
  );

  it('reads a list no larger than half whole', () => {
    const block = list(
      ['x ©_a_', 'item one', 'item two'].map(value => item(text(value))),
    );
    const editor = createBlockEditor(() => block);
    const blocks = ['BLOCK', ...FILLER];
    const out = exportBlocks(editor, blocks);
    const listLength = out.indexOf('\n\nfill 0.');
    expect(out.slice(0, listLength)).toBe(
      '- x &#xA9;_a_\n- item one\n- item two',
    );
    expect(parseLengths(editor, blocks)).toContain(listLength);
  });

  it('reads a list of more than a third, and no more than half, whole', () => {
    const long = 'item ' + 'z'.repeat(150);
    const block = list(['x ©_a_', long, long].map(value => item(text(value))));
    const editor = createBlockEditor(() => block);
    const blocks = ['BLOCK', ...FILLER];
    const out = exportBlocks(editor, blocks);
    const listLength = out.indexOf('\n\nfill 0.');
    expect(listLength * 3).toBeGreaterThan(out.length);
    expect(listLength * 2).toBeLessThan(out.length);
    expect(out.startsWith('- x &#xA9;_a_\n')).toBe(true);
    expect(parseLengths(editor, blocks)).toContain(listLength);
  });

  it('cuts a list of two items larger than half', () => {
    const block = list(
      ['x ©_a_', 'item ' + 'z'.repeat(600)].map(value => item(text(value))),
    );
    const editor = createBlockEditor(() => block);
    const blocks = ['BLOCK', 'fill.'];
    const out = exportBlocks(editor, blocks);
    expect(out.startsWith('- x &#xA9;_a_\n')).toBe(true);
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it.each(LARGE)('writes as for the whole in %s', (_, block) => {
    const blocks = ['Intro.', 'BLOCK'];
    const out = exportBlocks(
      createBlockEditor(() => block),
      blocks,
    );
    expect(out).toBe(
      exportBlocks(
        createBlockEditor(() => block, WHOLE),
        blocks,
      ),
    );
  });

  it.each([
    ['a tight list', list(forty(oneRepair).map(child => item(child)))],
    ['a block quote', quote(...forty(oneRepair))],
  ])(
    'searches only the parts the gate passes where %s is the export',
    (_, block) => {
      const editor = createBlockEditor(() => block);
      const out = exportBlocks(editor, ['BLOCK']);
      expect(countReferences(out)).toBe(1);
      expect(out).toBe(
        exportBlocks(
          createBlockEditor(() => block, WHOLE),
          ['BLOCK'],
        ),
      );
      const lengths = parseLengths(editor, ['BLOCK']);
      expect(lengths.length).toBeGreaterThan(0);
      expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
    },
  );

  it.each([
    [
      'a tight list',
      (children: BlockContent[]) => list(children.map(child => item(child))),
    ],
    ['a block quote', (children: BlockContent[]) => quote(...children)],
  ])('repairs a part that starts with a byte order mark in %s', (_, make) => {
    // Codex's input: the part starts with its marker or `> `, and not with
    // the byte order mark, which micromark drops at the start of a document.
    const block = make(forty(i => (i === 5 ? text('﻿x ©_a_') : null)));
    const editor = createBlockEditor(() => block);
    const out = exportBlocks(editor, ['Intro.', 'BLOCK']);
    expect(countReferences(out)).toBe(2);
    expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
  });

  it('repairs the items of a tight list beside a fence in an item', () => {
    // The region check reads the lines of an item alone, without the
    // backticks of the fence in another, whether the search reads the list
    // whole or item by item.
    const block = list(
      forty().map((child, i) =>
        i === 10 ? item(child, code('a\n\nb')) : item(child),
      ),
    );
    const blocks = ['Intro.', 'BLOCK'];
    const editor = createBlockEditor(() => block);
    const out = exportBlocks(editor, blocks);
    expect(countReferences(out)).toBe(2);
    expect(out).toBe(
      exportBlocks(
        createBlockEditor(() => block, WHOLE),
        blocks,
      ),
    );
    expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
  });

  it.each([
    // cmark-gfm reads `©_a_` in the last item without emphasis, and
    // `&#xA9;_a_` with it.
    ['- x\n- ```\n  a\n  ```\n- ©_a_', '- x\n- ```\n  a\n  ```\n- &#xA9;_a_'],
    ['- `\n- x ©_a_', '- `\n- x &#xA9;_a_'],
  ])(
    'repairs an item of a tight list read whole beside a backtick in another in %j',
    (markdown, expected) => {
      for (const config of [{}, WHOLE]) {
        const editor = createEditor(config);
        const out = exportBlocks(editor, [markdown]);
        expect(out).toBe(expected);
        expect(readsAs(editor, out, markdown)).toBe(true);
      }
    },
  );

  // lexical's own handler writes every list.
  it.each(['listItem', 'blockquote'])(
    'searches the whole with a handler of your own for %s',
    type => {
      const block = type === 'blockquote' ? quote(...forty()) : LARGE[0][1];
      const own = defineExtension({
        dependencies: [
          configExtension(MdastExtension, {
            toMarkdownExtensions: [
              {
                handlers: {
                  [type]: (...args: Parameters<Handle>) =>
                    (defaultHandlers[type as 'list'] as Handle)(...args),
                },
              },
            ],
          }),
        ],
        name: '[own]',
      });
      const editor = createBlockEditor(() => block, {}, [own]);
      const blocks = ['Intro.', 'BLOCK'];
      const out = exportBlocks(editor, blocks);
      expect(countReferences(out)).toBeGreaterThan(0);
      expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
    },
  );
});

describe('the cmark-gfm pass, where it keeps parts apart', () => {
  it('writes as for the whole where two parts are not next to each other', () => {
    // Without the comment between them, the search writes a reference that
    // the whole does not.
    const markdown = 'here.\n- ©_a_\n-\n- ~™\n- `';
    const write = (extra: Partial<MdastConfig>) => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            MdastGfmExtension,
            configExtension(MdastExtension, extra),
          ],
          name: '[root]',
        }),
      );
      onTestFinished(() => editor.dispose());
      editor.update(() => $convertFromMarkdownString(markdown), {
        discrete: true,
      });
      return editor.read('latest', () => $convertToMarkdownString());
    };
    expect(write({})).toBe(write(WHOLE));
  });
});

// The disables that the model reads beside: syntax that lexical knows.
const DISABLES: Partial<MdastConfig> = {
  micromarkExtensions: [
    {disable: {null: ['autolink', 'codeIndented', 'htmlFlow', 'htmlText']}},
  ],
};

describe('the cmark-gfm pass beside the disables the model reads beside', () => {
  it('searches only the blocks the gate passes', () => {
    const editor = createEditor(DISABLES);
    const blocks = [...FILLER, 'x ©_a_'];
    const out = exportBlocks(editor, blocks);
    expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
    expect(out).toBe(
      exportBlocks(createEditor({...DISABLES, ...WHOLE}), blocks),
    );
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it.each([
    ['a tight list', list(forty().map(child => item(child)))],
    ['a block quote', quote(...forty())],
  ])('searches only the parts the gate passes in %s', (_, block) => {
    const editor = createBlockEditor(() => block, DISABLES);
    const blocks = ['Intro.', 'BLOCK'];
    const out = exportBlocks(editor, blocks);
    expect(countReferences(out)).toBe(2);
    expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
    expect(out).toBe(
      exportBlocks(
        createBlockEditor(() => block, {...DISABLES, ...WHOLE}),
        blocks,
      ),
    );
    const lengths = parseLengths(editor, blocks);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it("searches only the blocks the gate passes after an HTML block of lexical's", () => {
    const config = {...withHtmlBlock('<div>\n\n'), ...DISABLES};
    const editor = createEditor(config, {extensions: [HtmlBlocks]});
    const blocks = [...FILLER, 'x ©_a_'];
    const out = exportBlocks(editor, blocks, $quote);
    expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
    expect(out).toBe(
      exportBlocks(
        createEditor({...config, ...WHOLE}, {extensions: [HtmlBlocks]}),
        blocks,
        $quote,
      ),
    );
    const lengths = parseLengths(editor, blocks, $quote);
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
  });

  it('searches the whole where raw HTML is left open', () => {
    // micromark does not read the comment as HTML with `htmlFlow` off, but
    // the blocks after it are searched with the whole all the same.
    const editor = createEditor({...DISABLES, ...WHOLE});
    const blocks = ['<!-- open', ...FILLER, 'x ©_a_', '-->'];
    const split = createEditor(DISABLES);
    const out = exportBlocks(split, blocks);
    expect(out).toBe(exportBlocks(editor, blocks));
    expect(Math.max(...parseLengths(split, blocks))).toBe(out.length);
  });
});
