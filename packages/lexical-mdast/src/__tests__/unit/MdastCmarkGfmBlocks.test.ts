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
  TextNode,
} from 'lexical';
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
import {parseRecordingForeignReads} from '../../foreignReads';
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

/**
 * How `editor` exports `blocks`, and the parses of the whole that it makes:
 * `R` where the parse records what syntax of your own reads, which beside
 * that syntax only the records pass a `prepare` to, and `P` otherwise.
 */
function wholeParses(
  editor: LexicalEditor,
  blocks: string[],
): {out: string; parses: string} {
  vi.mocked(parseEvents).mockClear();
  const out = exportBlocks(editor, blocks);
  const {length} = blocks.join('\n\n');
  const parses = vi
    .mocked(parseEvents)
    .mock.calls.filter(([text]) => text.length >= length)
    .map(([, , prepare]) => (prepare ? 'R' : 'P'))
    .join('');
  return {out, parses};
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
// A tab, then a backslash, as data: an edit after the backslash reads as
// before, which the model does not know.
const tabBackslash: Construct = {
  name: 'tabBackslash',
  tokenize(effects, ok, nok) {
    const after: State = code => {
      if (code === -1) {
        effects.consume(code);
        return after;
      }
      if (code !== 92) {
        return nok(code);
      }
      effects.consume(code);
      effects.exit('data');
      return ok;
    };
    return code => {
      effects.enter('data');
      effects.consume(code);
      return after;
    };
  },
};
// At `%`, one character of data; where the parse records what constructs
// read, it throws, or reads a thematic break.
const recordingOtherwise = (isThrowing: boolean): Construct => ({
  name: 'recordingOtherwise',
  tokenize(effects, ok) {
    const isRecorded = Object.prototype.hasOwnProperty.call(
      this.parser.defined,
      'includes',
    );
    if (isRecorded && isThrowing) {
      throw new Error('Recorded');
    }
    const type = isRecorded ? 'thematicBreak' : 'data';
    return code => {
      effects.enter(type);
      effects.consume(code);
      effects.exit(type);
      return ok;
    };
  },
});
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

// From `%` to the end of its line: a token where it sees `&` within 23
// characters, as a reference near it does; otherwise it fails.
const gate: Construct = {
  name: 'gate',
  tokenize(effects, ok, nok) {
    let size = 0;
    const rest: State = code => {
      if (code === null || code < 0) {
        return nok(code);
      }
      size++;
      effects.consume(code);
      if (code === 38 && size <= 23) {
        effects.exit('data');
        return ok;
      }
      return rest;
    };
    return code => {
      effects.enter('data');
      effects.consume(code);
      return rest;
    };
  },
};
// A block whose first attempts make `%` a token, before one that does not.
const ADVERSARY = '% x ©_a_ x ©_a_ x ©_a_ ........ x ©_a_';
const LOREM =
  'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod.';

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

  it.each([
    ['a line ending of its own', ['a\r\nb ©_a_', ...FILLER, 'c\r\n©_b_']],
    ['a byte order mark at the start of a block', ['a', '﻿©_a_', ...FILLER]],
    ['an HTML block left open', ['<!-- open', ...FILLER, 'x ©_a_', '-->']],
    ['one block', ['x ©_a_']],
  ])('writes as for the whole with %s', (_, blocks) => {
    expect(exportBlocks(createEditor(), blocks)).toBe(
      exportBlocks(createEditor(WHOLE), blocks),
    );
  });

  it('searches the whole where the blocks it reads are more than half', () => {
    const editor = createEditor();
    const blocks = ['x ©_a_', 'y ©_b_', 'fill.'];
    const out = exportBlocks(editor, blocks);
    expect(out).toBe('x &#xA9;_a_\n\ny &#xA9;_b_\n\nfill.');
    expect(Math.max(...parseLengths(editor, blocks))).toBe(out.length);
  });

  it('searches the whole where an HTML block is left open', () => {
    const editor = createEditor();
    const blocks = ['<!-- open', ...FILLER, 'x ©_a_', '-->'];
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
});

describe('the records of syntax of your own', () => {
  it('tell the latest attempt that read each character', () => {
    // At `%`, the lowercase letters after it.
    const word: Construct = {
      name: 'word',
      tokenize(effects, ok) {
        const rest: State = code => {
          if (code !== null && code > 96 && code < 123) {
            effects.consume(code);
            return rest;
          }
          effects.exit('data');
          return ok(code);
        };
        return code => {
          effects.enter('data');
          effects.consume(code);
          return rest;
        };
      },
    };
    const reads = parseRecordingForeignReads('ab %cd %ef', [
      {text: {37: word}},
    ])!;
    // Each reads from the character before it to the one after it; the
    // space between is read by both, and told as the later one's.
    expect([...reads.readBy!]).toEqual([0, 0, 4, 4, 4, 4, 8, 8, 8, 8]);
  });
});

describe('the cmark-gfm pass beside syntax of your own', () => {
  it('reads the whole original and the whole output once each', () => {
    const editor = createEditor({micromarkExtensions: [{text: {36: dollar}}]});
    const blocks = ['x ©_a_ $b$', ...FILLER];
    const out = exportBlocks(editor, blocks);
    expect(out.startsWith('x &#xA9;_a_ $b$')).toBe(true);
    const lengths = parseLengths(editor, blocks);
    expect(lengths.filter(length => length * 2 > out.length).length).toBe(2);
    // Nothing repaired: no whole parse.
    const unrepaired = ['x _a_ $b$', '©', ...FILLER];
    expect(
      Math.max(...parseLengths(editor, unrepaired)) * 2,
    ).toBeLessThanOrEqual(exportBlocks(editor, unrepaired).length);
  });

  it('keeps no edit that syntax of your own reads otherwise across blocks', () => {
    // `%` changes how the last block reads `©`, which the search of that
    // block alone does not see: the reference it wrote reads otherwise.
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
      // syntax is not lexical's, so the search of the blocks is checked
      // against the whole too.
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

  it('keeps a repair that the model reads as changing and a parse does not', () => {
    // Codex's repro: the model's no where the construct read the edit is
    // parsed, and the reference is kept.
    const editor = createEditor({
      micromarkExtensions: [{text: {[-2]: tabBackslash}}],
    });
    expect(exportBlocks(editor, ['x\t\\©_a_'])).toBe('x\t\\&#xA9;_a_');
  });

  it.each([
    ['throws', true],
    ['reads otherwise', false],
  ])('parses every verdict where the recording parse %s', (_, isThrowing) => {
    const micromarkExtensions = [
      {text: {37: recordingOtherwise(isThrowing)}},
      {text: {[-2]: tabBackslash}},
    ];
    const editor = createEditor({micromarkExtensions});
    // Three runs that the model and the parses reject, at three places,
    // then one that the model rejects and a parse keeps.
    const markdown = `% ${SPLITS} x\t\\${SPLITS} y\t\\${SPLITS} z\t\\©_a_`;
    const out = exportBlocks(editor, [markdown]);
    expect(out.endsWith('z\t\\&#xA9;_a_')).toBe(true);
    expect(readsAs(editor, out, markdown)).toBe(true);
  });

  it.each(['peek', 'parity', 'amp'] as const)(
    'repairs at least what parse verdicts do, in few parses, with %s',
    kind => {
      const config = {micromarkExtensions: [{text: {37: toLineEnd(kind)}}]};
      // An odd number of `€` for parity, which an edit of one makes even.
      const markdown =
        '% ' +
        Array(kind === 'parity' ? 49 : 50)
          .fill(SPLITS)
          .join(' ');
      const editor = createEditor(config);
      const out = exportBlocks(editor, [markdown]);
      const parsed = exportBlocks(createEditor(config, {withModel: false}), [
        markdown,
      ]);
      expect(countReferences(out)).toBeGreaterThanOrEqual(
        countReferences(parsed),
      );
      expect(readsAs(editor, out, markdown)).toBe(true);
      // Parse verdicts alone parse for each of the fifty runs; the
      // fallback keeps attempts by halves and stops where they keep failing.
      expect(parseLengths(editor, [markdown]).length).toBeLessThanOrEqual(25);
    },
  );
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

// At `©`, records where it is, and fails.
const recordingCopyright: Construct = {
  name: 'recordingCopyright',
  tokenize(_effects, _ok, nok) {
    const parser = this.parser as {copyrights?: number[]};
    (parser.copyrights ||= []).push(this.now().offset);
    return nok;
  },
};
// Where no `©` came before it in the document, `%` up to the next `%` on
// its line as one token.
const percentsBeforeCopyright: Construct = {
  name: 'percentsBeforeCopyright',
  tokenize(effects, ok, nok) {
    const at = this.now().offset;
    const {copyrights = []} = this.parser as {copyrights?: number[]};
    if (copyrights.some(offset => offset < at)) {
      return nok;
    }
    const inside: State = code => {
      if (code === null || code < -2) {
        return nok(code);
      }
      effects.consume(code);
      if (code === 37) {
        effects.exit('percents' as never);
        return ok;
      }
      return inside;
    };
    return code => {
      effects.enter('percents' as never);
      effects.consume(code);
      return inside;
    };
  },
};
const COPYRIGHT_FIRST: Partial<MdastConfig> = {
  micromarkExtensions: [
    {text: {169: recordingCopyright, 37: percentsBeforeCopyright}},
  ],
};

describe('the fallback of the cmark-gfm pass', () => {
  it.each([
    ['before another block', [ADVERSARY, LOREM], 1],
    [
      'between blocks of repairs',
      ['y ©_b_', LOREM, ADVERSARY, LOREM, LOREM, 'z ©_c_'],
      3,
    ],
    ['twice', [ADVERSARY, LOREM, LOREM, ADVERSARY, LOREM], 2],
  ] as const)(
    'repairs as the whole does where syntax of your own reads a block otherwise, %s',
    (_, blocks, references) => {
      // A reference near `%` makes it a token, which the search of the
      // block does not check, as the check of the whole is the caller's.
      // The search of the whole repairs only the last `©` there, and so
      // does the fallback, which keeps no edit of the block as it is.
      const config = {micromarkExtensions: [{text: {37: gate}}]};
      const editor = createEditor(config);
      const out = exportBlocks(editor, [...blocks]);
      expect(countReferences(out)).toBe(references);
      expect(out).toBe(
        exportBlocks(createEditor({...config, ...WHOLE}), [...blocks]),
      );
      expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
    },
  );

  it.each<[string, Partial<MdastConfig>, string]>([
    [
      // `&` ends the run at `%` where a reference is written in it, which
      // the model does not know: a search on from kept edits parses its
      // yes, and keeps the reference after the tab and backslash.
      'the yes of a search on from kept edits',
      {
        micromarkExtensions: [
          {text: {37: toLineEnd('amp')}},
          {text: {[-2]: tabBackslash}},
        ],
      },
      '% `©`_a_©_a_`©`_a_€_a_€\t\\©_a_',
    ],
    [
      // An odd number of `€` ends the run at `%`. Of the attempts that
      // keep the reading, a subset whose edits repair one member of a pair
      // and not the other is not kept.
      'the pairs that kept attempts repair',
      {micromarkExtensions: [{text: {37: toLineEnd('parity')}}]},
      '% &€_a©_€©_b_€©_b__a©_',
    ],
  ])('checks %s, as parse verdicts do', (_, config, markdown) => {
    const editor = createEditor(config);
    const out = exportBlocks(editor, [markdown]);
    expect(out).toBe(
      exportBlocks(createEditor(config, {withModel: false}), [markdown]),
    );
    expect(countReferences(out)).toBeGreaterThan(0);
    expect(readsAs(editor, out, markdown)).toBe(true);
  });

  it.each([
    // Both `©` written as references make `%x%` a token: one is kept.
    ['two blocks', ['©_a_€d', '©__g__%x%'], 2, 'PRPPPPPP'],
    [
      'blocks of every kind',
      [
        '©_a_€word',
        '> ©__g__%x%',
        'fill',
        '| a | b |\n| - | - |\n| _b_©_b_© | x |',
        '## %x%©__g__©',
        '- fill\n- ©*c*%x%~x~™',
      ],
      7,
      'PRPPPPPPPP',
    ],
  ])(
    'searches again by parses where the model misled the search on from kept edits, in %s',
    (_, blocks, references, plan) => {
      // The search on from the kept edits takes the model's yes on an edit
      // of a `©`, which the final check finds read otherwise. Parse verdicts
      // alone search the whole again, on the events of the original, and
      // repair more than the kept edits do.
      const editor = createEditor(COPYRIGHT_FIRST);
      const {out, parses} = wholeParses(editor, blocks);
      expect(parses).toBe(plan);
      expect(countReferences(out)).toBe(references);
      expect(countReferences(out)).toBe(
        countReferences(
          exportBlocks(createEditor(COPYRIGHT_FIRST, {withModel: false}), [
            ...blocks,
          ]),
        ),
      );
      expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
    },
  );

  // The parses of the whole: the original, the output, then the fallback's.
  const GATE = {micromarkExtensions: [{text: {37: gate}}]};

  it('makes no records where it makes two parse verdicts or fewer', () => {
    // The kept attempts by halves reject the one attempt in one parse,
    // and the search on from them parses nothing.
    const blocks = ['% x ©_a_', LOREM];
    const editor = createEditor(GATE);
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toBe('PPP');
    expect(out).toBe(exportBlocks(createEditor({...GATE, ...WHOLE}), blocks));
    expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
  });

  it.each([
    // The kept attempts by halves parse a third time.
    ['by halves', [ADVERSARY, LOREM]],
    // They keep `y` and reject `x` in two parses; the search on from them
    // makes the records before its first parse verdict, which it judges
    // again with them.
    ['in the search on', ['% x ©_a_', LOREM, 'y ©_b_']],
  ])('records once, after its second parse verdict, %s', (_, blocks) => {
    const editor = createEditor(GATE);
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toMatch(/^PPPPRP+$/);
    expect(countReferences(out)).toBe(1);
    expect(out).toBe(exportBlocks(createEditor({...GATE, ...WHOLE}), blocks));
  });

  it('tries the rest of the attempts at once that a construct read, after it rejected three of them', () => {
    // Every `©` is near enough `%` to make it a token as a reference. By
    // halves: the first two, each of them, then the last three, the third,
    // then the fourth and fifth at once (six parses), where a fourth
    // rejection of one would come first (eight).
    const blocks = ['% ©_a_ ©_a_ ©_a_ ©_a_ ©_a_', LOREM];
    const editor = createEditor(GATE);
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toBe('PPPPRPPPPPPP');
    expect(out).toBe(blocks.join('\n\n'));
  });

  // Three runs that the model and the parses reject, at three places, then
  // one that the model rejects and a parse keeps (see the records beside
  // syntax of your own above); `^` in a block of its own records otherwise.
  const TAB_RUNS = `% x ©_a_ ${SPLITS} x\t\\${SPLITS} y\t\\${SPLITS} z\t\\©_a_`;
  const withRecording = (recording?: Construct) => ({
    micromarkExtensions: [
      {text: {37: gate}},
      {text: {[-2]: tabBackslash}},
      ...(recording ? [{text: {94: recording}}] : []),
    ],
  });

  it('reads with the records it made, as the search of the whole does', () => {
    // Once parses confirmed the model's no often enough there, the model's
    // no stands without a parse: one reference fewer than parses alone.
    const blocks = [TAB_RUNS, LOREM, `^ ${LOREM}`];
    const config = withRecording();
    const editor = createEditor(config);
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toMatch(/^PPPPRP+$/);
    expect(out).toBe(exportBlocks(createEditor({...config, ...WHOLE}), blocks));
    expect(countReferences(out)).toBe(
      countReferences(
        exportBlocks(createEditor(config, {withModel: false}), blocks),
      ) - 1,
    );
    expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
  });

  it.each([
    ['throws', true],
    ['reads otherwise', false],
  ])(
    'parses every verdict on where the recording parse %s',
    (_, isThrowing) => {
      const blocks = [TAB_RUNS, LOREM, `^ ${LOREM}`];
      const config = withRecording(recordingOtherwise(isThrowing));
      const editor = createEditor(config);
      const {out, parses} = wholeParses(editor, blocks);
      expect(parses).toMatch(/^PPPPRP+$/);
      expect(out.includes('z\t\\&#xA9;_a_')).toBe(true);
      expect(out).toBe(
        exportBlocks(createEditor(config, {withModel: false}), blocks),
      );
      expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
    },
  );
});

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
    // Loose, as the region check reads the lines of a tight list whole
    // (see below).
    'a code block with a blank line in an item',
    list(
      forty().map((child, i) => ({
        ...item(child, ...(i === 10 ? [code('a\n\nx ©_a_ in code\n\nb')] : [])),
        spread: true,
      })),
      {spread: true},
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
    // The region check of the whole reads the lines of a tight list
    // together, the backticks of the fence among them, and the search of the
    // whole repairs nothing there; that of the items reads each item alone.
    const block = list(
      forty().map((child, i) =>
        i === 10 ? item(child, code('a\n\nb')) : item(child),
      ),
    );
    const editor = createBlockEditor(() => block);
    const out = exportBlocks(editor, ['Intro.', 'BLOCK']);
    expect(countReferences(out)).toBe(2);
    expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
  });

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

// `$` up to the next `$` on its line as a token of its own, which the text
// of the export does not read as data.
const dollarToken: Construct = {
  name: 'dollarToken',
  tokenize(effects, ok, nok) {
    const inside: State = c => {
      if (c === null || c < -2) {
        return nok(c);
      }
      effects.consume(c);
      if (c === 36) {
        effects.exit('dollarToken' as never);
        return ok;
      }
      return inside;
    };
    return c => {
      effects.enter('dollarToken' as never);
      effects.consume(c);
      return inside;
    };
  },
};

describe('the cmark-gfm pass, where it keeps parts apart', () => {
  it.each([
    // The export has fewer lines than the original, so that the lines of
    // the parts do not add up to those of the original.
    [
      'the lines of the export are fewer',
      '- -`\n- ©_a_\n$$',
      {micromarkExtensions: [{text: {36: dollarToken}}]},
    ],
    // Two parts that are not next to each other: without the comment between
    // them, the search writes a reference that the whole does not.
    ['two parts are not next to each other', 'here.\n- ©_a_\n-\n- ~™\n- `', {}],
  ])('writes as for the whole where %s', (_, markdown, config) => {
    const write = (extra: Partial<MdastConfig>) => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            MdastGfmExtension,
            configExtension(MdastExtension, {...config, ...extra}),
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

// At `%`, turns `©` and `_` off for the rest of the document, and fails.
const turningOff: Construct = {
  name: 'turningOff',
  tokenize(_effects, _ok, nok) {
    (this.parser as {isOff?: boolean}).isOff = true;
    return nok;
  },
};
// Where `%` has not turned it off, one character of its own.
const ownCharacter: Construct = {
  name: 'ownCharacter',
  tokenize(effects, ok, nok) {
    if ((this.parser as {isOff?: boolean}).isOff) {
      return nok;
    }
    return character => {
      effects.enter('copy' as never);
      effects.consume(character);
      effects.exit('copy' as never);
      return ok;
    };
  },
};
// Long enough that the block the gate passes is less than half.
const OFF_FIRST = '%x plain words here to make it long enough for half more';
const OFF_LAST =
  'more filler text that is long enough to keep small below half';
/** Syntax where `%` turns the construct at `at` off for the rest. */
const turningOffAt = (at: number): Partial<MdastConfig> => ({
  micromarkExtensions: [{text: {37: turningOff, [at]: ownCharacter}}],
});
// At `&`, counts it once, and fails.
const countingAmpersand: Construct = {
  name: 'countingAmpersand',
  tokenize(_effects, _ok, nok) {
    const parser = this.parser as {ampersands?: Set<number>};
    (parser.ampersands ||= new Set()).add(this.now().offset);
    return nok;
  },
};
// After an odd count of `&` in the document, one character of its own.
const afterOddAmpersands: Construct = {
  name: 'afterOddAmpersands',
  tokenize(effects, ok, nok) {
    const at = this.now().offset;
    const {ampersands = new Set<number>()} = this.parser as {
      ampersands?: Set<number>;
    };
    if ([...ampersands].filter(offset => offset < at).length % 2 === 0) {
      return nok;
    }
    return character => {
      effects.enter('own' as never);
      effects.consume(character);
      effects.exit('own' as never);
      return ok;
    };
  },
};

describe('the cmark-gfm pass beside syntax of your own that reads across blocks', () => {
  it.each([
    ['a paragraph', 169, `${OFF_FIRST}\n\nx ©_a_\n\n${OFF_LAST}`],
    [
      'a list that is the export',
      169,
      '- %x plain words here to make it long enough\n- more filler words\n' +
        '- x ©_a_\n- more filler words here',
    ],
    // The block alone reads `_` as a construct of its own: no run.
    [
      'a run the block alone does not read',
      95,
      `${OFF_FIRST}\n\nx ©_a_\n\n${OFF_LAST}`,
    ],
  ])(
    'repairs what the whole reads, which the blocks alone do not, in %s',
    (_, at, markdown) => {
      // R2-K1: `%` in a block the gate passes over turns the construct at
      // `at` off, so the search of the block alone reads `©` or `_`
      // otherwise than the whole does, and repairs nothing.
      const write = (extra: Partial<MdastConfig>) => {
        const editor = buildEditorFromExtensions(
          defineExtension({
            dependencies: [
              MdastGfmExtension,
              configExtension(MdastExtension, {
                ...turningOffAt(at),
                ...extra,
              }),
            ],
            name: '[root]',
          }),
        );
        onTestFinished(() => editor.dispose());
        editor.update(() => $convertFromMarkdownString(markdown), {
          discrete: true,
        });
        const out = editor.read('latest', () => $convertToMarkdownString());
        expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
        return out;
      };
      const out = write({});
      expect(countReferences(out)).toBe(1);
      expect(out).toBe(write(WHOLE));
    },
  );

  it('tries the edits of every run at once where the blocks wrote nothing', () => {
    // R3: after the one `&` of the blocks the gate passes, `_` is a
    // character of its own, so the blocks read no run and write nothing.
    // After the four of the whole, `_` is a marker again: the search of the
    // whole tries the edits of both its runs at once first, as a search of
    // its own does, and keeps the one that cmark-gfm needs.
    const markdown =
      '*~*&\n\n&&&\n\nplain words here\n\nmore words here\n\n©_a_™\n\n_b_©';
    const write = (extra: Partial<MdastConfig>) => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            MdastGfmExtension,
            configExtension(MdastExtension, {
              micromarkExtensions: [
                {text: {38: countingAmpersand, 95: afterOddAmpersands}},
              ],
              ...extra,
            }),
          ],
          name: '[root]',
        }),
      );
      onTestFinished(() => editor.dispose());
      editor.update(() => $convertFromMarkdownString(markdown), {
        discrete: true,
      });
      const out = editor.read('latest', () => $convertToMarkdownString());
      expect(readsAs(editor, out, out.replace(/&#xA9;/g, '©'))).toBe(true);
      return out;
    };
    const out = write({});
    expect(out.endsWith('\n\n_b_&#xA9;')).toBe(true);
    expect(countReferences(out)).toBe(1);
    expect(out).toBe(write(WHOLE));
  });

  it('reads the whole original once where the blocks wrote nothing', () => {
    // The search of the whole on from no edits parses only the output it
    // repaired; the original it read already is not parsed again.
    const editor = createEditor(turningOffAt(169));
    const {out, parses} = wholeParses(editor, [OFF_FIRST, 'x ©_a_', OFF_LAST]);
    expect(countReferences(out)).toBe(1);
    expect(parses).toBe('PP');
  });

  it('reads the events of the whole original once where the blocks wrote nothing', () => {
    // The search of the whole takes how micromark reads the original from
    // the check of the whole, and does not read its events again for it.
    const editor = createEditor(turningOffAt(169));
    const blocks = [OFF_FIRST, 'x ©_a_', OFF_LAST];
    const whole = blocks.join('\n\n');
    const plain = vi.mocked(parseEvents).getMockImplementation()!;
    onTestFinished(() => {
      vi.mocked(parseEvents).mockImplementation(plain);
    });
    // Each read of the events from the start reads the first.
    let reads = 0;
    vi.mocked(parseEvents).mockImplementation((document, ...rest) => {
      const events = plain(document, ...rest);
      return document !== whole
        ? events
        : new Proxy(events, {
            get(target, key, receiver) {
              reads += key === '0' ? 1 : 0;
              return Reflect.get(target, key, receiver);
            },
          });
    });
    exportBlocks(editor, blocks);
    expect(reads).toBe(3);
  });

  it('searches on from the edits of the blocks, and records once, after its second parse verdict', () => {
    // Three runs that the model and the parses reject, then one that the
    // model rejects and a parse keeps (see above): the search of the whole
    // judges the three again, beside the reference it starts from.
    const config = {micromarkExtensions: [{text: {[-2]: tabBackslash}}]};
    const blocks = [
      `x\t\\${SPLITS} y\t\\${SPLITS} z\t\\${SPLITS} w\t\\©_a_`,
      ...FILLER,
    ];
    const editor = createEditor(config);
    vi.mocked(createCmarkGfmModel).mockClear();
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toMatch(/^PPPPRP+$/);
    // The model again, with the records: of the blocks, of the whole
    // before the records, and with them.
    expect(vi.mocked(createCmarkGfmModel)).toHaveBeenCalledTimes(3);
    expect(out.includes('w\t\\&#xA9;_a_')).toBe(true);
    expect(countReferences(out)).toBeGreaterThanOrEqual(
      countReferences(
        exportBlocks(createEditor({...config, ...WHOLE}), blocks),
      ),
    );
    expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
  });

  it.each([
    ['throws', true],
    ['reads otherwise', false],
  ])('keeps its model where the recording parse %s', (_, isThrowing) => {
    // Records that know nothing change nothing: the model is not made
    // again.
    const config = {
      micromarkExtensions: [
        {text: {[-2]: tabBackslash}},
        {text: {94: recordingOtherwise(isThrowing)}},
      ],
    };
    const blocks = [
      `x\t\\${SPLITS} y\t\\${SPLITS} z\t\\${SPLITS} w\t\\©_a_`,
      ...FILLER,
      `^ ${LOREM}`,
    ];
    const editor = createEditor(config);
    vi.mocked(createCmarkGfmModel).mockClear();
    const {out, parses} = wholeParses(editor, blocks);
    expect(parses).toMatch(/^PPPPRP+$/);
    expect(vi.mocked(createCmarkGfmModel)).toHaveBeenCalledTimes(2);
    expect(readsAs(editor, out, blocks.join('\n\n'))).toBe(true);
  });
});
