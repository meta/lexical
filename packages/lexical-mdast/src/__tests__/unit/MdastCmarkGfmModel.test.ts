/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import type {MdastConfig} from '../../index';
import type {
  Code,
  Construct,
  Event,
  Extension as MicromarkExtension,
  Point,
  State,
} from 'micromark-util-types';

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  configExtension,
  defineExtension,
  type LexicalEditor,
  ParagraphNode,
  TextNode,
} from 'lexical';
import {attention, labelEnd} from 'micromark-core-commonmark';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';

import {parseEvents, strictEmphasis} from '../../cjkFriendly';
import {
  CMARK_GFM_MODEL_FIXTURES,
  type CmarkGfmModel,
  createCmarkGfmModel,
  isForeignSyntax,
  isKnownSyntax,
  isModelConfiguration,
  keyConfiguration,
  type ModelSubject,
  SUBJECT_TYPES,
} from '../../cmarkGfmModel';
import {
  getStrictMicromarkExtensions,
  getStrikethroughSyntax,
  isReferenceAgnostic,
  isReferenceNeutral,
  referenceAgnostic,
  referenceNeutral,
} from '../../compile';
import {parseRecordingForeignReads} from '../../foreignReads';
import {
  $convertToMarkdownString,
  MdastAutolinkLiteralExtension,
  MdastCommonMarkExtension,
  MdastExtension,
  MdastGfmExtension,
  MdastStrikethroughExtension,
  MdastTableExtension,
  MdastTaskListExtension,
} from '../../index';
import {
  checkLabelEnd,
  createLabelLookups,
  createLiteralReads,
  endAttempt,
  inheriting,
  readInAttempts,
  readPieces,
  recordLabelLookups,
  recordLiteralReads,
} from '../../labelLookups';
import {CMARK_GFM_PARSE_BUDGET, probeCmarkGfmModel} from '../../MdastExport';

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    markSequence: 'markSequence';
  }
}

// Counts the parses of the export, which the cmark-gfm pass alone makes in
// a strict export.
vi.mock('../../cjkFriendly', async importOriginal => {
  const original = await importOriginal<typeof import('../../cjkFriendly')>();
  return {...original, parseEvents: vi.fn(original.parseEvents)};
});
// Turns the model off (an editor made while `isModelConfiguration` returns
// false keeps parse verdicts), and lets a test read or change its verdicts.
vi.mock('../../cmarkGfmModel', async importOriginal => {
  const original = await importOriginal<typeof import('../../cmarkGfmModel')>();
  return {
    ...original,
    createCmarkGfmModel: vi.fn(original.createCmarkGfmModel),
    isModelConfiguration: vi.fn(original.isModelConfiguration),
  };
});

afterEach(() => {
  vi.mocked(createCmarkGfmModel).mockRestore();
  vi.mocked(isModelConfiguration).mockRestore();
});

// The input of 'splits a proposal that changes the reading in halves' in
// MdastCmarkGfm.test.ts, whose search rejects proposals and tries halves.
const SPLITS = '~~_a\\~\\~ba\\~\\~b_€a_b\\a~~___`!_.`___';
const SPLITS_REPAIRED = '~~_a\\~\\~ba\\~\\~b_&#x20AC;a_b\\a~~___`!_.`___';

/**
 * An editor whose export writes the text of each text node as raw HTML,
 * with GFM unless `config` says otherwise, and with parse verdicts alone
 * if `withModel` is false. Unlike `createRawEditor` and `exportRaw` in
 * MdastCmarkGfm.test.ts, which make an editor for each export, the helpers
 * here take the editor, so that its drift probe runs once.
 */
function createModelEditor(
  withModel = true,
  extensions: Parameters<typeof defineExtension>[0]['dependencies'] = [
    MdastGfmExtension,
  ],
  config: Partial<MdastConfig> = {},
  isWarm = true,
): LexicalEditor {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        ...(extensions || []),
        configExtension(MdastExtension, {
          ...config,
          exportRules: [
            {
              $export: node =>
                $isTextNode(node)
                  ? {type: 'html', value: node.getTextContent()}
                  : null,
              type: TextNode,
            },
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
  // Runs the drift probe, which runs once for the syntax of the editor.
  if (isWarm) {
    exportWith(editor, '©_a_');
  }
  return editor;
}

/** The strict syntax that `editor` exports with. */
function getSyntax(editor: LexicalEditor): MicromarkExtension[] {
  const {registry} = getExtensionDependencyFromEditor(
    editor,
    MdastExtension,
  ).output;
  return getStrictMicromarkExtensions(registry)!;
}

/**
 * Names the literals of `syntax` called `names` otherwise until the test
 * finishes, as a later version of their syntax may.
 */
function renameLiterals(
  syntax: MicromarkExtension[],
  names: readonly string[] = ['wwwAutolink', 'protocolAutolink'],
): void {
  const renamed = new Map<Construct, string>();
  for (const extension of syntax) {
    for (const value of Object.values(extension.text || {})) {
      for (const construct of Array.isArray(value) ? value : [value]) {
        const name = construct && construct.name;
        if (construct && name !== undefined && names.includes(name)) {
          renamed.set(construct, name);
        }
      }
    }
  }
  expect(renamed.size).toBe(names.length);
  for (const [construct, name] of renamed) {
    construct.name = `literal${name}`;
  }
  onTestFinished(() => {
    for (const [construct, name] of renamed) {
      construct.name = name;
    }
  });
}

/** How `editor` exports `markdown`, written as raw HTML. */
function exportWith(editor: LexicalEditor, markdown: string): string {
  editor.update(
    () =>
      $getRoot()
        .clear()
        .append($createParagraphNode().append($createTextNode(markdown))),
    {discrete: true},
  );
  return editor.read('latest', () => $convertToMarkdownString());
}

/** How often `editor` parses as it exports `markdown`. */
function countParsesWith(editor: LexicalEditor, markdown: string): number {
  vi.mocked(parseEvents).mockClear();
  exportWith(editor, markdown);
  return vi.mocked(parseEvents).mock.calls.length;
}

/**
 * Runs `fn` with each model it makes wrapped by `wrap`, and returns the
 * models as they were made.
 */
function wrapModels(
  fn: () => void,
  wrap: (model: CmarkGfmModel, markdown: string) => CmarkGfmModel,
): CmarkGfmModel[] {
  const original = vi.mocked(createCmarkGfmModel).getMockImplementation()!;
  const models: CmarkGfmModel[] = [];
  vi.mocked(createCmarkGfmModel).mockImplementation((markdown, ...rest) => {
    const model = original(markdown, ...rest);
    models.push(model);
    return wrap(model, markdown);
  });
  try {
    fn();
  } finally {
    vi.mocked(createCmarkGfmModel).mockImplementation(original);
  }
  return models;
}

/** The verdicts of the models made while `fn` runs, judged and whole. */
function recordVerdicts(fn: () => void) {
  const verdicts: {
    markdown: string;
    proposed: number[];
    verdict: boolean | null;
    whole: boolean | null;
  }[] = [];
  wrapModels(fn, (model, markdown) => ({
    ...model,
    judge(subject, accepted, proposed) {
      // The whole subject first, as the judgement may move the state on.
      const whole = model.judgeWhole(subject, accepted, proposed);
      const verdict = model.judge(subject, accepted, proposed);
      verdicts.push({markdown, proposed: [...proposed], verdict, whole});
      return verdict;
    },
  }));
  return verdicts;
}

/**
 * The judgements of the models made while `fn` runs, and the items they
 * read in all.
 */
function measureWork(fn: () => void) {
  let judgements = 0;
  const models = wrapModels(fn, model => ({
    ...model,
    judge(subject, accepted, proposed) {
      judgements++;
      return model.judge(subject, accepted, proposed);
    },
  }));
  const itemsRead = models.reduce(
    (sum, model) => sum + model.countItemsRead(),
    0,
  );
  const stateWork = models.reduce(
    (sum, model) => sum + model.countStateWork(),
    0,
  );
  return {itemsRead, judgements, stateWork};
}

/** How many drift probes run while `fn` runs. */
function countProbes(fn: () => void): number {
  let probes = 0;
  wrapModels(fn, (model, markdown) => {
    if (markdown === CMARK_GFM_MODEL_FIXTURES[0]) {
      probes++;
    }
    return model;
  });
  return probes;
}

/**
 * The elements that the typed arrays fill, and that the splices of lists of
 * the model's items move (micromark's own splices aside), while `fn` runs.
 */
function countMoves(fn: () => void): {filled: number; spliced: number} {
  const typedArray: Uint8Array = Object.getPrototypeOf(Uint8Array.prototype);
  const {fill} = typedArray;
  const {splice} = Array.prototype;
  const counts = {filled: 0, spliced: 0};
  const fillSpy = vi.spyOn(typedArray, 'fill').mockImplementation(function (
    this: Uint8Array,
    value: number,
    start = 0,
    end = this.length,
  ) {
    const from = start < 0 ? this.length + start : start;
    const to = end < 0 ? this.length + end : Math.min(end, this.length);
    counts.filled += Math.max(0, to - from);
    return fill.call(this, value, start, end);
  });
  const spliceSpy = vi
    .spyOn(Array.prototype, 'splice')
    .mockImplementation(function (this: unknown[], ...args: unknown[]) {
      const first = this[0];
      if (typeof first === 'object' && first !== null && 'canOpen' in first) {
        counts.spliced += Math.max(0, this.length - (Number(args[0]) || 0));
      }
      return Reflect.apply(splice, this, args);
    });
  try {
    fn();
  } finally {
    fillSpy.mockRestore();
    spliceSpy.mockRestore();
  }
  return counts;
}

/** A `==mark==` syntax, unknown to the model, with a resolver of its own. */
function createMark(
  resolver: 'resolveAll' | 'resolveTo' = 'resolveAll',
): Construct {
  return {
    name: 'mark',
    [resolver]: (events: Event[]) => events,
    tokenize(effects, ok, nok) {
      const second: State = code => {
        if (code !== 61) {
          return nok(code);
        }
        effects.consume(code);
        effects.exit('markSequence');
        return ok;
      };
      return code => {
        if (code !== 61) {
          return nok(code);
        }
        effects.enter('markSequence');
        effects.consume(code);
        return second;
      };
    },
  };
}

/** Whether `extension` is the GFM literal syntax, which reads `www.`. */
function isAutolinkLiteralSyntax(extension: MicromarkExtension): boolean {
  return (
    isReferenceAgnostic(extension) &&
    Boolean(extension.text && extension.text[119])
  );
}

/**
 * A flow construct that matches nothing, marked as one the model may judge
 * beside, which makes a new configuration.
 */
function createUnusedSyntax(): MicromarkExtension {
  const unused: Construct = {
    name: 'unused',
    tokenize: (_effects, _ok, nok) => nok,
  };
  return referenceNeutral(() => ({flow: {9731: unused}}));
}

/** The editors made with `configs` in turn, and whether each probed. */
function probeEach(configs: Partial<MdastConfig>[]): boolean[] {
  return configs.map(
    config =>
      countProbes(() => createModelEditor(true, [MdastGfmExtension], config)) >
      0,
  );
}

/** The model of `markdown` read with `syntax`, and its subjects. */
function readModel(
  markdown: string,
  syntax: MicromarkExtension[],
  change: (events: ReturnType<typeof parseEvents>) => void = () => {},
  readsLiterals = false,
): {model: CmarkGfmModel; subjects: ModelSubject[]} {
  const literalReads = createLiteralReads(markdown.length);
  const events = parseEvents(
    markdown,
    syntax,
    readsLiterals ? recordLiteralReads(literalReads) : undefined,
  );
  change(events);
  const subjects: ModelSubject[] = [];
  for (const [kind, token] of events) {
    if (kind === 'enter' && SUBJECT_TYPES.test(token.type)) {
      subjects.push({
        end: token.end.offset,
        index: subjects.length,
        start: token.start.offset,
      });
    }
  }
  return {
    model: createCmarkGfmModel(markdown, events, {
      hasStrikethrough: true,
      judgesLabels: false,
      literalReads: readsLiterals ? literalReads.reads : null,
    }),
    subjects,
  };
}

/**
 * The verdicts of the model of `markdown`, a paragraph, on `steps` of edits
 * as a search proposes them: each adds its edits to those accepted, which
 * take it in where the verdict is kept. Each verdict, judged around the
 * edits and from the whole subject.
 */
function judgeSteps(
  syntax: MicromarkExtension[],
  markdown: string,
  steps: number[][],
): {verdict: boolean | null; whole: boolean | null}[] {
  const {model, subjects} = readModel(markdown, syntax);
  // As the search, which adds the edits it accepts to the same set.
  const accepted = new Set<number>();
  return steps.map(step => {
    const proposed = [...new Set(step)].filter(edit => !accepted.has(edit));
    const whole = model.judgeWhole(subjects[0], accepted, proposed);
    const verdict = model.judge(subjects[0], accepted, proposed);
    if (verdict) {
      for (const edit of proposed) {
        accepted.add(edit);
      }
    }
    return {verdict, whole};
  });
}

/** A generator of numbers in [0, 1) from `seed` (mulberry32). */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The characters of the generated corpus.
const ALPHABET = [
  '*',
  '_',
  '~',
  'a',
  '©',
  '😀',
  '.',
  '`',
  '[',
  ']',
  '(',
  ')',
  '"',
  ' ',
];

// Inputs that the design review found the model reading otherwise, which
// each give the output of parse verdicts.
const COUNTEREXAMPLES = [
  '*~*a',
  '*`b`_©_a_©_a__©*a*',
  '*_._©*😀*',
  '*a _b_©*😀*',
  '~a _a_©~😀~',
  '*~*🎉_a_',
  'a*\u0000*a *~*a',
  '>_b\n>_*~*a',
  '[`b`_©_a_©_a__©*]()',
  'a_©~[~~**©~]~**~©]()',
  '[©_a_]\n\n[&#xA9;_a_]: /url',
  '[](u "b~*"*©_a_")',
  '[](u "€_©*"*©_~😀_")',
  '_a_©\udc00_a_',
  // A link's destination and title, and a full reference's label, hold
  // text that is not attention.
  '[x](u*a* "b*c*") ©_a_',
  '[a][b*c*] ©_a_\n\n[b*c*]: u',
  // The innermost label holds the items.
  '[*a ![b*](i) c*](u) ©_d_',
  // An edit that a closer after the window depends on.
  '~a~**~**😀_~~ ~_',
  '.***😀b ~~😀__b_a~',
  '©*a**😀__._😀___',
];

// Labels that a reference makes match a definition, or match none.
const BRACKETED = [
  '[\\[©_a_]\n\n[\\[&#xA9;_a_]: /url',
  '[©_a_\\]]\n\n[&#xA9;_a_\\]]: /url',
  '> [©_a_\n> b]\n>\n> [&#xA9;_a_ b]: /url',
  '[©_a_' + ' '.repeat(1000) + 'b]\n\n[&#xA9;_a_ b]: /url',
  '[x][©_a_]\n\n[&#xA9;_a_]: /url',
  // The second label of a full reference, a resource link of its own,
  // holds the edit; the first decides nothing, however long.
  '[x][©_a_](u)\n\n[&#xA9;_a_]: /url',
  '[' + 'x'.repeat(30) + '][©_a_](u)\n\n[&#xA9;_a_]: /url',
];

/** The generated corpus: `count` short inputs over {@link ALPHABET}. */
function generateCorpus(count: number): string[] {
  const random = createRandom(0x9983);
  const corpus: string[] = [];
  while (corpus.length < count) {
    const size = 3 + Math.floor(random() * 12);
    let markdown = '';
    for (let i = 0; i < size; i++) {
      markdown += ALPHABET[Math.floor(random() * ALPHABET.length)];
    }
    corpus.push(markdown.trim() || 'a');
  }
  return corpus;
}

const CORPUS = [...generateCorpus(500), ...COUNTEREXAMPLES, ...BRACKETED];

describe('the model of the cmark-gfm pass', () => {
  it('parses a long paragraph twice', () => {
    const editor = createModelEditor();
    // The reading and the final check, where parse verdicts take 6n + 1
    // parses (97 here). They repair each copy, as alone.
    const markdown = Array(16).fill(SPLITS).join(' ');
    expect(countParsesWith(editor, markdown)).toBe(2);
    expect(exportWith(editor, markdown)).toBe(
      Array(16).fill(SPLITS_REPAIRED).join(' '),
    );
    const shorter = Array(4).fill(SPLITS).join(' ');
    expect(exportWith(editor, shorter)).toBe(
      exportWith(createModelEditor(false), shorter),
    );
  });

  it('judges as a parse, and exports as with parse verdicts', () => {
    const withModel = createModelEditor();
    const withParses = createModelEditor(false);
    expect(probeCmarkGfmModel(CORPUS, getSyntax(withModel))).toEqual([]);
    for (const markdown of CORPUS) {
      expect(exportWith(withModel, markdown)).toBe(
        exportWith(withParses, markdown),
      );
    }
  });

  it('judges around the edits as from the whole subject', () => {
    const editor = createModelEditor();
    const verdicts = recordVerdicts(() => {
      for (const markdown of CORPUS) {
        exportWith(editor, markdown);
      }
    });
    expect(verdicts.filter(({verdict}) => verdict !== null).length).toBe(
      verdicts.filter(({whole}) => whole !== null).length,
    );
    expect(verdicts.filter(({verdict, whole}) => verdict !== whole)).toEqual(
      [],
    );
    // Some proposals are kept and some are not.
    expect(verdicts.some(({verdict}) => verdict === true)).toBe(true);
    expect(verdicts.some(({verdict}) => verdict === false)).toBe(true);
  });

  it('searches again with parse verdicts when the final check fails', () => {
    const editor = createModelEditor();
    let flipped = 0;
    let parses = 0;
    let out = '';
    // A model that keeps every proposal.
    wrapModels(
      () => {
        parses = countParsesWith(editor, SPLITS);
        out = exportWith(editor, SPLITS);
      },
      model => ({
        ...model,
        judge(subject, accepted, proposed) {
          const verdict = model.judge(subject, accepted, proposed);
          if (verdict === false) {
            flipped++;
          }
          return verdict === null ? null : true;
        },
      }),
    );
    expect(flipped).toBeGreaterThan(0);
    // The reading, the final check, and the six parses of the search with
    // parse verdicts (seven with a reading of its own, which it reuses).
    expect(parses).toBe(2 + 6);
    expect(out).toBe(SPLITS_REPAIRED);
  });

  describe('configuration', () => {
    const mark = createMark();
    const long = Array(200).fill(SPLITS).join(' ');

    it.each<[string, () => LexicalEditor]>([
      ['without GFM strikethrough', () => createModelEditor(true, [])],
      [
        'with a syntax that disables only constructs it does not read',
        () =>
          createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [
              {
                disable: {
                  null: ['autolink', 'codeIndented', 'htmlFlow', 'htmlText'],
                },
              },
            ],
          }),
      ],
    ])('judges with the model %s', (_, create) => {
      const editor = create();
      expect(isModelConfiguration(getSyntax(editor))).toBe(true);
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '©_a_')).toBe('&#xA9;_a_');
      expect(createCmarkGfmModel).toHaveBeenCalledTimes(1);
      // The reading and the final check, however long the paragraph.
      expect(countParsesWith(editor, long)).toBe(2);
    });

    it('reads `~` as text without GFM strikethrough', () => {
      const editor = createModelEditor(true, []);
      const parsing = createModelEditor(false, []);
      // micromark pairs no `~`, and a `*` or `_` beside one reads it as a
      // character: `~*a*~` and `a~_b_~` are emphasis, `~~_a_~~` too.
      for (const markdown of [
        SPLITS,
        '~*a*~©_b_',
        '©~_a_~',
        '*~*a~~©_b_~~',
        '~~_a_~~©',
        'a~_b_~©*c*',
      ]) {
        expect(exportWith(editor, markdown)).toBe(
          exportWith(parsing, markdown),
        );
      }
      // A `*` or `_` run before a `~` reads it as punctuation.
      expect(
        probeCmarkGfmModel(['a**~aba*~b*~_', '*😀a**~'], [strictEmphasis()]),
      ).toEqual([]);
    });

    it.each<[string, () => LexicalEditor]>([
      [
        'with a syntax that disables a construct it reads',
        () =>
          createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [
              {disable: {null: ['codeIndented', 'labelStartLink']}},
            ],
          }),
      ],
      [
        'with a construct at a marker',
        () =>
          createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [{text: {42: mark}}],
          }),
      ],
      [
        'with a construct at the `&` of a reference',
        () =>
          createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [{text: {38: mark}}],
          }),
      ],
    ])('judges by parsing %s', (_, create) => {
      const editor = create();
      expect(isModelConfiguration(getSyntax(editor))).toBe(false);
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '©_a_')).toBe('&#xA9;_a_');
      expect(createCmarkGfmModel).not.toHaveBeenCalled();
    });

    it('judges with the model with the stock GFM extension', () => {
      const editor = createModelEditor();
      expect(isModelConfiguration(getSyntax(editor))).toBe(true);
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '©_a_')).toBe('&#xA9;_a_');
      expect(createCmarkGfmModel).toHaveBeenCalledTimes(1);
      expect(countParsesWith(editor, SPLITS)).toBe(2);
    });
  });

  describe('syntax it does not know', () => {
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
            effects.exit('markSequence');
            return ok;
          }
          return inside;
        };
        return code => {
          effects.enter('markSequence');
          effects.consume(code);
          return inside;
        };
      },
    };
    const long = Array(200).fill(SPLITS).join(' ');
    const twenty = Array(20).fill(SPLITS).join(' ');
    // Exports with the model and with parse verdicts alike, whatever the
    // parses read.
    const expectAsParsing = (
      micromarkExtensions: MicromarkExtension[],
      inputs: string[],
    ) => {
      const {allowance} = CMARK_GFM_PARSE_BUDGET;
      CMARK_GFM_PARSE_BUDGET.allowance = Infinity;
      onTestFinished(() => {
        CMARK_GFM_PARSE_BUDGET.allowance = allowance;
      });
      const config = {micromarkExtensions};
      const editor = createModelEditor(true, [MdastGfmExtension], config);
      const parsing = createModelEditor(false, [MdastGfmExtension], config);
      for (const markdown of inputs) {
        vi.mocked(createCmarkGfmModel).mockClear();
        expect(exportWith(editor, markdown)).toBe(
          exportWith(parsing, markdown),
        );
      }
      return editor;
    };

    describe('records what each attempt read', () => {
      // The offsets of `markdown` that the constructs of `extension` read.
      const readOf = (markdown: string, extension: MicromarkExtension) => {
        const reads = parseRecordingForeignReads(markdown, [
          strictEmphasis(),
          getStrikethroughSyntax(),
          extension,
        ])!;
        return [...reads.isRead]
          .map((isRead, offset) => (isRead ? offset : -1))
          .filter(offset => offset >= 0);
      };
      // A flow construct with a resolver of its own that checks, after its
      // first character, a construct that reads to the end of the document:
      // its span holds what the check read, though it ends with its line.
      const toEnd: Construct = {
        name: 'toEnd',
        tokenize(effects, ok) {
          const inside: State = code => {
            if (code === null) {
              effects.exit('markSequence');
              return ok(code);
            }
            effects.consume(code);
            return inside;
          };
          return code => {
            effects.enter('markSequence');
            return inside(code);
          };
        },
      };
      const checkingAhead = (at: number): Construct => ({
        name: 'checkingAhead',
        resolveAll: (events: Event[]) => events,
        tokenize(effects, ok, nok) {
          const {flow} = this.parser.constructs;
          const line: State = code => {
            if (code === null || code < 0) {
              effects.exit('markSequence');
              return ok(code);
            }
            effects.consume(code);
            return line;
          };
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return effects.check(flow[at]!, line, nok);
          };
        },
      });
      const resolvedOf = (markdown: string, flow: Record<number, Construct>) =>
        parseRecordingForeignReads(markdown, [strictEmphasis(), {flow}])!
          .resolved;

      // At `%` or `$`, the code and the lowercase letters after it.
      const word = (type: 'markSequence' | 'thematicBreak'): Construct => ({
        name: type,
        tokenize(effects, ok) {
          const rest: State = code => {
            if (code !== null && code > 96 && code < 123) {
              effects.consume(code);
              return rest;
            }
            effects.exit(type);
            return ok(code);
          };
          return code => {
            effects.enter(type);
            effects.consume(code);
            return rest;
          };
        },
      });
      // A parse of another document from inside the first, once.
      const parseInside = () => {
        let isInside = false;
        return () => {
          if (!isInside) {
            isInside = true;
            parseRecordingForeignReads('$x', [
              {text: {36: word('thematicBreak')}},
            ]);
            isInside = false;
          }
        };
      };
      const isReadOf = (markdown: string, construct: Construct) =>
        [
          ...parseRecordingForeignReads(markdown, [{text: {37: construct}}])!
            .isRead,
        ].join('');

      it('keeps the records of a parse that another parses inside', () => {
        const inside = parseInside();
        const {tokenize} = word('markSequence');
        const construct: Construct = {
          name: 'parsing',
          tokenize(effects, ok, nok) {
            inside();
            return tokenize.call(this, effects, ok, nok);
          },
        };
        expect(isReadOf('ab %cd ef', construct)).toBe('001111100');
        // And the attempts it is inside of: a check reads `cd` after it.
        const looking: Construct = {
          partial: true,
          tokenize(effects, _ok, nok) {
            const rest: State = code => {
              if (code !== null && code > 96 && code < 123) {
                effects.consume(code);
                return rest;
              }
              return nok(code);
            };
            return code => {
              effects.enter('markSequence');
              effects.consume(code);
              return rest;
            };
          },
        };
        const checking: Construct = {
          name: 'checking',
          tokenize(effects, ok) {
            inside();
            const one: State = code => {
              effects.enter('markSequence');
              effects.consume(code);
              effects.exit('markSequence');
              return ok;
            };
            return code => effects.check(looking, one, one)(code);
          },
        };
        expect(isReadOf('ab %cd ef', checking)).toBe('001111100');
      });

      it('records what a parse inside a resolver reads', () => {
        // Its records are its own, though the resolver around it reads
        // unrecorded: the events that `$` reads hold all of `ab $`.
        const seeing: Construct = {
          name: 'seeing',
          tokenize(effects, ok) {
            const isEvents = this.events.length >= 0;
            return code => {
              effects.enter(isEvents ? 'markSequence' : 'thematicBreak');
              effects.consume(code);
              effects.exit(isEvents ? 'markSequence' : 'thematicBreak');
              return ok;
            };
          },
        };
        let inner = '';
        const resolving: Construct = {
          ...word('markSequence'),
          resolveAll(events) {
            if (!inner) {
              inner = [
                ...parseRecordingForeignReads('ab $x', [{text: {36: seeing}}])!
                  .isRead,
              ].join('');
            }
            return events;
          },
        };
        expect(isReadOf('ab %cd ef', resolving)).toBe('001111100');
        expect(inner).toBe('11111');
      });

      it('records what its check before an attempt reads of the events', () => {
        const construct: Construct = {
          ...word('markSequence'),
          previous() {
            return this.events.length >= 0;
          },
        };
        expect(isReadOf('ab cd %e', construct)).toBe('11111111');
      });

      it.each(['resolve', 'resolveTo'] as const)(
        'gives %s the context its tokenizer is given',
        key => {
          const contexts = new WeakSet<object>();
          const {tokenize} = word('markSequence');
          const construct: Construct = {
            [key]: (events: Event[], context: object) => {
              if (!contexts.has(context)) {
                throw new Error('Not the context of the tokenizer');
              }
              return events;
            },
            name: 'resolving',
            tokenize(effects, ok, nok) {
              contexts.add(this);
              return tokenize.call(this, effects, ok, nok);
            },
          };
          expect(isReadOf('ab %cd', construct)).toBe('001111');
        },
      );

      it('records with the effects of a tokenizer wrapped once', () => {
        // At `%`, the `consume` of its effects, which the records of the
        // literals and of foreign syntax wrap once for all their attempts:
        // both have wrapped it by the first `%`, after a literal.
        const consumes = new Set<unknown>();
        const seeing: Construct = {
          ...word('markSequence'),
          tokenize(effects, ok, nok) {
            consumes.add(effects.consume);
            return word('markSequence').tokenize.call(this, effects, ok, nok);
          },
        };
        const markdown = 'www.w %a www.x %b www.y %c http://z %d';
        const literalReads = createLiteralReads(markdown.length);
        parseRecordingForeignReads(
          markdown,
          [...getSyntax(createModelEditor()), {text: {37: seeing}}],
          recordLiteralReads(literalReads),
        );
        expect(consumes.size).toBe(1);
      });

      it('keeps a read with the innermost attempt until it ends', () => {
        // So that a read costs the same however deep the attempts are.
        const outer = {max: 0};
        const inner = {max: 1};
        const attempts = [outer, inner];
        readInAttempts(attempts, 5);
        expect(attempts).toEqual([{max: 0}, {max: 5}]);
        expect(endAttempt(attempts, inner)).toBe(5);
        expect(attempts).toEqual([{max: 5}]);
        expect(endAttempt(attempts, outer)).toBe(5);
        expect(attempts).toEqual([]);
      });

      it('records what a check inside an attempt with a resolver read past its line', () => {
        expect(
          resolvedOf('$%abc!\n\n©_a_\n\n©_b_', {
            36: checkingAhead(37),
            37: toEnd,
          }),
        ).toEqual([[-1, 18]]);
      });

      it('records what a check read inside an attempt with a resolver inside another attempt', () => {
        const outer: Construct = {
          name: 'outer',
          tokenize(effects, ok, nok) {
            const {flow} = this.parser.constructs;
            return code => {
              effects.enter('markSequence');
              effects.consume(code);
              return effects.attempt(
                flow[37]!,
                next => {
                  effects.exit('markSequence');
                  return ok(next);
                },
                nok,
              );
            };
          },
        };
        expect(
          resolvedOf('$%@abc!\n\n©_a_\n\n©_b_', {
            36: outer,
            37: checkingAhead(64),
            64: toEnd,
          }),
        ).toEqual([[0, 19]]);
      });

      // At `%`, consumes it and the character after it.
      const two: Construct = {
        name: 'two',
        tokenize(effects, ok) {
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return next => {
              effects.consume(next);
              effects.exit('markSequence');
              return ok;
            };
          };
        },
      };

      it('reads the character before it, what it consumes, and the next', () => {
        // `b`, `%`, `c`, and `d`, which it looked at to return.
        expect(readOf('ab%cde', {text: {37: two}})).toEqual([1, 2, 3, 4]);
      });

      it('reads what an attempt inside it consumes', () => {
        // Checks for `%` and the character after it at `!`, then consumes
        // only the `!`.
        const checking: Construct = {
          name: 'checking',
          tokenize(effects, ok, nok) {
            return code => {
              effects.enter('thematicBreakSequence');
              effects.consume(code);
              return effects.check(
                {tokenize: two.tokenize},
                next => {
                  effects.exit('thematicBreakSequence');
                  return ok(next);
                },
                nok,
              );
            };
          },
        };
        expect(readOf('a!%bcd', {text: {33: checking}})).toEqual([
          0, 1, 2, 3, 4,
        ]);
      });

      it('reads the content before it where it reads the events', () => {
        const peeking: Construct = {
          name: 'peeking',
          tokenize(effects, ok) {
            const hasEvents = this.events.length > 0;
            return code => {
              effects.enter(hasEvents ? 'markSequence' : 'thematicBreak');
              effects.consume(code);
              effects.exit(hasEvents ? 'markSequence' : 'thematicBreak');
              return ok;
            };
          },
        };
        expect(readOf('ab cd%e', {text: {37: peeking}})).toEqual([
          0, 1, 2, 3, 4, 5, 6,
        ]);
        // At the start of a paragraph, with no events yet.
        expect(readOf('%e', {text: {37: peeking}})).toEqual([0, 1]);
      });

      it.each(['sliceSerialize', 'sliceStream'] as const)(
        'reads what it serializes (%s)',
        method => {
          // `#` leaves where it is in the parser, and `%` serializes from there
          // to itself, without the events.
          const parser: {hash?: Point} = {};
          const hash: Construct = {
            name: 'hash',
            tokenize(effects, ok) {
              parser.hash = this.now();
              return code => {
                effects.enter('markSequence');
                effects.consume(code);
                effects.exit('markSequence');
                return ok;
              };
            },
          };
          const serializing: Construct = {
            name: 'serializing',
            tokenize(effects, ok) {
              const text = parser.hash
                ? this[method]({end: this.now(), start: parser.hash}).length
                : 0;
              return code => {
                effects.enter(text ? 'markSequence' : 'thematicBreak');
                effects.consume(code);
                effects.exit(text ? 'markSequence' : 'thematicBreak');
                return ok;
              };
            },
          };
          // `a#b` for the `#`, `bcd` for the slice, `d%e` for the `%`.
          expect(
            readOf('a#bcd%e', {text: {35: hash, 37: serializing}}),
          ).toEqual([0, 1, 2, 3, 4, 5, 6]);
        },
      );

      it('reads the character before it where its check lets no attempt start', () => {
        const never: Construct = {
          name: 'never',
          previous: () => false,
          tokenize: (_effects, _ok, nok) => nok,
        };
        expect(readOf('ab%c', {text: {37: never}})).toEqual([1, 2]);
      });
    });

    it('judges with the model where none of its constructs read an edit', () => {
      const editor = expectAsParsing(
        [{text: {36: dollar}}],
        [`$a$${SPLITS}`, `${SPLITS} $`, '$©$_a_', '$a ©_a_', '©_a_ $b$ ©_c_'],
      );
      expect(createCmarkGfmModel).toHaveBeenCalled();
      // The reading, the records of the syntax and the final check, however
      // long the paragraph.
      expect(countParsesWith(editor, long)).toBe(3);
    });

    // An odd number of references on a line that says `REVIEW` makes it a
    // thematic break; no line of the drift probe does.
    const oddReferences: Construct = {
      name: 'oddReferences',
      tokenize(effects, ok, nok) {
        let line = '';
        const inside: State = code => {
          if (code === null || code < 0) {
            if (
              !line.includes('REVIEW') ||
              (line.match(/&#x/g) || []).length % 2 === 0
            ) {
              return nok(code);
            }
            effects.exit('thematicBreak');
            return ok(code);
          }
          line += String.fromCharCode(code);
          effects.consume(code);
          return inside;
        };
        return code => {
          effects.enter('thematicBreak');
          return inside(code);
        };
      },
    };
    // A tab, then a backslash, as data.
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
    // At `%` that starts a line, the backslash after it as data and the
    // rest of the line as the text of a paragraph.
    const flowPrefix: Construct = {
      name: 'flowPrefix',
      tokenize(effects, ok, nok) {
        const rest: State = code => {
          if (code === null || code < 0) {
            effects.exit('chunkText');
            effects.exit('paragraph');
            return ok(code);
          }
          effects.consume(code);
          return rest;
        };
        const backslash: State = code => {
          if (code !== 92) {
            return nok(code);
          }
          effects.enter('paragraph');
          effects.enter('data');
          effects.consume(code);
          effects.exit('data');
          effects.enter('chunkText', {contentType: 'text'});
          return rest;
        };
        return code => {
          effects.enter('markSequence');
          effects.consume(code);
          effects.exit('markSequence');
          return backslash;
        };
      },
    };
    // At `%`, a token of one type after a reference in the content, and of
    // another before one.
    const afterReference: Construct = {
      name: 'afterReference',
      tokenize(effects, ok) {
        const type = this.events.some(
          ([, token]) => token.type === 'characterReference',
        )
          ? 'markSequence'
          : 'thematicBreakSequence';
        return code => {
          effects.enter(type);
          effects.consume(code);
          effects.exit(type);
          return ok;
        };
      },
    };
    // At `%` that does not follow a `;`.
    const notAfterSemicolon: Construct = {
      name: 'notAfterSemicolon',
      previous: code => code !== 59,
      tokenize(effects, ok) {
        return code => {
          effects.enter('markSequence');
          effects.consume(code);
          effects.exit('markSequence');
          return ok;
        };
      },
    };

    it.each<[string, MicromarkExtension, string[]]>([
      [
        'consumed (a line)',
        {flow: {null: oddReferences}},
        [`REVIEW ${SPLITS} ${SPLITS}`, `REVIEW ©_a_ ${SPLITS}`],
      ],
      ['started at (a tab)', {text: {[-2]: tabBackslash}}, ['x\t\\©_a_']],
      [
        'consumed outside the text (a backslash)',
        {flow: {37: flowPrefix}},
        ['%\\©_a_', `%\\©_a_ ${SPLITS}`],
      ],
      [
        'read as events before it',
        {text: {37: afterReference}},
        ['z ©_a_ z % tail', `${SPLITS} % ${SPLITS}`],
      ],
      [
        'read as the character before it',
        {text: {37: notAfterSemicolon}},
        ['x_a_©% tail', `${SPLITS}©% x_a_©%`],
      ],
    ])(
      'judges by parsing an edit that a construct %s',
      (_, extension, inputs) => {
        expectAsParsing([extension], inputs);
        expect(createCmarkGfmModel).toHaveBeenCalled();
      },
    );

    it('judges by parsing once it accepts an edit that a construct read', () => {
      // Tried at `©` and failing there: the reference in its place is
      // judged by a parse and kept. What the construct reads with that edit
      // is not recorded, so every later verdict of the paragraph parses too.
      const peek: Construct = {
        name: 'peek',
        tokenize: (_effects, _ok, nok) => nok,
      };
      const markdown = `©_a_ ${twenty}`;
      const editor = expectAsParsing([{text: {169: peek}}], [markdown]);
      expect(countParsesWith(editor, markdown)).toBe(122);
      expect(countParsesWith(editor, `x ${twenty}`)).toBe(3);
    });

    it.each(['resolveAll', 'resolveTo'] as const)(
      'judges by parsing in a subject where a construct with a resolver ran (%s)',
      resolver => {
        // The mark resolves all of the content it is in.
        const editor = expectAsParsing(
          [{text: {61: createMark(resolver)}}],
          [`==${SPLITS}`, `${SPLITS}==`],
        );
        expect(countParsesWith(editor, `==${twenty}`)).toBeGreaterThan(3);
        expect(countParsesWith(editor, twenty)).toBe(3);
        // An attempt that fails at the end resolves nothing.
        expect(countParsesWith(editor, `${twenty} =`)).toBe(3);
      },
    );

    it('reads with a construct as micromark does where it inherits what it holds', () => {
      // `[[…]]`, after the stock constructs at `[` as its prototype says: a
      // copy that drops `add` reads `[[x]]` first, and judges otherwise.
      const wiki: Construct = {
        name: 'wiki',
        tokenize(effects, ok, nok) {
          let ends = 0;
          const inside: State = code => {
            if (code === null || code < -2) {
              return nok(code);
            }
            effects.consume(code);
            ends = code === 93 ? ends + 1 : 0;
            if (ends === 2) {
              effects.exit('markSequence');
              return ok;
            }
            return inside;
          };
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return next => {
              if (next !== 91) {
                return nok(next);
              }
              effects.consume(next);
              return inside;
            };
          };
        },
      };
      const editor = createModelEditor(true, [MdastGfmExtension], {
        micromarkExtensions: [
          {text: {91: Object.create({...wiki, add: 'after'}) as Construct}},
        ],
      });
      expect(exportWith(editor, '[[x]] ©_a_')).toBe('[[x]] &#xA9;_a_');
      expect(
        inheriting(Object.create({add: 'after', name: 'a'}), {name: 'b'}),
      ).toMatchObject({add: 'after', name: 'b'});
    });

    describe('reads with syntax of your own as micromark does', () => {
      // At `%`, consumes it.
      const percent = (): Construct => ({
        name: 'percent',
        tokenize(effects, ok) {
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            effects.exit('markSequence');
            return ok;
          };
        },
      });
      // Consumes one character, and throws where the definitions are not
      // as micromark has them.
      const checkingDefinitions = (): Construct => ({
        ...percent(),
        tokenize(effects, ok, nok) {
          if (
            Object.prototype.hasOwnProperty.call(
              this.parser.defined,
              'includes',
            )
          ) {
            throw new Error('Not the definitions as micromark has them');
          }
          return percent().tokenize.call(this, effects, ok, nok);
        },
      });
      const exportBeside = (construct: Construct) =>
        exportWith(
          createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [{text: {37: construct}}],
          }),
          '% ©_a_',
        );

      it('where the construct is frozen, or its tokenizer a getter', () => {
        expect(exportBeside(Object.freeze(percent()))).toBe('% &#xA9;_a_');
        const {tokenize} = percent();
        expect(
          exportBeside(
            Object.defineProperty({name: 'percent'}, 'tokenize', {
              get: () => tokenize,
            }) as Construct,
          ),
        ).toBe('% &#xA9;_a_');
      });

      it('where its tokenizer and its resolver are given the same context', () => {
        const contexts = new WeakSet<object>();
        const construct: Construct = {
          ...percent(),
          resolveAll(events, context) {
            if (!contexts.has(context)) {
              throw new Error('Not the context of the tokenizer');
            }
            return events;
          },
          tokenize(effects, ok, nok) {
            contexts.add(this);
            return percent().tokenize.call(this, effects, ok, nok);
          },
        };
        expect(exportBeside(construct)).toBe('% &#xA9;_a_');
      });

      it('where it inherits the stock end of a label', () => {
        // Which the records of the labels wrap, as they wrap the stock one.
        const editor = createModelEditor(true, [MdastGfmExtension], {
          micromarkExtensions: [{text: {93: Object.create(labelEnd)}}],
        });
        expect(exportWith(editor, '[a](b) ©_a_')).toBe('[a](b) &#xA9;_a_');
        expect(exportWith(editor, '[a] ©_a_\n\n[a]: /u')).toBe(
          '[a] &#xA9;_a_\n\n[a]: /u',
        );
      });

      // Each checks what micromark gives it against what the records of
      // its reads may give in its place, and throws, or reads `%` otherwise,
      // where they differ: the records are then left out.
      it.each([
        'the context in its events',
        'one slice function',
        'a slice fixed on its context',
        "its construct among the parser's",
        'its construct as a property of its context',
        'its construct to its resolver',
        'its construct to its resolver at the end',
        'the context in its events, reading otherwise',
      ])('where it sees %s', check => {
        const construct: Construct = {
          ...percent(),
          tokenize(effects, ok) {
            const {sliceSerialize, text} = {
              sliceSerialize: this.sliceSerialize,
              text: this.parser.constructs.text,
            };
            if (check === 'one slice function') {
              if (sliceSerialize !== this.sliceSerialize) {
                throw new Error(check);
              }
            } else if (check === 'a slice fixed on its context') {
              Object.defineProperty(this, 'sliceSerialize', {
                configurable: false,
                value: sliceSerialize,
                writable: false,
              });
            } else if (check === "its construct among the parser's") {
              if (![text[37]].flat().includes(this.currentConstruct!)) {
                throw new Error(check);
              }
            } else if (check === 'its construct as a property of its context') {
              const own = Object.getOwnPropertyDescriptor(
                this,
                'currentConstruct',
              );
              if (own && own.value !== this.currentConstruct) {
                throw new Error(check);
              }
            }
            return code => {
              effects.enter('markSequence');
              const isSame = this.events[this.events.length - 1][2] === this;
              if (check === 'the context in its events' && !isSame) {
                throw new Error(check);
              }
              effects.consume(code);
              effects.exit('markSequence');
              if (check === 'a slice fixed on its context') {
                this.sliceSerialize(this.events[this.events.length - 1][1]);
              }
              // A thematic break where it sees another context.
              return check === 'the context in its events, reading otherwise' &&
                !isSame
                ? (next: Code) => {
                    effects.enter('thematicBreak');
                    effects.consume(next);
                    effects.exit('thematicBreak');
                    return ok;
                  }
                : ok;
            };
          },
        };
        if (check === 'its construct to its resolver') {
          construct.resolve = function (this: unknown, events) {
            if (this !== construct) {
              throw new Error(check);
            }
            return events;
          };
        } else if (check === 'its construct to its resolver at the end') {
          construct.resolveTo = function (this: unknown, events) {
            if (this !== construct) {
              throw new Error(check);
            }
            return events;
          };
        }
        expect(exportBeside(construct)).toBe('% &#xA9;_a_');
        // Without the records, or where the construct resolved, a parse
        // judges every repair: 14 parses, against 3 with them.
        const editor = createModelEditor(true, [MdastGfmExtension], {
          micromarkExtensions: [{text: {37: construct}}],
        });
        expect(countParsesWith(editor, `% ${SPLITS} ${SPLITS}`)).toBe(
          check === 'its construct to its resolver' ? 3 : 14,
        );
      });

      it.each([
        ['one construct with a resolver at two codes', true],
        ['two constructs that share a resolver', false],
      ])('where it has %s', (_name, isOne) => {
        // micromark runs a resolver once; twice, it throws.
        const resolvedTokens = new WeakSet<object>();
        const resolveAll = (events: Event[]) => {
          for (const [kind, token] of events) {
            if (kind === 'enter' && token.type === 'markSequence') {
              if (resolvedTokens.has(token)) {
                throw new Error('Resolved twice');
              }
              resolvedTokens.add(token);
            }
          }
          return events;
        };
        const construct: Construct = {...percent(), resolveAll};
        const editor = createModelEditor(true, [MdastGfmExtension], {
          micromarkExtensions: [
            {
              text: {
                36: construct,
                37: isOne ? construct : {...percent(), resolveAll},
              },
            },
          ],
        });
        // The records hold: the second paragraph is the model's.
        const markdown = `$ %\n\n${SPLITS} ${SPLITS}`;
        expect(exportWith(editor, markdown)).toBe(
          `$ %\n\n${SPLITS_REPAIRED} ${SPLITS_REPAIRED}`,
        );
        expect(countParsesWith(editor, markdown)).toBe(3);
      });

      // Each checks what micromark gives it against what the records of the
      // labels and literals may give in its place, and throws, or reads `%`
      // otherwise, where they differ: the reading is micromark's, and the
      // records are left out.
      it.each([
        ['a slice fixed on its context, before a label', 37, '% [a](b) ©_a_'],
        ['itself as a literal under way', 37, '% ©_a_'],
        ['itself as the end of a label under way', 93, '% [a](b) ©_a_'],
        ["the stock end of a label among the parser's", 37, '% ©_a_'],
        ['the definitions as micromark has them', 37, '% ©_a_'],
        ['the definitions, reading otherwise', 37, '% ©_a_'],
      ])('where it sees %s', (check, code, markdown) => {
        const construct: Construct = {
          name:
            check === 'itself as a literal under way'
              ? 'wwwAutolink'
              : check === 'itself as the end of a label under way'
                ? 'labelEnd'
                : 'percent',
          tokenize(effects, ok) {
            const {constructs, defined} = this.parser;
            const ownIncludes = Object.prototype.hasOwnProperty.call(
              defined,
              'includes',
            );
            if (check === 'a slice fixed on its context, before a label') {
              Object.defineProperty(this, 'sliceSerialize', {
                configurable: false,
                value: this.sliceSerialize,
                writable: false,
              });
            } else if (
              check.startsWith('itself') &&
              this.currentConstruct !== construct
            ) {
              throw new Error(check);
            } else if (
              check === "the stock end of a label among the parser's" &&
              ![constructs.text[93]].flat().includes(labelEnd)
            ) {
              throw new Error(check);
            } else if (
              check === 'the definitions as micromark has them' &&
              ownIncludes
            ) {
              throw new Error(check);
            }
            const type =
              check === 'the definitions, reading otherwise' && ownIncludes
                ? 'thematicBreak'
                : 'markSequence';
            return next => {
              effects.enter(type);
              effects.consume(next);
              effects.exit(type);
              return ok;
            };
          },
        };
        const expected = markdown.replace('©', '&#xA9;');
        const editor = createModelEditor(true, [MdastGfmExtension], {
          micromarkExtensions: [{text: {[code]: construct}}],
        });
        expect(exportWith(editor, markdown)).toBe(expected);
      });

      it.each<[string, MicromarkExtension, string, string]>([
        ['at `&`', {text: {38: checkingDefinitions()}}, '& ©_a_', '& ©_a_'],
        [
          'at `*`',
          {text: {42: checkingDefinitions()}},
          'x * ©_a_',
          'x * &#xA9;_a_',
        ],
        ['at `_`', {text: {95: checkingDefinitions()}}, 'x _ ©_a_', 'x _ ©_a_'],
        [
          'beside a disable the model does not allow',
          {disable: {null: ['codeText']}, text: {37: checkingDefinitions()}},
          '% ©_a_',
          '% &#xA9;_a_',
        ],
      ])(
        'where it turns the model off %s and sees the definitions',
        (_name, extension, markdown, expected) => {
          // Nothing records what the reading looks up then.
          const editor = createModelEditor(true, [MdastGfmExtension], {
            micromarkExtensions: [extension],
          });
          expect(exportWith(editor, markdown)).toBe(expected);
        },
      );

      it('records nothing beside syntax that turns the model off', () => {
        // Foreign syntax at `%` takes no parse of its own then: parses judge
        // every proposal, as with the syntax at `&` alone.
        const countWith = (extensions: MicromarkExtension[]) =>
          countParsesWith(
            createModelEditor(true, [MdastGfmExtension], {
              micromarkExtensions: extensions,
            }),
            `% ${SPLITS}`,
          );
        const off = {text: {38: percent()}};
        expect(countWith([off, {text: {37: percent()}}])).toBe(
          countWith([off]),
        );
      });

      // The syntax that lexical marked for the literals, which it shares.
      const getLiteralSyntax = () => {
        const [, config] = MdastAutolinkLiteralExtension.dependencies!.find(
          dependency =>
            Array.isArray(dependency) &&
            'micromarkExtensions' in (dependency[1] as object),
        ) as [unknown, {micromarkExtensions: MicromarkExtension[]}];
        return config.micromarkExtensions[0];
      };

      it('where it takes the place of a construct in the syntax lexical has for the literals', () => {
        // The list at `w` holds it, as an element of the list lexical marked.
        const {text} = getLiteralSyntax();
        const list = text![119] as Construct[];
        const [first] = list;
        onTestFinished(() => {
          list[0] = first;
        });
        list[0] = checkingDefinitions();
        expect(exportWith(createModelEditor(), 'w ©_a_')).toBe('w &#xA9;_a_');
      });

      it('where it copies the syntax lexical has for the literals', () => {
        // With its marks, but not as lexical marked it.
        const syntax = getLiteralSyntax();
        const copy = Object.create(
          Object.getPrototypeOf(syntax),
          Object.getOwnPropertyDescriptors(syntax),
        ) as MicromarkExtension;
        expect(
          exportWith(
            createModelEditor(true, [MdastGfmExtension], {
              micromarkExtensions: [copy],
            }),
            '©_a_',
          ),
        ).toBe('&#xA9;_a_');
      });

      it('keeps the syntax lexical marked where a hook of it is empty', () => {
        // micromark reads no construct from an empty hook.
        const syntax = getSyntax(createModelEditor()).find(
          extension => extension.text && extension.text[119],
        )!;
        expect(isKnownSyntax([syntax])).toBe(true);
        const had = 'flow' in syntax;
        onTestFinished(() => {
          if (!had) {
            Reflect.deleteProperty(syntax, 'flow');
          }
        });
        if (!had) {
          syntax.flow = undefined;
        }
        expect(isKnownSyntax([syntax])).toBe(true);
      });

      it.each([
        ['the literals', MdastAutolinkLiteralExtension, '% ©_a_'],
        ['task list items', MdastTaskListExtension, '% ©_a_'],
        ['tables', MdastTableExtension, '%\n\n©_a_'],
        ['strikethrough', MdastStrikethroughExtension, '~ ©_a_'],
      ])(
        'where it is put into the syntax lexical has for %s',
        (name, extension, markdown) => {
          // That syntax is the one lexical marked, but holds a construct of
          // yours now, which throws where the reading records anything.
          const [, config] = extension.dependencies!.find(
            dependency =>
              Array.isArray(dependency) &&
              'micromarkExtensions' in (dependency[1] as object),
          ) as [unknown, {micromarkExtensions: MicromarkExtension[]}];
          const syntax = config.micromarkExtensions[0];
          const hooks: Record<string, unknown> = {...syntax};
          onTestFinished(() => {
            for (const hook of ['flow', 'insideSpan', 'text']) {
              if (hook in hooks) {
                Reflect.set(syntax, hook, hooks[hook]);
              } else {
                Reflect.deleteProperty(syntax, hook);
              }
            }
          });
          const construct = checkingDefinitions();
          if (name === 'strikethrough') {
            Object.assign(syntax, {
              insideSpan: {null: [construct]},
              text: {126: construct},
            });
          } else if (name === 'tables') {
            syntax.flow = {37: construct};
          } else {
            syntax.text = {...syntax.text, 37: construct};
          }
          expect(
            exportWith(
              createModelEditor(true, [MdastGfmExtension], {
                micromarkExtensions: [syntax],
              }),
              markdown,
            ),
          ).toBe(markdown.replace('©', '&#xA9;'));
        },
      );

      it('where its context gives it as the construct under way', () => {
        const construct: Construct = {
          ...percent(),
          tokenize(effects, ok, nok) {
            if (this.currentConstruct !== construct) {
              throw new Error('Not the construct under way');
            }
            return percent().tokenize.call(this, effects, ok, nok);
          },
        };
        expect(exportBeside(construct)).toBe('% &#xA9;_a_');
      });

      it('where it exports another document as it reads', () => {
        // Which parses with records of its own inside the first.
        const nested = createModelEditor(true, [MdastGfmExtension], {
          micromarkExtensions: [{text: {36: percent()}}],
        });
        const construct: Construct = {
          ...percent(),
          tokenize(effects, ok, nok) {
            expect(exportWith(nested, '$ ©_a_')).toBe('$ &#xA9;_a_');
            return percent().tokenize.call(this, effects, ok, nok);
          },
        };
        expect(exportBeside(construct)).toBe('% &#xA9;_a_');
      });
    });

    it('judges by parsing once the first batch accepts an edit that a construct read', () => {
      // `#` and the letters and digits after it, which reads the character
      // before it: the `©` before `#` is kept by a parse in the first batch.
      const hashtag: Construct = {
        name: 'hashtag',
        tokenize(effects, ok, nok) {
          let size = 0;
          const rest: State = code => {
            if (code !== null && /[\dA-Za-z]/.test(String.fromCharCode(code))) {
              size++;
              effects.consume(code);
              return rest;
            }
            if (size === 0) {
              return nok(code);
            }
            effects.exit('markSequence');
            return ok(code);
          };
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return rest;
          };
        },
      };
      const markdown = '©*©_a_©_*©#';
      const editor = expectAsParsing([{text: {35: hashtag}}], [markdown]);
      expect(countParsesWith(editor, markdown)).toBe(5);
    });

    it('judges with the model again once a search starts over without the edit that a construct read', () => {
      // `%`, then ASCII but whitespace, to the next `%`.
      const ascii: Construct = {
        name: 'ascii',
        tokenize(effects, ok, nok) {
          const rest: State = code => {
            if (code === 37) {
              effects.consume(code);
              effects.exit('markSequence');
              return ok;
            }
            if (code === null || code <= 32 || code > 126) {
              return nok(code);
            }
            effects.consume(code);
            return rest;
          };
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return rest;
          };
        },
      };
      const markdown = '#ab%*_~~€_b_€_#*b*€ ©%©__a__©*a*#©';
      const editor = expectAsParsing([{text: {37: ascii}}], [markdown]);
      expect(countParsesWith(editor, markdown)).toBe(5);
    });
  });

  describe('parse budget', () => {
    // A budget of `allowance` characters for each export and `perLength`
    // times the length of each document searched.
    const setBudget = (allowance: number, perLength = 0) => {
      const saved = {...CMARK_GFM_PARSE_BUDGET};
      onTestFinished(() => {
        Object.assign(CMARK_GFM_PARSE_BUDGET, saved);
      });
      Object.assign(CMARK_GFM_PARSE_BUDGET, {allowance, perLength});
    };
    const twenty = Array(20).fill(SPLITS).join(' ');
    const count = (markdown: string) => markdown.split('&#x').length - 1;

    it('stops parsing for verdicts once spent, and keeps what it found', () => {
      const editor = createModelEditor(false);
      expect(count(exportWith(editor, twenty))).toBe(20);
      // The first twelve verdicts read 9,435 characters, the edits in them
      // too, and the first seven split the batch down to one reference.
      setBudget(9435);
      // The reading, twelve verdicts, and the final check.
      expect(countParsesWith(editor, twenty)).toBe(14);
      const bounded = exportWith(editor, twenty);
      expect(count(bounded)).toBe(2);
      expect(bounded.replaceAll('&#x20AC;', '€')).toBe(twenty);
      setBudget(9434);
      expect(countParsesWith(editor, twenty)).toBe(13);
      // Once a parse does not fit, none does: the sixth, of 731 characters,
      // leaves the seventh, of 726, out too.
      setBudget(5016);
      expect(countParsesWith(editor, twenty)).toBe(6);
    });

    it('grows by its share for each document', () => {
      const editor = createModelEditor(false);
      setBudget(0);
      // The reading alone: no verdict parses, and so no references.
      expect(countParsesWith(editor, twenty)).toBe(1);
      // Three times the length reads two verdicts, of 959 characters each.
      setBudget(0, 3);
      expect(countParsesWith(editor, twenty)).toBe(3);
    });

    // At `%`, reads the rest of its line and fails: a parse judges every
    // edit there.
    const readsLine: Construct = {
      name: 'readsLine',
      tokenize(effects, _ok, nok) {
        const rest: State = code => {
          if (code === null || code < -2) {
            return nok(code);
          }
          effects.consume(code);
          return rest;
        };
        return code => {
          effects.enter('markSequence');
          return rest(code);
        };
      },
    };
    const readingLines = () =>
      createModelEditor(true, [MdastGfmExtension], {
        micromarkExtensions: [{text: {37: readsLine}}],
      });

    it('goes on with model verdicts once spent', () => {
      // Each proposal after the `%` parses; the paragraph after it is the
      // model's to judge.
      const editor = readingLines();
      const markdown = `%${twenty}\n\n${twenty}`;
      setBudget(2 * markdown.length);
      const [read, after] = exportWith(editor, markdown).split('\n\n');
      expect(count(read)).toBeLessThan(20);
      expect(count(after)).toBe(20);
    });

    it('shares what is left with the search again', () => {
      // The edit after the `%` takes a verdict parse; then a model that
      // keeps every proposal fails the final check, and the search again
      // with parse verdicts has too little left for one.
      const editor = readingLines();
      const markdown = `%©_a_\n\n${SPLITS}`;
      setBudget(1.5 * markdown.length);
      let parses = 0;
      wrapModels(
        () => {
          parses = countParsesWith(editor, markdown);
        },
        model => ({
          ...model,
          judge: (subject, accepted, proposed) =>
            model.judge(subject, accepted, proposed) === null ? null : true,
        }),
      );
      // The reading, the records of the syntax, and the verdict, whose
      // reading the final check takes.
      expect(parses).toBe(3);
    });

    it('is one for every table of an export', () => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [
            MdastGfmExtension,
            configExtension(MdastExtension, {
              exportRules: [
                {
                  // A table with a cell that cmark-gfm needs a reference in.
                  $export: () => ({
                    align: [null],
                    children: [['x'], [SPLITS]].map(([value]) => ({
                      children: [
                        {children: [{type: 'html', value}], type: 'tableCell'},
                      ],
                      type: 'tableRow',
                    })),
                    type: 'table',
                  }),
                  type: ParagraphNode,
                },
              ],
            }),
          ],
          name: '[root]',
        }),
      );
      onTestFinished(() => editor.dispose());
      vi.mocked(isModelConfiguration).mockReturnValueOnce(false);
      const exportTables = () => {
        editor.update(
          () =>
            $getRoot()
              .clear()
              .append(...Array.from({length: 3}, () => $createParagraphNode())),
          {discrete: true},
        );
        vi.mocked(parseEvents).mockClear();
        const out = editor.read('latest', () => $convertToMarkdownString());
        const verdicts = vi
          .mocked(parseEvents)
          .mock.calls.filter(([text]) => text.includes('&#x'));
        return {
          cellVerdicts: verdicts.filter(([text]) => text.startsWith('a x'))
            .length,
          out,
          verdicts: verdicts.length,
        };
      };
      expect(count(exportTables().out)).toBe(3);
      // Enough for three verdict parses of the cells of a table, in all:
      // the first table takes them.
      setBudget(160);
      expect(exportTables().verdicts).toBe(3);
      // Each table's cells take their share too, before the document's.
      setBudget(0, 4);
      expect(exportTables().cellVerdicts).toBeGreaterThan(0);
    });
  });

  describe('counterexamples', () => {
    it.each(COUNTEREXAMPLES)('exports %j as with parse verdicts', markdown => {
      const withModel = createModelEditor();
      expect(probeCmarkGfmModel([markdown], getSyntax(withModel))).toEqual([]);
      expect(exportWith(withModel, markdown)).toBe(
        exportWith(createModelEditor(false), markdown),
      );
    });

    it.each(BRACKETED)(
      'judges an edit that makes a label match otherwise as changing the reading: %j',
      markdown => {
        const editor = createModelEditor();
        // The reading alone: the brackets read otherwise, without a parse.
        expect(countParsesWith(editor, markdown)).toBe(1);
        expect(exportWith(editor, markdown)).toBe(
          exportWith(createModelEditor(false), markdown),
        );
      },
    );

    it('judges an edit in brackets with the model where no label changes what it matches', () => {
      const editor = createModelEditor();
      const parsing = createModelEditor(false);
      for (const markdown of [
        // A resource link, whose label micromark matches but does not use:
        // a parse judges it, and keeps it.
        '[©_a_](u)\n\n[©_a_]: /unused',
        '[©_a_]\n\n[x]: /url',
        '[©_a_][x]\n\n[x]: /url',
        '[©_a_](u)\n\n[x]: /url',
        `[${SPLITS}]\n\n[x]: /url`,
        // Letters whose case micromark folds through the lower case: `İ`
        // and `ϴ` (see `normalizeIdentifier`), beside a definition at
        // least as long, so that the label is read.
        `[İ ${SPLITS}]\n\n[${'x'.repeat(40)}]: /url`,
        `[ϴ ${SPLITS}]\n\n[${'x'.repeat(40)}]: /url`,
        // Whitespace at either end, which the identifier drops.
        `[ ${SPLITS}]\n\n[${'x'.repeat(40)}]: /url`,
        `[${SPLITS}\t]\n\n[${'x'.repeat(40)}]: /url`,
      ]) {
        expect(countParsesWith(editor, markdown)).toBeLessThanOrEqual(2);
        expect(exportWith(editor, markdown)).toBe(
          exportWith(parsing, markdown),
        );
      }
      // However long the label: one longer than every definition matches
      // none.
      expect(
        countParsesWith(
          editor,
          `[${Array(200).fill(SPLITS).join(' ')}]\n\n[x]: /url`,
        ),
      ).toBe(2);
    });

    it('judges each edit in brackets without a parse where a label decides nothing new', () => {
      // A full reference's second label decides the first brackets, which
      // the `©` makes match a definition of their own; the `€` makes the
      // second brackets a shortcut link.
      const {allowance} = CMARK_GFM_PARSE_BUDGET;
      CMARK_GFM_PARSE_BUDGET.allowance = Infinity;
      onTestFinished(() => {
        CMARK_GFM_PARSE_BUDGET.allowance = allowance;
      });
      const markdown =
        '[©_a_][x] [€_a_] '.repeat(32) +
        '\n\n[&#xA9;_a_]: /other\n[x]: /url\n[&#x20AC;_a_]: /reject';
      const editor = createModelEditor();
      expect(exportWith(editor, markdown)).toBe(
        exportWith(createModelEditor(false), markdown),
      );
      expect(countParsesWith(editor, markdown)).toBe(2);
    });

    it('reads a label with the edits it accepted', () => {
      // Each reference alone matches no definition, both together one.
      const {allowance} = CMARK_GFM_PARSE_BUDGET;
      CMARK_GFM_PARSE_BUDGET.allowance = Infinity;
      onTestFinished(() => {
        CMARK_GFM_PARSE_BUDGET.allowance = allowance;
      });
      const markdown = '[©_a_ ©_b_]\n\n[&#xA9;_a_ &#xA9;_b_]: /url';
      const editor = createModelEditor();
      const out = exportWith(editor, markdown);
      expect(out).toBe(exportWith(createModelEditor(false), markdown));
      // The second reads otherwise with the first, without a parse.
      expect(out).toBe('[&#xA9;_a_ ©_b_]\n\n[&#xA9;_a_ &#xA9;_b_]: /url');
      expect(countParsesWith(editor, markdown)).toBe(2);
    });

    it('checks that what follows a `]` tells what micromark made of it', () => {
      const label = {end: 5, isDefined: false, start: 1, text: '©_a_'};
      const markdown = '[©_a_]';
      // A shortcut whose label is defined nowhere makes no link.
      expect(
        checkLabelEnd(
          markdown,
          {isOk: false, label, reference: null},
          new Set(),
        ).pieces,
      ).not.toBe(null);
      expect(
        checkLabelEnd(markdown, {isOk: true, label, reference: null}, new Set())
          .pieces,
      ).toBe(null);
    });

    it('reads a label from its source, and what follows its `]`', () => {
      const syntax = getSyntax(createModelEditor());
      const read = (markdown: string) => {
        const labels = createLabelLookups();
        parseEvents(markdown, syntax, recordLabelLookups(labels));
        return labels.ends.map(end => {
          const checked = checkLabelEnd(markdown, end, new Set());
          return {
            after: checked.after,
            isReadable: checked.pieces !== null,
            pieces: readPieces(markdown, end.label),
          };
        });
      };
      // A container's prefix before each later line.
      expect(read('> [a\n> b]\n\n[x]: /u')[0].pieces).toEqual([
        {offset: 3, text: 'A'},
        {offset: -1, text: ' '},
        {offset: 7, text: 'B'},
      ]);
      // A tab after the prefix, which micromark reads as spaces: the text
      // is not the end of its line.
      expect(read('> [a\n>\tb]\n\n[x]: /u')[0].pieces).toBe(null);
      // A collapsed reference matches the label; a `[` that makes no full
      // reference, no link.
      expect(read('[a][]\n\n[x]: /u')[0].after).toBe('label');
      expect(read('[a][b\n\n[x]: /u')[0].after).toBe('none');
      // Which makes no link with the label defined either.
      expect(read('[a][b\n\n[a]: /u')[0]).toMatchObject({
        after: 'none',
        isReadable: true,
      });
      // A carriage return, which the identifier collapses with the other
      // whitespace.
      expect(read('[a\rb]\n\n[x]: /u')[0].pieces).toEqual([
        {offset: 1, text: 'A'},
        {offset: -1, text: ' '},
        {offset: 3, text: 'B'},
      ]);
      // A character outside the Basic Multilingual Plane is one piece.
      expect(read('[😀b]\n\n[x]: /u')[0].pieces).toEqual([
        {offset: 1, text: '😀'},
        {offset: 3, text: 'B'},
      ]);
      // A label on one line that is not its source.
      expect(
        readPieces('[ab]', {end: 3, isDefined: false, start: 1, text: 'ax'}),
      ).toBe(null);
    });

    it('judges with the model a label that an edit makes as long as a definition', () => {
      // The label is shorter than the definition before the edit, which
      // makes it match.
      const editor = createModelEditor();
      for (const markdown of [
        '[xxxxxxxx©_a_]\n\n[xxxxxxxx&#xA9;_a_]: /url',
        // Beside a definition shorter, and one longer than it may become.
        '[©_a_]\n\n[x]: /x\n[&#xA9;_a_]: /url\n[' + 'x'.repeat(20) + ']: /long',
      ]) {
        expect(countParsesWith(editor, markdown)).toBe(1);
        expect(exportWith(editor, markdown)).toBe(
          exportWith(createModelEditor(false), markdown),
        );
      }
    });

    it('judges by parsing an edit in a label it cannot read', () => {
      const editor = createModelEditor();
      // As above, with a definition as long as any label it may match.
      const markdown = `> [x\n>\t${SPLITS}]\n>\n> [${'x'.repeat(40)}]: /u`;
      expect(countParsesWith(editor, markdown)).toBeGreaterThan(2);
      expect(exportWith(editor, markdown)).toBe(
        exportWith(createModelEditor(false), markdown),
      );
    });

    it('stays fast after an opener left over before a long paragraph', () => {
      // Every window may reach back to the opener: the window ends at the
      // nearest closer that may take it, not at the end of the paragraph.
      const editor = createModelEditor();
      const markdown = `x *b ${Array(64).fill(`*${SPLITS}*`).join(' ')}`;
      const start = performance.now();
      expect(countParsesWith(editor, markdown)).toBe(2);
      expect(performance.now() - start).toBeLessThan(2_000);
      expect(exportWith(editor, markdown)).toBe(
        `x *b ${Array(64).fill(`*${SPLITS_REPAIRED}*`).join(' ')}`,
      );
      const shorter = `x *b ${Array(8).fill(`*${SPLITS}*`).join(' ')}`;
      expect(exportWith(editor, shorter)).toBe(
        exportWith(createModelEditor(false), shorter),
      );
    });
  });
  describe('work', () => {
    it('marks nested brackets in time linear in their number', () => {
      const editor = createModelEditor();
      const markdown = (size: number) =>
        '`' + '['.repeat(size) + ']'.repeat(size) + '` ©_a_\n\n[x]: /u';
      const long = markdown(2000);
      const {filled} = countMoves(() => exportWith(editor, long));
      expect(filled).toBeLessThan(64 * long.length);
      expect(exportWith(editor, long)).toBe(long.replace('©', '&#xA9;'));
      expect(exportWith(editor, markdown(8))).toBe(
        exportWith(createModelEditor(false), markdown(8)),
      );
    });

    it('reads the brackets of an inline link without definitions', () => {
      // The label of an inline link does not match a definition, so the
      // model judges an edit in it; the brackets inside it may.
      const editor = createModelEditor();
      const outside = '[a ©_a_ b](u)\n\n[©_a_]: /u';
      const inside = '[a [©_a_] b](u)\n\n[©_a_]: /u';
      const symbol = (markdown: string) => markdown.indexOf('©');
      const outer = recordVerdicts(() => exportWith(editor, outside)).filter(
        ({proposed}) => proposed.includes(symbol(outside)),
      );
      expect(outer.length).toBeGreaterThan(0);
      expect(outer.every(({verdict}) => verdict === true)).toBe(true);
      const inner = recordVerdicts(() => exportWith(editor, inside)).filter(
        ({proposed}) => proposed.includes(symbol(inside)),
      );
      expect(inner.every(({verdict}) => verdict === null)).toBe(true);
      const withParses = createModelEditor(false);
      expect(exportWith(editor, outside)).toBe(exportWith(withParses, outside));
      expect(exportWith(editor, inside)).toBe(exportWith(withParses, inside));
    });

    it('stops widening a window past twice the items of the subject', () => {
      // Each closer pulled in fails on the rule of three, and widens the
      // window again to the opener before it.
      const markdown = (size: number) =>
        'x*a ©_a_ ' + Array(size).fill('a** ').join(' ');
      const editor = createModelEditor();
      const long = markdown(256);
      const items = long.match(/[*_~]+/g)!.length;
      const {itemsRead, judgements} = measureWork(() =>
        exportWith(editor, long),
      );
      expect(judgements).toBeGreaterThan(0);
      expect(itemsRead).toBeLessThan(8 * (judgements + 1) * items);
      const verdicts = recordVerdicts(() => exportWith(editor, long));
      expect(verdicts.filter(({verdict, whole}) => verdict !== whole)).toEqual(
        [],
      );
      expect(exportWith(editor, long)).toBe(
        exportWith(createModelEditor(false), long),
      );
    });

    it('judges a paragraph that one pair wraps around the edits', () => {
      // No item of the paragraph is outside the pair, or the two pairs:
      // windows inside them read less than one copy's items each time.
      const items = SPLITS.match(/[*_~]+/g)!.length;
      for (const wrap of [
        (inner: string) => `*x ${inner} x*`,
        (inner: string) => `**y *x ${inner} x* y**`,
        (inner: string) => `***z ${inner} z***`,
      ]) {
        const editor = createModelEditor();
        const markdown = wrap(Array(32).fill(SPLITS).join(' '));
        const {itemsRead, judgements} = measureWork(() =>
          exportWith(editor, markdown),
        );
        expect(judgements).toBeGreaterThan(32);
        expect(itemsRead).toBeLessThan(judgements * items);
        expect(exportWith(editor, markdown)).toBe(
          wrap(Array(32).fill(SPLITS_REPAIRED).join(' ')),
        );
      }
    });

    it('judges a long paragraph around the edits', () => {
      // Each judgement reads less than one copy's items: windows around the
      // edits, against the state of the edits accepted so far.
      const editor = createModelEditor();
      const markdown = Array(64).fill(SPLITS).join(' ');
      const items = SPLITS.match(/[*_~]+/g)!.length;
      const {itemsRead, judgements} = measureWork(() =>
        exportWith(editor, markdown),
      );
      expect(judgements).toBeGreaterThan(64);
      expect(itemsRead).toBeLessThan(judgements * items);
    });

    it('keeps the state of a long paragraph around the edits', () => {
      // A kept proposal changes the state only in its windows, and a
      // judgement does not read the edits accepted before.
      const editor = createModelEditor();
      const markdown = Array(128).fill(SPLITS).join(' ');
      const {judgements, stateWork} = measureWork(() =>
        exportWith(editor, markdown),
      );
      expect(judgements).toBeGreaterThan(128);
      expect(stateWork).toBeLessThan(16 * judgements);
    });

    it('widens a window only to leftovers before its first item', () => {
      // Each edit makes a closer of a `*` that no opener before it takes.
      const syntax = getSyntax(createModelEditor());
      const markdown = `x *a ${Array(200).fill('a©_a_ ©*a').join(' ')}`;
      const {model, subjects} = readModel(markdown, syntax);
      const accepted = new Set<number>();
      let judgements = 0;
      for (let i = 0; i < markdown.length; i++) {
        if (markdown[i] === '©' || markdown[i] === 'a') {
          judgements++;
          if (model.judge(subjects[0], accepted, [i])) {
            accepted.add(i);
          }
        }
      }
      expect(model.countItemsRead()).toBeLessThan(16 * judgements);
    });

    it('reads the runs of labels and of three `~` within the budget', () => {
      // Neither is an item of a window, but a window reads them.
      const syntax = getSyntax(createModelEditor());
      const later = Array(128).fill('a** ').join(' ');
      for (const inside of [
        `[${Array(512).fill('*b*').join(' ')}](u)`,
        Array(512).fill('a~~~b~~~c').join(' '),
      ]) {
        const markdown = `x*a ©_a_ ${inside} ${later}`;
        const {model, subjects} = readModel(markdown, syntax);
        model.judge(subjects[0], new Set(), [4]);
        // The state, the windows up to the budget, and the whole subject.
        expect(model.countPositionsRead()).toBeLessThan(
          8 * markdown.match(/[*_~]/g)!.length,
        );
      }
    });

    it('takes off what the items of a kept window left over before', () => {
      // Each edit, from the end, makes the `*` of a copy a closer that
      // leaves no opener over: a state that kept the old leftovers would
      // pull every later window back to them.
      const syntax = getSyntax(createModelEditor());
      const markdown = `x~ ${Array(60).fill('a*aa *').join(' ')}x`;
      const {model, subjects} = readModel(markdown, syntax);
      const accepted = new Set<number>();
      let judgements = 0;
      for (let i = markdown.length - 1; i >= 0; i--) {
        if (markdown[i] === 'a') {
          judgements++;
          if (model.judge(subjects[0], accepted, [i])) {
            accepted.add(i);
          }
        }
      }
      expect(model.countItemsRead()).toBeLessThan(8 * judgements);
    });

    it('keeps the state of a kept judgement of the whole subject', () => {
      // An edit in a label is judged from the whole subject, whose state the
      // next judgement starts from rather than building it again.
      const syntax = getSyntax(createModelEditor());
      const markdown = Array(50).fill('[©_a_](u)').join(' ');
      const {model, subjects} = readModel(markdown, syntax);
      const items = markdown.match(/[*_~]+/g)!.length;
      const accepted = new Set<number>();
      let judgements = 0;
      for (let i = 0; i < markdown.length; i++) {
        if (markdown[i] === '©') {
          judgements++;
          if (model.judge(subjects[0], accepted, [i])) {
            accepted.add(i);
          }
        }
      }
      expect(accepted.size).toBe(50);
      expect(model.countItemsRead()).toBeLessThanOrEqual(
        (judgements + 2) * items,
      );
    });

    it('finds the brackets of a subject once', () => {
      // With a definition, a parse judges an edit in brackets; whether an
      // edit is in brackets is read from one scan of the subject.
      const editor = createModelEditor();
      const markdown = `${Array(256).fill(SPLITS).join(' ')}\n\n[x]: /u`;
      let positions = 0;
      const models = wrapModels(
        () => exportWith(editor, markdown),
        model => model,
      );
      for (const model of models) {
        positions += model.countPositionsRead();
      }
      expect(positions).toBeLessThan(8 * markdown.length);
    });

    it('reads the runs of a window, not the text between them', () => {
      const editor = createModelEditor();
      const markdown = (gap: number) =>
        `x*a ©_a_ ${'b'.repeat(gap)} ${Array(256).fill('a** ').join(' ')}`;
      const long = markdown(8192);
      let positions = 0;
      wrapModels(
        () => exportWith(editor, long),
        model => ({
          ...model,
          judge(subject, accepted, proposed) {
            const before = model.countPositionsRead();
            const verdict = model.judge(subject, accepted, proposed);
            positions += model.countPositionsRead() - before;
            return verdict;
          },
        }),
      );
      expect(positions).toBeGreaterThan(0);
      expect(positions).toBeLessThan(16 * long.match(/[*_~]+/g)!.length);
      expect(exportWith(editor, markdown(64))).toBe(
        exportWith(createModelEditor(false), markdown(64)),
      );
    });

    it('pairs a long paragraph without moving its items', () => {
      const editor = createModelEditor();
      const long = `${Array(1000).fill('*a* _b_').join(' ')} ©_a_`;
      const {spliced} = countMoves(() => exportWith(editor, long));
      expect(spliced).toBeLessThan(64 * long.length);
      const short = `${Array(8).fill('*a* _b_').join(' ')} ©_a_`;
      expect(exportWith(editor, short)).toBe(
        exportWith(createModelEditor(false), short),
      );
    });
  });
  describe('drift probe', () => {
    it('reads each fixture as one paragraph', () => {
      const syntax = getSyntax(createModelEditor());
      for (const fixture of CMARK_GFM_MODEL_FIXTURES) {
        const types = parseEvents(fixture, syntax)
          .filter(([kind]) => kind === 'enter')
          .map(([, token]) => token.type);
        expect(types.filter(type => type === 'paragraph')).toEqual([
          'paragraph',
        ]);
        expect(types).not.toContain('codeFenced');
      }
    });

    it('runs once for a configuration, whatever editor has it', () => {
      createModelEditor();
      const unused = createUnusedSyntax();
      const create = () =>
        createModelEditor(
          true,
          [MdastGfmExtension],
          {
            micromarkExtensions: [unused],
          },
          false,
        );
      const probes = countProbes(() => {
        // The first editor of the configuration probes: 25 fixtures parse
        // once or more each.
        expect(countParsesWith(create(), '©_a_')).toBeGreaterThan(25);
        // Another editor of it, or of the stock one, reads the result.
        expect(countParsesWith(create(), '©_a_')).toBe(2);
        expect(
          countParsesWith(
            createModelEditor(true, undefined, {}, false),
            '©_a_',
          ),
        ).toBe(2);
      });
      expect(probes).toBe(1);
    });

    it('keeps the last 16 configurations it probed', () => {
      const configs = Array.from({length: 17}, () => ({
        micromarkExtensions: [createUnusedSyntax()],
      }));
      // 16 configurations, the first of them read again, which keeps it,
      // then one more, which drops the one read longest ago.
      expect(probeEach(configs.slice(0, 16))).toEqual(Array(16).fill(true));
      expect(probeEach([configs[0], configs[16]])).toEqual([false, true]);
      expect(probeEach([configs[0], configs[2], configs[1]])).toEqual([
        false,
        false,
        true,
      ]);
    });

    it('reads the configuration of an editor once', () => {
      const editor = createModelEditor();
      vi.mocked(isModelConfiguration).mockClear();
      expect(exportWith(editor, '©_a_')).toBe('&#xA9;_a_');
      expect(exportWith(editor, '©_b_')).toBe('&#xA9;_b_');
      expect(isModelConfiguration).not.toHaveBeenCalled();
    });

    it('runs once for editors whose syntax is made anew', () => {
      const probes = countProbes(() => {
        for (let i = 0; i < 3; i++) {
          createModelEditor(true, [], {
            micromarkExtensions: [getStrikethroughSyntax()],
          });
        }
      });
      expect(probes).toBe(1);
    });

    it.each<
      [string, (model: CmarkGfmModel, markdown: string) => CmarkGfmModel]
    >([
      [
        'pairs',
        (model, markdown) => ({
          ...model,
          readsBase: subject => markdown !== SPLITS && model.readsBase(subject),
        }),
      ],
      [
        'verdicts around the edits',
        (model, markdown) => ({
          ...model,
          judge(subject, accepted, proposed) {
            const verdict = model.judge(subject, accepted, proposed);
            return markdown === SPLITS && verdict !== null ? !verdict : verdict;
          },
        }),
      ],
      [
        'verdicts of the whole subject',
        (model, markdown) => ({
          ...model,
          judgeWhole(subject, accepted, proposed) {
            const verdict = model.judgeWhole(subject, accepted, proposed);
            return markdown === SPLITS && verdict !== null ? !verdict : verdict;
          },
        }),
      ],
    ])('turns the model off where it reads the %s otherwise', (_, misread) => {
      const config = {micromarkExtensions: [createUnusedSyntax()]};
      let editor!: LexicalEditor;
      wrapModels(() => {
        editor = createModelEditor(true, [MdastGfmExtension], config);
        expect(
          probeCmarkGfmModel(CMARK_GFM_MODEL_FIXTURES, getSyntax(editor)),
        ).not.toEqual([]);
      }, misread);
      // The search with parse verdicts, also in another editor of the
      // configuration, which reads the result of the probe.
      expect(countParsesWith(editor, SPLITS)).toBe(7);
      expect(exportWith(editor, SPLITS)).toBe(SPLITS_REPAIRED);
      const other = createModelEditor(true, [MdastGfmExtension], config, false);
      expect(countParsesWith(other, SPLITS)).toBe(7);
    });

    it('compares the pairs of every fixture, searched or not', () => {
      const syntax = getSyntax(createModelEditor());
      for (const fixture of CMARK_GFM_MODEL_FIXTURES) {
        wrapModels(
          () => expect(probeCmarkGfmModel([fixture], syntax)).not.toEqual([]),
          (model, markdown) => ({
            ...model,
            readsBase: () => markdown !== fixture,
          }),
        );
      }
    });
  });

  describe('guards', () => {
    it('accepts the strict emphasis and the strikethrough by identity', () => {
      const strikethrough = getStrikethroughSyntax();
      const copy: Construct = {...attention};
      expect(isModelConfiguration([strictEmphasis(), strikethrough])).toBe(
        true,
      );
      for (const emphasis of [
        {insideSpan: {null: [attention]}, text: {42: copy, 95: attention}},
        {insideSpan: {null: [attention]}, text: {42: attention, 95: copy}},
        {insideSpan: {null: [copy]}, text: {42: attention, 95: attention}},
        {
          attentionMarkers: {null: [126]},
          insideSpan: {null: [attention]},
          text: {42: attention, 95: attention},
        },
      ]) {
        expect(isModelConfiguration([emphasis, strikethrough])).toBe(false);
      }
      expect(isModelConfiguration([strictEmphasis(), {...strikethrough}])).toBe(
        false,
      );
      // One that derives from it holds the brand only through its prototype.
      expect(
        isModelConfiguration([strictEmphasis(), Object.create(strikethrough)]),
      ).toBe(false);
    });

    it('judges a subject by parsing where it misreads its pairs', () => {
      const syntax = getSyntax(createModelEditor());
      // The first paragraph's emphasis read as strong.
      const {model, subjects} = readModel(
        '©_a_ *b*\n\n©_a_ *b*',
        syntax,
        events => {
          const pair = events.find(([, token]) => token.type === 'emphasis')!;
          pair[1].type = 'strong';
        },
      );
      expect(model.readsBase(subjects[0])).toBe(false);
      expect(model.readsBase(subjects[1])).toBe(true);
      expect(model.judge(subjects[0], new Set(), [0])).toBe(null);
      expect(model.judge(subjects[1], new Set(), [10])).toBe(true);
    });

    it('judges by parsing while an accepted edit is ASCII punctuation', () => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('.*a* ©_a_', syntax);
      expect(model.judge(subjects[0], new Set(), [5])).toBe(true);
      expect(model.judge(subjects[0], new Set([0]), [5])).toBe(null);
    });

    it.each([
      ['ASCII punctuation', '\\©_a_ b', [0, 6], 1],
      ['whitespace', 'www.a \\©_a_ b', [5, 12], 7],
    ])(
      'keeps the parse guard after a later accepted text edit (%s)',
      (_name, markdown, accepted, proposed) => {
        // The first accepted edit needs a parse, the last one does not.
        const syntax = getSyntax(createModelEditor());
        const {model, subjects} = readModel(markdown, syntax);
        expect(model.judge(subjects[0], new Set(accepted), [proposed])).toBe(
          null,
        );
      },
    );

    it('judges with the model after an accepted edit in another literal run', () => {
      // The `a` of `www.ab` needs a parse, which keeps it; the literal reads
      // its run alone, so the `©` of the next run is the model's again.
      const syntax = getSyntax(createModelEditor());
      const markdown = 'www.ab \\©_a_ b';
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.judge(subjects[0], new Set(), [4])).toBe(null);
      expect(model.judge(subjects[0], new Set([4]), [8])).not.toBe(null);
    });

    it('judges with the model after an accepted `&`', () => {
      // The `&` needs a parse, which keeps it: it starts no reference, and
      // the `©` after the next run is the model's again.
      const syntax = getSyntax(createModelEditor());
      const markdown = '&*a* ©_a_';
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.judge(subjects[0], new Set(), [0])).toBe(null);
      expect(
        model.judge(subjects[0], new Set([0]), [markdown.indexOf('©')]),
      ).not.toBe(null);
    });

    it('reads what a literal autolink read', () => {
      const syntax = getSyntax(createModelEditor());
      const readOf = (markdown: string) => {
        const literalReads = createLiteralReads(markdown.length);
        parseEvents(markdown, syntax, recordLiteralReads(literalReads));
        expect(literalReads.isKnown).toBe(true);
        return [...literalReads.reads]
          .map((isRead, offset) => (isRead ? offset : -1))
          .filter(offset => offset >= 0);
      };
      // The literal and the space after it, which ends its path.
      expect(readOf('x www.a©b.c y')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      // A protocol that fails at the `y` it looked at.
      expect(readOf('x http:/y')).toEqual([2, 3, 4, 5, 6, 7, 8]);
      // A domain that fails at the `_` after the `b` it went back from.
      expect(readOf('x www.é_b.c_d y')).toEqual([
        2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
      ]);
      // An email is in a word with `@`, where the search proposes only ASCII
      // punctuation (see 'leaves a word with a link shape').
      expect(readOf('©_a_ a@b.co')).toEqual([]);
    });

    it('reads what literal attempts inside each other read', () => {
      // Named as GFM's `www.` literal, it tries itself at each `$` and
      // succeeds at `!`: the inner attempt reads `$a!`, the outer `$$a!!`.
      const nesting: Construct = {
        name: 'wwwAutolink',
        tokenize(effects, ok, nok) {
          const {text} = this.parser.constructs;
          const resume: State = code => {
            effects.enter('markSequence');
            return inside(code);
          };
          const inside: State = code => {
            if (code === null) {
              return nok(code);
            }
            if (code === 33) {
              effects.consume(code);
              effects.exit('markSequence');
              return ok;
            }
            if (code === 36) {
              effects.exit('markSequence');
              return effects.attempt(text[36]!, resume, nok)(code);
            }
            effects.consume(code);
            return inside;
          };
          return code => {
            effects.enter('markSequence');
            effects.consume(code);
            return inside;
          };
        },
      };
      const markdown = '$$a!! ©_a_';
      const literalReads = createLiteralReads(markdown.length);
      parseEvents(
        markdown,
        [...getSyntax(createModelEditor()), {text: {36: nesting}}],
        recordLiteralReads(literalReads),
      );
      expect(literalReads.ranges).toEqual([
        [1, 5],
        [0, 6],
      ]);
      expect([...literalReads.reads]).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
    });

    it('judges by parsing an edit where a literal read', () => {
      const syntax = getSyntax(createModelEditor());
      // The `©` is in the domain, which a reference ends.
      const markdown = 'www.ab©_a_ b';
      const {model, subjects} = readModel(markdown, syntax, undefined, true);
      expect(model.judge(subjects[0], new Set(), [6])).toBe(null);
      // The `©` after the space is the model's.
      const after = 'www.ab ©_a_ b';
      const read = readModel(after, syntax, undefined, true);
      expect(read.model.judge(read.subjects[0], new Set(), [7])).not.toBe(null);
    });

    // A generated paragraph whose runs hold `www.a.b` and `a@b.co`: the
    // literals read none of the characters its repairs replace.
    const LITERAL_RUNS =
      '\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac *`b`*~~a~~\u00a9~~a~~__x_\u00a9`c`a*`b`***&\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac)\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac[\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac \u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac \u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac. *`b`*~~a~~\u00a9~~a~~__x_\u00a9`c`a*`b`***\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac*`b`*~~a~~\u00a9~~a~~__x_\u00a9`c`a*`b`***+*`b`*~~a~~\u00a9~~a~~__x_\u00a9`c`a*`b`***\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac*`b`*~~a~~\u00a9~~a~~__x_\u00a9`c`a*`b`***www.a.b\u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac \u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20aca@b.co \u00a9_a_\u20ac\\*** )a_~~a~~a\\\u00ac_a___\\\u20ac#';

    it('judges with the model an edit in a run that no literal read', () => {
      // A literal elsewhere, and none in the run of the edits.
      const editor = createModelEditor();
      const markdown = `www.a.b ${Array(20).fill(SPLITS).join('')}`;
      expect(countParsesWith(editor, markdown)).toBe(2);
      expect(countParsesWith(editor, LITERAL_RUNS)).toBe(2);
      const {allowance} = CMARK_GFM_PARSE_BUDGET;
      CMARK_GFM_PARSE_BUDGET.allowance = Infinity;
      onTestFinished(() => {
        CMARK_GFM_PARSE_BUDGET.allowance = allowance;
      });
      expect(exportWith(editor, LITERAL_RUNS)).toBe(
        exportWith(createModelEditor(false), LITERAL_RUNS),
      );
    });

    it('reads the literals only where it knows them', () => {
      const syntax = getSyntax(createModelEditor());
      const isKnownWith = (extensions: MicromarkExtension[]) => {
        const literalReads = createLiteralReads(9);
        parseEvents('x www.a y', extensions, recordLiteralReads(literalReads));
        return literalReads.isKnown;
      };
      expect(isKnownWith(syntax)).toBe(true);
      // Without literals, which reads none.
      expect(isKnownWith(getSyntax(createModelEditor(true, [])))).toBe(true);
      // Beside another literal, or syntax where one starts.
      const other = (name?: string): Construct => ({
        name,
        tokenize: (_effects, _ok, nok) => nok,
      });
      expect(isKnownWith([...syntax, {text: {120: other('xAutolink')}}])).toBe(
        false,
      );
      expect(isKnownWith([...syntax, {text: {119: other()}}])).toBe(false);
      expect(isKnownWith([...syntax, {text: {72: other('h')}}])).toBe(false);
      expect(isKnownWith([...syntax, {text: {87: other('w')}}])).toBe(false);
      // A name that is not a string, elsewhere, names no literal.
      const symbol = {...other(), name: Symbol('name') as unknown as string};
      expect(isKnownWith([...syntax, {text: {37: symbol}}])).toBe(true);
      expect(isKnownWith([...syntax, {text: {104: other('H')}}])).toBe(false);
      // With one of them named otherwise, as a later version may.
      renameLiterals(syntax, ['wwwAutolink']);
      expect(isKnownWith(syntax)).toBe(false);
    });

    it('judges by parsing in a run that may hold a literal it does not know', () => {
      const editor = createModelEditor();
      renameLiterals(getSyntax(editor));
      const {allowance} = CMARK_GFM_PARSE_BUDGET;
      CMARK_GFM_PARSE_BUDGET.allowance = Infinity;
      onTestFinished(() => {
        CMARK_GFM_PARSE_BUDGET.allowance = allowance;
      });
      // Two parses where it knows them (above).
      expect(countParsesWith(editor, LITERAL_RUNS)).toBeGreaterThan(2);
      expect(exportWith(editor, LITERAL_RUNS)).toBe(
        exportWith(createModelEditor(false), LITERAL_RUNS),
      );
    });

    it('reads an ASCII punctuation edit that joins the same set', () => {
      // The search takes in the first `©` that the model kept, then the `.`
      // that a parse kept: the set it judges against grows by an ASCII
      // punctuation edit, and a parse judges from then on.
      const syntax = getSyntax(createModelEditor());
      const markdown = '.*a* ©_a_ ©_b_';
      const {model, subjects} = readModel(markdown, syntax);
      const accepted = new Set<number>();
      const first = markdown.indexOf('©');
      expect(model.judge(subjects[0], accepted, [first])).toBe(true);
      accepted.add(first);
      expect(model.judge(subjects[0], accepted, [0])).toBe(null);
      accepted.add(0);
      expect(
        model.judge(subjects[0], accepted, [markdown.lastIndexOf('©')]),
      ).toBe(null);
    });

    it('reads a syntax made from a marked one as unmarked', () => {
      // A flow construct that a reference at the start of a line turns off,
      // in place of the table syntax's.
      const flow: Construct = {
        name: 'euro',
        tokenize(effects, ok, nok) {
          const inside: State = code => {
            if (code === null || code < 0) {
              effects.exit('chunkText');
              effects.exit('markSequence');
              effects.exit('paragraph');
              return ok(code);
            }
            effects.consume(code);
            return inside;
          };
          return code => {
            if (code !== 8364) {
              return nok(code);
            }
            effects.enter('paragraph');
            effects.enter('markSequence');
            effects.enter('chunkText', {contentType: 'text'});
            return inside(code);
          };
        },
      };
      const table = getSyntax(createModelEditor()).find(isReferenceNeutral)!;
      const derived: MicromarkExtension = Object.assign(Object.create(table), {
        flow: {8364: flow},
      });
      expect(isReferenceNeutral(derived)).toBe(false);
      // The same for the GFM literal syntax with a text construct replaced.
      const literals = getSyntax(createModelEditor()).find(
        isAutolinkLiteralSyntax,
      )!;
      expect(
        isForeignSyntax(
          Object.assign(Object.create(literals), {text: {61: createMark()}}),
        ),
      ).toBe(true);
      // A spread of the table syntax, which the mark does not reach, as it
      // is not enumerable.
      const spread: MicromarkExtension = {...table, flow: {8364: flow}};
      for (const extension of [derived, spread]) {
        // Foreign, not neutral: the model judges beside a record of what
        // the flow construct read, which holds the `€` it starts at.
        expect(isForeignSyntax(extension)).toBe(true);
        const config = {micromarkExtensions: [extension]};
        const editor = createModelEditor(true, [MdastGfmExtension], config);
        vi.mocked(createCmarkGfmModel).mockClear();
        expect(exportWith(editor, '€_a_')).toBe('€_a_');
        expect(createCmarkGfmModel).toHaveBeenCalled();
        expect(exportWith(editor, `€_a_ ${SPLITS}`)).toBe(
          exportWith(
            createModelEditor(false, [MdastGfmExtension], config),
            `€_a_ ${SPLITS}`,
          ),
        );
      }
    });

    it('resolves a label strikethrough first', () => {
      // micromark pairs the `~` in the label, and the `*` stays text.
      const syntax = getSyntax(createModelEditor());
      const markdown = '[~a *b~ c*](u)';
      const types = parseEvents(markdown, syntax)
        .filter(([kind]) => kind === 'enter')
        .map(([, token]) => token.type);
      expect(types).toContain('strikethrough');
      expect(types).not.toContain('emphasis');
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(CMARK_GFM_MODEL_FIXTURES).toContain(markdown);
    });

    it('parses the edits of a round once each', () => {
      // A flow block whose line, with references read as their characters,
      // holds `€€`, which neither paragraph does: the edits of a later
      // subject's parse must not hold an earlier subject's twice.
      const flow: Construct = {
        name: 'doubleEuro',
        tokenize(effects, ok, nok) {
          let line = '';
          effects.enter('thematicBreak');
          const inside: State = code => {
            if (code === null || code < 0) {
              const read = line.replace(
                /&#(?:x([0-9a-f]+)|(\d+));/gi,
                (_, hex, decimal) =>
                  String.fromCodePoint(parseInt(hex || decimal, hex ? 16 : 10)),
              );
              if (!read.includes('€€')) {
                return nok(code);
              }
              effects.exit('thematicBreak');
              return ok(code);
            }
            line += String.fromCharCode(code);
            effects.consume(code);
            return inside;
          };
          return inside;
        },
      };
      const config = {
        micromarkExtensions: [referenceNeutral(() => ({flow: {null: flow}}))],
      };
      const markdown = `${SPLITS}\n\n[${SPLITS}]\n\n[x]: /u`;
      const editor = createModelEditor(true, [MdastGfmExtension], config);
      vi.mocked(parseEvents).mockClear();
      const out = exportWith(editor, markdown);
      for (const [parsed] of vi.mocked(parseEvents).mock.calls) {
        expect(parsed).not.toContain('&#x20AC;&#x20AC;');
      }
      expect(out).toBe(
        exportWith(
          createModelEditor(false, [MdastGfmExtension], config),
          markdown,
        ),
      );
      expect(out).toBe(`${SPLITS_REPAIRED}\n\n[${SPLITS_REPAIRED}]\n\n[x]: /u`);
    });

    it('resolves strikethrough first where a label holds the first item', () => {
      // micromark resolves in the order its constructs are first used, and
      // reads a label's text as it reads the rest: the label's `~` comes
      // first, so `~b*c~` pairs, not `*a~b*`.
      const syntax = getSyntax(createModelEditor());
      const markdown = '[~x~](u) *a~b*c~';
      const types = parseEvents(markdown, syntax)
        .filter(([kind]) => kind === 'enter')
        .map(([, token]) => token.type);
      expect(types.filter(type => type === 'strikethrough').length).toBe(2);
      expect(types).not.toContain('emphasis');
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      // The state that a judgement reads against follows the same order.
      for (const edit of [10, 12, 14]) {
        expect(model.judge(subjects[0], new Set(), [edit])).toBe(
          model.judgeWhole(subjects[0], new Set(), [edit]),
        );
      }
    });

    it('judges an edit beside a label from the whole subject', () => {
      // A window leaves label items out, so an edit that makes a pair in a
      // label is judged with the whole subject.
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('[a_a_](u) *b*', syntax);
      expect(model.judgeWhole(subjects[0], new Set(), [1])).toBe(false);
      expect(model.judge(subjects[0], new Set(), [1])).toBe(false);
    });

    it('keeps the CJK-friendly export of a syntax made from a marked one', () => {
      // A syntax made from the GFM literal syntax, as the CJK-friendly export
      // read it before: the references beside its markers still go.
      const stock = getSyntax(createModelEditor()).find(
        isAutolinkLiteralSyntax,
      )!;
      const editor = createModelEditor(true, [MdastGfmExtension], {
        exportPunctuation: 'cjk-friendly',
        micromarkExtensions: [Object.create(stock)],
      });
      for (const [markdown, expected] of [
        ['*&#x4F60;.', '*你.'],
        ['*&#x4F60;+', '*你+'],
        ['-&#x4F60;*', '-你*'],
        ['*&#x4F60;_', '*&#x4F60;_'],
        ['*&#x4F60;!', '*你!'],
      ]) {
        expect(exportWith(editor, markdown)).toBe(expected);
      }
    });

    it('judges an edit in brackets without a definition', () => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('[©_a_] b', syntax);
      expect(model.judge(subjects[0], new Set(), [1])).toBe(true);
    });

    it('reads the edits that a parse kept since its last judgement', () => {
      // The search takes in an edit that a parse judged: the set grows past
      // the edits of the last kept judgement.
      const syntax = getSyntax(createModelEditor());
      const markdown = 'x😀___*😀.aa*a* *~a__😀 . _~ x';
      const {model, subjects} = readModel(markdown, syntax);
      const accepted = new Set<number>();
      const steps: [number[], boolean][] = [
        [[10, 18, 7], false],
        [[13, 1], true],
        [[11], false],
        [[21], false],
      ];
      for (const [step, byParse] of steps) {
        const proposed = step.filter(edit => !accepted.has(edit));
        const whole = model.judgeWhole(subjects[0], accepted, proposed);
        if (!byParse) {
          expect(model.judge(subjects[0], accepted, proposed)).toBe(whole);
        }
        if (whole) {
          for (const edit of proposed) {
            accepted.add(edit);
          }
        }
      }
    });

    // The brackets of an inline link consult no definition, but a label
    // inside them does.
    it.each([
      ['[[©_a_]]\n\n[&#xA9;_a_]: /u', 2],
      ['[[©_a_]](u)\n\n[&#xA9;_a_]: /u', 2],
      ['[x [©_a_]](u)\n\n[&#xA9;_a_]: /u', 4],
    ])('judges a nested unresolved label in %j by parsing', (markdown, at) => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(markdown[at]).toBe('©');
      expect(model.judge(subjects[0], new Set(), [at])).toBe(null);
      expect(model.judgeWhole(subjects[0], new Set(), [at])).toBe(null);
      expect(probeCmarkGfmModel([markdown], syntax)).toEqual([]);
    });

    it('reads an escaped bracket as text', () => {
      const syntax = getSyntax(createModelEditor());
      // The `]` closes no bracket, so the model judges the edit.
      const {model, subjects} = readModel('\\[©_a_]\n\n[x]: /u', syntax);
      expect(model.judge(subjects[0], new Set(), [2])).toBe(true);
    });

    it('exports a document that starts with a byte order mark as before', () => {
      // micromark drops the mark, so the search finds nothing to repair, as
      // on main; one later in the document is a character.
      const editor = createModelEditor();
      expect(exportWith(editor, '\ufeff©_a_ *b*')).toBe('\ufeff©_a_ *b*');
      expect(exportWith(editor, 'x\n\n\ufeff©_a_')).toBe(
        exportWith(createModelEditor(false), 'x\n\n\ufeff©_a_'),
      );
    });

    it('reads the edits of each subject alone', () => {
      // A proposal after a literal backslash in the second paragraph is
      // not the first paragraph's.
      const editor = createModelEditor();
      const markdown = '©_a_\n\n\\©_a_';
      expect(exportWith(editor, markdown)).toBe(
        exportWith(createModelEditor(false), markdown),
      );
      expect(exportWith(editor, markdown).split('\n\n')[0]).toBe('&#xA9;_a_');
      // Nor are the edits of an earlier paragraph the later one's, though
      // the search lists every edit, unsorted.
      expect(exportWith(editor, '\\©_a_\n\n©_a_')).toBe('\\©_a_\n\n&#xA9;_a_');
      expect(countParsesWith(editor, `${SPLITS}\n\n©_a_`)).toBe(2);
    });

    it('repairs after a backslash that another escapes', () => {
      const editor = createModelEditor();
      expect(exportWith(editor, '\\\\©_a_')).toBe('\\\\&#xA9;_a_');
    });

    it('reads every construct of an extension it knows', () => {
      const mark = createMark();
      const strikethrough = getStrikethroughSyntax();
      strikethrough.text = {...strikethrough.text, 61: mark};
      const combined = (): MicromarkExtension => ({
        ...strictEmphasis(),
        text: {42: attention, 61: mark, 95: attention},
      });
      const inherited: MicromarkExtension = {text: Object.create({61: mark})};
      const inheritedHook: MicromarkExtension = Object.create({
        text: {61: mark},
      });
      expect(isModelConfiguration([combined(), getStrikethroughSyntax()])).toBe(
        false,
      );
      expect(isModelConfiguration([strictEmphasis(), strikethrough])).toBe(
        false,
      );
      // An inherited construct is one micromark reads too: foreign, and its
      // reads are recorded as an own construct's.
      for (const extension of [inherited, inheritedHook]) {
        expect(isForeignSyntax(extension)).toBe(true);
        const foreign = {micromarkExtensions: [extension]};
        expect(
          exportWith(
            createModelEditor(true, [MdastGfmExtension], foreign),
            '*~*a==©b==',
          ),
        ).toBe(
          exportWith(
            createModelEditor(false, [MdastGfmExtension], foreign),
            '*~*a==©b==',
          ),
        );
      }
      const config = {micromarkExtensions: [combined()]};
      const editor = createModelEditor(true, [MdastGfmExtension], config);
      expect(isModelConfiguration(getSyntax(editor))).toBe(false);
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '*~*a==©b==')).toBe(
        exportWith(
          createModelEditor(false, [MdastGfmExtension], config),
          '*~*a==©b==',
        ),
      );
      expect(createCmarkGfmModel).not.toHaveBeenCalled();
    });

    it('reads an empty list or a falsy value as no construct', () => {
      // micromark adds no construct for either, so the model stays on.
      for (const empty of [[], null, undefined, 0, '']) {
        expect(
          isModelConfiguration([
            strictEmphasis(),
            getStrikethroughSyntax(),
            {text: {61: empty as never}},
          ]),
        ).toBe(true);
      }
    });

    it('searches again with parses only when the model judged', () => {
      const editor = createModelEditor(false);
      const original = vi.mocked(parseEvents).getMockImplementation()!;
      const asQuote: typeof original = (markdown, extensions) => {
        const events = original(markdown, extensions);
        events[0][1].type = 'blockQuote';
        return events;
      };
      // The reading, and then every parse reads the heading as a quote, so
      // the final check fails. Every verdict was a parse already: the
      // search does not run again.
      vi.mocked(parseEvents)
        .mockClear()
        .mockImplementationOnce(original)
        .mockImplementation(asQuote);
      expect(exportWith(editor, '# ©_a_')).toBe('# ©_a_');
      const parses = vi.mocked(parseEvents).mock.calls.length;
      vi.mocked(parseEvents).mockImplementation(original);
      // The reading and the final check.
      expect(parses).toBe(2);
    });

    it('reads every hook of an extension it does not know as foreign', () => {
      // A flow construct that a reference at the start of a line turns off.
      const flow: Construct = {
        name: 'euro',
        tokenize(effects, ok, nok) {
          const inside: State = code => {
            if (code === null || code < 0) {
              effects.exit('chunkText');
              effects.exit('markSequence');
              effects.exit('paragraph');
              return ok(code);
            }
            effects.consume(code);
            return inside;
          };
          return code => {
            if (code !== 8364) {
              return nok(code);
            }
            effects.enter('paragraph');
            effects.enter('markSequence');
            effects.enter('chunkText', {contentType: 'text'});
            return inside(code);
          };
        },
      };
      const config = {micromarkExtensions: [{flow: {8364: flow}}]};
      const editor = createModelEditor(true, [MdastGfmExtension], config);
      expect(isModelConfiguration(getSyntax(editor))).toBe(true);
      expect(isForeignSyntax(config.micromarkExtensions[0])).toBe(true);
      // The construct read the `€`: a parse judges its reference.
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '€_a_')).toBe('€_a_');
      expect(createCmarkGfmModel).toHaveBeenCalled();
      // The stock syntax, tables too, keeps the model.
      const stock = createModelEditor(true, [
        MdastCommonMarkExtension,
        MdastGfmExtension,
      ]);
      expect(isModelConfiguration(getSyntax(stock))).toBe(true);
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(stock, '| x |\n| - |\n| ©_a_ |')).toBe(
        '| x |\n| - |\n| &#xA9;_a_ |',
      );
      expect(createCmarkGfmModel).toHaveBeenCalled();
    });

    it('turns the model off for any construct it does not read', () => {
      const mark = createMark();
      const strikethrough = (change: (syntax: MicromarkExtension) => void) => {
        const syntax = getStrikethroughSyntax();
        change(syntax);
        return syntax;
      };
      const other: Construct = {tokenize: (_effects, _ok, nok) => nok};
      const another: Construct = {tokenize: (_effects, _ok, nok) => nok};
      for (const extensions of [
        // No construct at `*`.
        [
          {insideSpan: {null: [attention]}, text: {42: [], 95: attention}},
          getStrikethroughSyntax(),
        ],
        // A hook of the strict emphasis that is not an object.
        [{...strictEmphasis(), note: 'x'}, getStrikethroughSyntax()],
        // Two constructs at `~`, and a strikethrough with one more construct,
        // beside the stock one.
        [
          strictEmphasis(),
          strikethrough(syntax => {
            syntax.text = {126: [other, another]};
            syntax.insideSpan = {null: [other, another]};
          }),
        ],
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          strikethrough(syntax => {
            syntax.text = {...syntax.text, 61: mark};
          }),
        ],
        // Attention markers or a span resolver, even in syntax marked as
        // one the model may judge beside, or a marker construct.
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceNeutral(() => ({attentionMarkers: {null: [64]}})),
        ],
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceNeutral(() => ({
            insideSpan: {null: [{resolveAll: events => events}]},
          })),
        ],
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceAgnostic(() => ({text: {42: mark}})),
        ],
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceAgnostic(() => ({text: {126: mark}})),
        ],
        // A construct at `_` that is not marked: a marker there too.
        [strictEmphasis(), getStrikethroughSyntax(), {text: {95: other}}],
        // A construct disabled, even in syntax marked as one the model may
        // judge beside.
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceNeutral(() => ({disable: {null: ['labelStartLink']}})),
        ],
        [
          strictEmphasis(),
          getStrikethroughSyntax(),
          referenceAgnostic(() => ({disable: {null: ['labelStartLink']}})),
        ],
        // No strict emphasis.
        [getStrikethroughSyntax()],
      ]) {
        expect(isModelConfiguration(extensions)).toBe(false);
      }
      const editor = createModelEditor(true, [MdastGfmExtension], {
        micromarkExtensions: [{attentionMarkers: {null: [64]}}],
      });
      vi.mocked(createCmarkGfmModel).mockClear();
      expect(exportWith(editor, '©_a_')).toBe('&#xA9;_a_');
      expect(createCmarkGfmModel).not.toHaveBeenCalled();
    });

    it('keys a configuration by what micromark reads of it', () => {
      const one: Construct = {tokenize: (_effects, _ok, nok) => nok};
      const two: Construct = {tokenize: (_effects, _ok, nok) => nok};
      const three: Construct = {tokenize: (_effects, _ok, nok) => nok};
      // The same constructs in other objects, and every strikethrough
      // syntax of lexical, read alike.
      expect(keyConfiguration([{flow: {1: one}}])).toBe(
        keyConfiguration([{flow: {1: one}}]),
      );
      expect(
        keyConfiguration([strictEmphasis(), getStrikethroughSyntax()]),
      ).toBe(keyConfiguration([strictEmphasis(), getStrikethroughSyntax()]));
      // Where one extension ends, every construct of a code, and inherited
      // constructs count.
      expect(keyConfiguration([{flow: {1: one}}, {flow: {2: two}}])).not.toBe(
        keyConfiguration([{flow: {1: one, 2: two}}]),
      );
      expect(keyConfiguration([{flow: {1: [one, two]}}])).not.toBe(
        keyConfiguration([{flow: {1: [one, three]}}]),
      );
      expect(keyConfiguration([{flow: Object.create({1: one})}])).not.toBe(
        keyConfiguration([{}]),
      );
    });
  });

  describe('windows', () => {
    it('reads U+0000 as a replacement character beside attention', () => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('__\u0000__a', syntax);
      const accepted = new Set<number>();
      const proposed = [5];
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(model.judgeWhole(subjects[0], accepted, proposed)).toBe(false);
      expect(model.judge(subjects[0], accepted, proposed)).toBe(false);
    });

    it('masks variation selector flags in strict flanking', () => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('\ufe00*a*', syntax);
      const accepted = new Set<number>();
      const proposed = [2];
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(model.judgeWhole(subjects[0], accepted, proposed)).toBe(false);
      expect(model.judge(subjects[0], accepted, proposed)).toBe(false);
    });

    it('discards the sequences of a completed pass', () => {
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel('_~~a**_x****a*~~', syntax);
      const accepted = new Set<number>();
      const proposed = [3];
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(model.judgeWhole(subjects[0], accepted, proposed)).toBe(true);
      expect(model.judge(subjects[0], accepted, proposed)).toBe(true);
    });

    it('pairs random sequences as micromark does', () => {
      // The probe compares the pairs the model records with those of a
      // micromark parse of each document.
      const random = createRandom(0x5e9);
      const parts = ['*', '**', '***', '_', '__', '~', '~~', 'a', ' ', '.'];
      const documents: string[] = [];
      for (let n = 0; n < 600; n++) {
        let markdown = '';
        for (let i = 3 + Math.floor(random() * 20); i > 0; i--) {
          markdown += parts[Math.floor(random() * parts.length)];
        }
        documents.push(markdown);
      }
      expect(
        probeCmarkGfmModel(documents, getSyntax(createModelEditor())),
      ).toEqual([]);
    });

    it('judges random searches inside pairs around a paragraph as from the whole subject', () => {
      // Paragraphs inside pairs at several depths, some of which leave a
      // remnant (`***a* b**`), judged over rounds of proposals that the
      // search takes in where they are kept.
      const syntax = getSyntax(createModelEditor());
      const random = createRandom(0x9e57);
      const pick = <T>(values: readonly T[]) =>
        values[Math.floor(random() * values.length)];
      const inner = ['*', '*', '_', '_', '~', '~~', 'a', 'a', '©', '😀'];
      const more = ['.', ' ', ' ', '**', '__', '***', 'b'];
      const wraps = ['*', '**', '_', '__', '~', '~~', '***', '___'];
      let judged = 0;
      for (let n = 0; n < 200; n++) {
        let markdown = '';
        for (let i = 4 + Math.floor(random() * 40); i > 0; i--) {
          markdown += pick(random() < 0.6 ? inner : more);
        }
        for (let depth = Math.floor(random() * 4); depth > 0; depth--) {
          const wrap = pick(wraps);
          const left = pick(['x', 'x', 'a', '©', '.', 'x ']);
          const right = pick(['x', 'x', 'a', '©', '.', ' x']);
          markdown = `${wrap}${left}${markdown}${right}${random() < 0.15 ? pick(wraps) : wrap}`;
        }
        markdown = `q${markdown}q`;
        const {model, subjects} = readModel(markdown, syntax);
        if (subjects.length !== 1) {
          continue;
        }
        const offsets = [...markdown]
          .map((_, i) => i)
          .filter(i => /^(?:a|b|©|\ud83d)$/.test(markdown[i]));
        let accepted = new Set<number>();
        for (let step = 0; step < 10 && offsets.length > 0; step++) {
          const proposed = [
            ...new Set(
              Array.from({length: 1 + Math.floor(random() * 3)}, () =>
                pick(offsets),
              ),
            ),
          ].filter(edit => !accepted.has(edit));
          if (random() < 0.1) {
            accepted = new Set(accepted);
          }
          const whole = model.judgeWhole(subjects[0], accepted, proposed);
          const verdict = model.judge(subjects[0], accepted, proposed);
          if (verdict !== null) {
            judged++;
            expect(verdict, `${markdown} ${[...accepted]} ${proposed}`).toBe(
              whole,
            );
          }
          if (verdict) {
            for (const edit of proposed) {
              accepted.add(edit);
            }
          }
        }
      }
      expect(judged).toBeGreaterThan(1500);
    });

    it('reads what reaches a window inside pairs around a paragraph', () => {
      // The closer of a pair that holds the pair the window is in, formed
      // before the window is taken out of its list, takes an opener the
      // window leaves over; and an opener that a pair took out of a pass
      // that read the window too is one the window's closers reach.
      const syntax = getSyntax(createModelEditor());
      for (const [markdown, accepted, proposed] of [
        [
          'q___x_x~aa  **a~a.~~😀 *****____©. a*****😀a*a~~**  **aa. .😀x_x___q',
          [41, 54, 59, 20, 32, 14],
          [43],
        ],
        [
          'q_©***x~x ~~© _aa😀 .~~©b~~______a.©~x***©_q',
          [23, 41, 24, 35, 12, 16, 17, 15, 2],
          [33],
        ],
        [
          'q***x___x__x****~~_~~ *©~~_😀_ab* _ **~~*a*b._a.*  ~~©x__.___x***q',
          [31, 23, 53, 41, 46, 43],
          [27],
        ],
        [
          'q__a*~  a___~~**_~~_😀_*bb😀 .a.*_b*a ~b*_ ~a_ a__x__q',
          [25, 39, 3, 36, 47],
          [20],
        ],
      ] as const) {
        const {model, subjects} = readModel(markdown, syntax);
        expect(model.judge(subjects[0], new Set(accepted), [...proposed])).toBe(
          false,
        );
        expect(
          model.judgeWhole(subjects[0], new Set(accepted), [...proposed]),
        ).toBe(false);
      }
    });

    it('judges random searches around the edits as from the whole subject', () => {
      // Random paragraphs, each judged over a few rounds of proposals that
      // the search takes in where they are kept; now and then the search
      // replaces its set, as a pair restart does.
      const syntax = getSyntax(createModelEditor());
      const random = createRandom(0x4d10);
      const characters = [
        '*',
        '*',
        '_',
        '_',
        '~',
        'a',
        'a',
        '©',
        '😀',
        '.',
        ' ',
      ];
      let judged = 0;
      for (let n = 0; n < 400; n++) {
        let markdown = 'x';
        for (let i = 4 + Math.floor(random() * 28); i > 0; i--) {
          markdown += characters[Math.floor(random() * characters.length)];
        }
        markdown += 'x';
        const {model, subjects} = readModel(markdown, syntax);
        if (subjects.length !== 1) {
          continue;
        }
        const offsets = [...markdown]
          .map((_, i) => i)
          .filter(i => /^(?:a|©|\ud83d)$/.test(markdown[i]));
        let accepted = new Set<number>();
        for (let step = 0; step < 6 && offsets.length > 0; step++) {
          const proposed = [
            ...new Set(
              Array.from(
                {length: 1 + Math.floor(random() * 3)},
                () => offsets[Math.floor(random() * offsets.length)],
              ),
            ),
          ].filter(edit => !accepted.has(edit));
          if (random() < 0.15) {
            accepted = new Set(accepted);
          }
          const whole = model.judgeWhole(subjects[0], accepted, proposed);
          const verdict = model.judge(subjects[0], accepted, proposed);
          if (verdict !== null) {
            judged++;
            expect(verdict, `${markdown} ${[...accepted]} ${proposed}`).toBe(
              whole,
            );
          }
          if (verdict) {
            for (const edit of proposed) {
              accepted.add(edit);
            }
          }
        }
      }
      expect(judged).toBeGreaterThan(2000);
    });

    // Inputs and proposals on which a window that missed a dependency
    // would keep or drop a proposal otherwise than the whole subject.
    it.each<[string, string, number[][]]>([
      ['insideSpan order inside a pair', '_**©~*******a*~_', [[3]]],
      [
        'insideSpan order inside a pair, two edits',
        '_~\u00a0**~©a****😀*_',
        [[2, 6]],
      ],
      [
        'pass chain by invocation',
        '_~__😀*_😀\u00a0a_****😀**©a****~*😀*©****__~',
        [[11, 10, 22]],
      ],
      ['strikethrough first in a window', '~_*ab~_', [[4, 3]]],
      ['widening right to a failed closer', '_ ba~.~', [[3]]],
      ['widening right after an astral edit', '~a~**~**😀_~~ ~_', [[8]]],
      ['the leftovers of a kept window', '~~abb__~__ba', [[4], [10, 11]]],
      ['the failed closers of a kept window', '\ude00*__b*.*a', [[8], [4]]],
      ['a failed closer at its item', '~ ~a*.*a**', [[3]]],
      ['what is left of a failed closer', '©*a**😀__._😀___', [[2], [2, 5]]],
      ['the run after an astral edit', '*~~😀_©_', [[3]]],
      ['an opener that an earlier window leaves', '*~~😀_b_a', [[8, 3]]],
      ['two windows', '.***😀b ~~😀__b_a~', [[16, 10]]],
      [
        'an opener that a window before a taken-in window leaves',
        '😀_a_a😀.~_😀😀~~~~',
        [[0, 6, 11]],
      ],
      [
        'a failed closer before the end of a window and one after it',
        'x___*a©*a_a© a_~_x',
        [[6], [5, 6], [8, 10], [8], [10, 11, 5], [6, 6]],
      ],
      [
        'a region that passes the end of the window',
        '~_.~~_©~ b😀© .😀_.©b_*__*©a_*©',
        [[15, 10]],
      ],
      ['a pair of a strikethrough kind', '~~****_******~a* x~~', [[14]]],
      ['the leftovers of every window', 'a~~.*b_ ~© ©~~😀', [[14, 0, 5, 9]]],
    ])('reads %s', (_, markdown, steps) => {
      const syntax = getSyntax(createModelEditor());
      const verdicts = judgeSteps(syntax, markdown, steps);
      expect(verdicts.every(({verdict}) => verdict !== null)).toBe(true);
      expect(verdicts.map(({verdict}) => verdict)).toEqual(
        verdicts.map(({whole}) => whole),
      );
      expect(probeCmarkGfmModel([markdown], syntax)).toEqual([]);
    });

    it('reads the first text character after a container prefix', () => {
      const syntax = getSyntax(createModelEditor());
      const [verdict] = judgeSteps(syntax, '>x\n>a_a_b', [[8]]);
      expect(verdict).toEqual({verdict: true, whole: true});
    });

    it('keeps the verdicts of a pair and of windows that leave openers', () => {
      const syntax = getSyntax(createModelEditor());
      const [kind] = judgeSteps(syntax, '~~****_******~a* x~~', [[14]]);
      expect(kind).toEqual({verdict: true, whole: true});
      const [leftovers] = judgeSteps(syntax, 'a~~.*b_ ~© ©~~😀', [
        [14, 0, 5, 9],
      ]);
      expect(leftovers).toEqual({verdict: false, whole: false});
    });
  });

  describe('literal autolinks', () => {
    // Whitespace ends a literal autolink, so a reference in its place can
    // make or end one, which the model does not read.
    const WITNESS = '_____\\[www._____\u2028©~';

    it('judges a whitespace edit by parsing where a literal may be', () => {
      const editor = createModelEditor();
      const syntax = getSyntax(editor);
      expect(WITNESS[16]).toBe('\u2028');
      const {model, subjects} = readModel(WITNESS, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(model.judge(subjects[0], new Set(), [16])).toBe(null);
      expect(probeCmarkGfmModel([WITNESS], syntax)).toEqual([]);
      expect(exportWith(editor, WITNESS)).toBe(
        exportWith(createModelEditor(false), WITNESS),
      );
    });

    it('judges a whitespace edit with the model without a trigger', () => {
      const markdown = 'a\u2028*b* ©_c_';
      const {model, subjects} = readModel(
        markdown,
        getSyntax(createModelEditor()),
      );
      expect(model.judge(subjects[0], new Set(), [1])).not.toBe(null);
    });

    // A space or a tab ends an autolink and a link destination, so a
    // reference in its place makes one without a trigger.
    it.each(['<ab:c d>', '[a](b c)', '<ab:c\td>', '[a](b\tc)'])(
      'judges a space or a tab edit in %j by parsing',
      markdown => {
        const syntax = getSyntax(createModelEditor());
        const {model, subjects} = readModel(markdown, syntax);
        expect(model.readsBase(subjects[0])).toBe(true);
        expect(markdown[5]).toMatch(/^[ \t]$/);
        expect(model.judge(subjects[0], new Set(), [5])).toBe(null);
        expect(model.judgeWhole(subjects[0], new Set(), [5])).toBe(null);
        expect(probeCmarkGfmModel([markdown], syntax)).toEqual([]);
      },
    );

    it('judges by parsing while an accepted edit is whitespace', () => {
      const markdown = 'www.a\u2028*b* ©_c_';
      const {model, subjects} = readModel(
        markdown,
        getSyntax(createModelEditor()),
      );
      // Offset 10 is `©`, not ASCII punctuation, so only the accepted
      // whitespace edit at 5 sends the judgement to a parse.
      expect(markdown[10]).toBe('©');
      expect(model.judge(subjects[0], new Set(), [10])).not.toBe(null);
      expect(model.judge(subjects[0], new Set([5]), [10])).toBe(null);
    });

    it('judges an edit by parsing in a run that holds a trigger', () => {
      // `&#x62;` in place of `b` ends the domain at `&`, so that the `_`
      // after it is no longer in a domain, and `www.` starts a literal that
      // takes the closing `_`.
      const markdown = '_]www.b_*q';
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(markdown[6]).toBe('b');
      expect(model.judge(subjects[0], new Set(), [6])).toBe(null);
      expect(model.judgeWhole(subjects[0], new Set(), [6])).toBe(null);
      expect(probeCmarkGfmModel([markdown], syntax)).toEqual([]);
    });

    // A reference writes `&#x…;`. In place of the first or the last
    // character of a run, it changes where a literal starts or ends, so a
    // parse must judge it. Each case is a character that a search may
    // propose (DATA), in a run whose literal it changes.
    it.each([
      // First character of a run: `;` then comes before `http`.
      ['x ahttp://b.c/_d_', 2],
      ['x ahttps://b.c/_d_', 2],
      ['x aHTTP://b.c/_d_', 2],
      // Last character of a run, after the trigger.
      ['a~~c-http://ac', 13],
      ['((www.a /www.b(', 6],
      // The last character of a trigger at the end of a run.
      ['www. d_a\u00a91', 0],
      ['www. d_a\u00a91', 3],
      // A letter of an email: `@` marks the run; `_`, `-` and `+` stay in it.
      ['ab@c.de', 0],
      ['x_a@b.c', 0],
      ['x+a@b.c', 0],
    ] as const)(
      'judges by parsing at the edge of a literal run: %s at %s',
      (markdown, offset) => {
        const syntax = getSyntax(createModelEditor());
        const {model, subjects} = readModel(markdown, syntax);
        expect(model.readsBase(subjects[0])).toBe(true);
        expect(model.judge(subjects[0], new Set(), [offset])).toBe(null);
        expect(model.judgeWhole(subjects[0], new Set(), [offset])).toBe(null);
      },
    );

    // A subject may end at a character that is not whitespace, as a table
    // cell does at its `|`: its last run is read at the end of the subject.
    it('judges by parsing in the last run of a table cell', () => {
      const markdown = '|a|\n|-|\n|_]www.b_*q|';
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel(markdown, syntax);
      const subject = subjects[subjects.length - 1];
      const offset = markdown.indexOf('b_');
      expect(markdown[subject.end]).toBe('|');
      expect(model.readsBase(subject)).toBe(true);
      expect(model.judge(subject, new Set(), [offset])).toBe(null);
      expect(model.judgeWhole(subject, new Set(), [offset])).toBe(null);
    });

    // The marks of a run belong to their subject: a subject without a
    // literal must not switch off the guard of another, whichever the model
    // reads first. `&#x77;` in place of the `w` that starts `www.` ends the
    // literal, so a parse must judge it. The other subject has no literal.
    it.each([
      ['www. d_a\n\nb ~', 0, 0, 1, 10],
      ['b ~\n\nwww. d_a', 1, 5, 0, 0],
    ] as const)(
      'judges by parsing in the subject of a literal run: %j',
      (markdown, literal, offset, other, otherOffset) => {
        const syntax = getSyntax(createModelEditor());
        const {model, subjects} = readModel(markdown, syntax);
        expect(subjects).toHaveLength(2);
        expect(markdown[offset]).toBe('w');
        expect(markdown[otherOffset]).toMatch(/[b ]/);
        for (const order of [
          [other, literal],
          [literal, other, literal, other, literal],
        ]) {
          for (const index of order) {
            const at = index === literal ? offset : otherOffset;
            const subject = subjects[index];
            expect(model.readsBase(subject)).toBe(true);
            if (index === literal) {
              expect(model.judge(subject, new Set(), [at])).toBe(null);
              expect(model.judgeWhole(subject, new Set(), [at])).toBe(null);
            } else {
              model.judge(subject, new Set(), [at]);
            }
          }
        }
      },
    );

    it('matches a literal trigger without regard to case', () => {
      const markdown = '_____WWW._____ ©~';
      const syntax = getSyntax(createModelEditor());
      const {model, subjects} = readModel(markdown, syntax);
      expect(model.readsBase(subjects[0])).toBe(true);
      expect(markdown[14]).toBe(' ');
      expect(model.judge(subjects[0], new Set(), [14])).toBe(null);
      expect(probeCmarkGfmModel([markdown], syntax)).toEqual([]);
    });
  });
});
