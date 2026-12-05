/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {
  Construct,
  Effects,
  ParseContext,
  Point,
} from 'micromark-util-types';

import {normalizeIdentifier} from 'micromark-util-normalize-identifier';

// What a reading of a document matched against its definitions, so that the
// pairing model of the cmark-gfm pass may judge an edit in brackets. At each
// `]` with an opening bracket before it, micromark's `labelEnd` matches the
// label between them (and, for a full reference, `referenceFull` the second
// label), and makes a link or image of the brackets by what follows the `]`
// and by those matches alone (micromark-core-commonmark 2.0.4
// `label-end.js`): a resource link whatever the label matches; a full
// reference where its second label is defined; a collapsed reference (`[]`)
// or a shortcut, or after a resource that does not parse, where the label
// is. An edit writes no bracket, and no character of a resource or of the
// second label of a full reference that the export would edit; so where it
// matches each label as before, or makes each `]` a link where it was one,
// the brackets read as before, and otherwise not.

/** A label that a reading matched against the definitions. */
interface LabelText {
  /** The offsets of its source text, without its brackets. */
  readonly start: number;
  readonly end: number;
  /**
   * The text micromark matched, which leaves out what a container takes
   * from the start of each line.
   */
  readonly text: string;
  /** Whether a definition had its identifier. */
  readonly isDefined: boolean;
}

/** A `]` that micromark matched a label before. */
export interface LabelEnd {
  readonly label: LabelText;
  /** The second label of a full reference after it. */
  readonly reference: LabelText | null;
  /** Whether the brackets made a link or image. */
  readonly isOk: boolean;
}

/** What a reading of a document matched against its definitions. */
export interface LabelLookups {
  readonly ends: LabelEnd[];
  /** The parser that read the document. */
  parser: ParseContext | null;
}

/**
 * Lookups to fill with {@link recordLabelLookups}.
 *
 * @internal
 */
export function createLabelLookups(): LabelLookups {
  return {ends: [], parser: null};
}

/**
 * A `prepare` for `parseEvents` that records in `into` each label that the
 * reading matches against the definitions.
 *
 * @internal
 */
export function recordLabelLookups(
  into: LabelLookups,
): (parser: ParseContext) => void {
  return parser => {
    into.parser = parser;
    const {defined} = parser;
    // The labels that the attempt under way matched, and the range it
    // serialized last, which the next match is of.
    let matched: LabelText[] | null = null;
    let serialized: {end: Point; start: Point; text: string} | null = null;
    const {includes} = defined;
    defined.includes = function (id: string) {
      const isDefined = includes.call(this, id);
      if (matched && serialized) {
        const {end, start, text} = serialized;
        // The second label of a full reference is serialized with its
        // brackets.
        const isReference = matched.length > 0;
        matched.push({
          end: end.offset - (isReference ? 1 : 0),
          isDefined,
          start: start.offset + (isReference ? 1 : 0),
          text: isReference ? text.slice(1, -1) : text,
        });
      }
      serialized = null;
      return isDefined;
    };
    const constructs = parser.constructs.text[93];
    const list: Construct[] = Array.isArray(constructs)
      ? constructs
      : constructs
        ? [constructs]
        : [];
    parser.constructs.text[93] = list.map(construct =>
      construct.name === 'labelEnd'
        ? inheriting(construct, {
            tokenize(effects, ok, nok) {
              // The attempts inside it serialize with this context too.
              const {sliceSerialize} = this;
              const labels: LabelText[] = [];
              matched = labels;
              this.sliceSerialize = (token, expandTabs) => {
                const text = sliceSerialize(token, expandTabs);
                serialized = {end: token.end, start: token.start, text};
                return text;
              };
              const end = (isOk: boolean) => {
                this.sliceSerialize = sliceSerialize;
                matched = null;
                if (labels.length > 0) {
                  into.ends.push({
                    isOk,
                    label: labels[0],
                    reference: labels[1] || null,
                  });
                }
              };
              return construct.tokenize.call(
                this,
                effects,
                code => {
                  end(true);
                  return ok(code);
                },
                code => {
                  end(false);
                  return nok(code);
                },
              );
            },
          })
        : construct,
    );
  };
}

/**
 * Each piece of a label's identifier (`normalizeIdentifier`), with the
 * offset of the character it is of, or -1 for a run of whitespace: so that
 * the identifier with a character written as a reference is the pieces with
 * that one replaced. null where the label's text is not its source text
 * less what a container takes, or where the pieces do not make the
 * identifier.
 *
 * @internal
 */
export function readPieces(
  markdown: string,
  label: LabelText,
): {offset: number; text: string}[] | null {
  const {start, end, text} = label;
  // The offset of each character of the text. A container takes only from
  // the start of a line, so each line of the text ends its line of the
  // source; a label on one line is its source.
  let offsets: number[] | null = null;
  if (text.includes('\n')) {
    offsets = [];
    const sourceLines = markdown.slice(start, end).split('\n');
    const textLines = text.split('\n');
    if (sourceLines.length !== textLines.length) {
      return null;
    }
    let lineStart = start;
    for (let line = 0; line < textLines.length; line++) {
      const source = sourceLines[line];
      const own = textLines[line];
      if (!source.endsWith(own)) {
        return null;
      }
      const from = lineStart + source.length - own.length;
      for (let i = 0; i <= own.length; i++) {
        // The line ending too, but after the last line.
        if (i < own.length || line < textLines.length - 1) {
          offsets.push(from + i);
        }
      }
      lineStart += source.length + 1;
    }
  } else if (end - start !== text.length || !markdown.startsWith(text, start)) {
    return null;
  }
  const pieces: {offset: number; text: string}[] = [];
  let identifier = '';
  for (let i = 0; i < text.length; ) {
    if (isLabelWhitespace(text.charCodeAt(i))) {
      while (i < text.length && isLabelWhitespace(text.charCodeAt(i))) {
        i++;
      }
      if (pieces.length > 0 && i < text.length) {
        pieces.push({offset: -1, text: ' '});
        identifier += ' ';
      }
      continue;
    }
    const code = text.codePointAt(i)!;
    // As `normalizeIdentifier` folds case, through the lower case.
    const folded =
      code < 128
        ? text[i].toUpperCase()
        : String.fromCodePoint(code).toLowerCase().toUpperCase();
    pieces.push({offset: offsets ? offsets[i] : start + i, text: folded});
    identifier += folded;
    i += code > 0xffff ? 2 : 1;
  }
  return identifier === normalizeIdentifier(text) ? pieces : null;
}

// What `normalizeIdentifier` collapses: a tab, a line ending or a space.
const isLabelWhitespace = (code: number) =>
  code === 9 || code === 10 || code === 13 || code === 32;

/**
 * What follows the `]` of `end`, where a resource that micromark read
 * starts at one of `resourceStarts`, which decides
 * with the matches whether the brackets make a link: a resource that
 * parsed, a collapsed reference, the second label of a full reference, or
 * else nothing that reads apart from the matches.
 *
 * @internal
 */
export function readAfterLabel(
  markdown: string,
  end: LabelEnd,
  resourceStarts: ReadonlySet<number>,
): LabelAfter {
  const after = end.label.end + 1;
  if (resourceStarts.has(after)) {
    return 'resource';
  }
  if (end.reference) {
    return 'full';
  }
  // A collapsed reference matches the label; another `[` that does not
  // make a full reference makes no link.
  return markdown[after] === '[' && markdown[after + 1] !== ']'
    ? 'none'
    : 'label';
}

/**
 * Whether the brackets of a `]` make a link, by what follows it and whether
 * its labels are defined.
 *
 * @internal
 */
export function isLabelLink(
  after: LabelAfter,
  isLabelDefined: boolean,
  isReferenceDefined: boolean,
): boolean {
  switch (after) {
    case 'resource':
      return true;
    case 'full':
      return isReferenceDefined;
    case 'label':
      return isLabelDefined;
    default:
      return false;
  }
}

/** What follows a `]`, as far as whether it makes a link goes. */
type LabelAfter = 'resource' | 'full' | 'label' | 'none';

/** A `]` that an edit of its labels may make read otherwise. */
export interface CheckedEnd {
  readonly after: LabelAfter;
  readonly end: LabelEnd;
  /**
   * The pieces of the identifier of each label, or null where those, or
   * what follows the `]`, do not tell what micromark made of it.
   */
  readonly pieces: {offset: number; text: string}[][] | null;
}

/**
 * What `end` is to a check of its labels, where a resource that micromark
 * read starts at one of `resourceStarts`.
 *
 * @internal
 */
export function checkLabelEnd(
  markdown: string,
  end: LabelEnd,
  resourceStarts: ReadonlySet<number>,
): CheckedEnd {
  const after = readAfterLabel(markdown, end, resourceStarts);
  const texts = end.reference ? [end.label, end.reference] : [end.label];
  const pieces = texts.map(text => readPieces(markdown, text));
  return {
    after,
    end,
    pieces:
      pieces.every(Boolean) &&
      isLabelLink(
        after,
        end.label.isDefined,
        Boolean(end.reference && end.reference.isDefined),
      ) === end.isOk
        ? (pieces as {offset: number; text: string}[][])
        : null,
  };
}

/**
 * `construct` with `own` in place of what it holds of those: what else it
 * holds, including what it inherits (such as `add` or a resolver), is the
 * copy's by inheritance too, as micromark reads them. `own` is defined on
 * the copy, which a frozen construct or a getter does not stop.
 *
 * @internal
 */
export function inheriting(
  construct: Construct,
  own: Partial<Construct>,
): Construct {
  const properties: PropertyDescriptorMap = {};
  for (const [key, value] of Object.entries(own)) {
    properties[key] = {
      configurable: true,
      enumerable: true,
      value,
      writable: true,
    };
  }
  return Object.create(construct, properties) as Construct;
}

/** An attempt of a construct under way, with the last offset it read. */
export interface AttemptRead {
  max: number;
}

/**
 * Records that the parse read `at` inside `attempts`, those under way in
 * the order they started: an attempt reads what the attempts inside it
 * read, so the innermost keeps it and hands it on as it ends (see
 * {@link endAttempt}), and a read costs the same however deep they are.
 *
 * @internal
 */
export function readInAttempts(attempts: AttemptRead[], at: number): void {
  const innermost = attempts[attempts.length - 1];
  if (innermost) {
    innermost.max = Math.max(innermost.max, at);
  }
}

/**
 * Ends `attempt` of `attempts` (see {@link readInAttempts}), and returns
 * the last offset it read, with what the attempts that started inside it
 * and are still under way read; the attempt around it takes that in.
 *
 * @internal
 */
export function endAttempt(
  attempts: AttemptRead[],
  attempt: AttemptRead,
): number {
  const index = attempts.lastIndexOf(attempt);
  let {max} = attempt;
  for (let i = index + 1; i < attempts.length; i++) {
    max = Math.max(max, attempts[i].max);
  }
  attempts.splice(index, 1);
  if (index > 0) {
    attempts[index - 1].max = Math.max(attempts[index - 1].max, max);
  }
  return max;
}

/** What the literal autolinks of a reading of a document read. */
export interface LiteralReads {
  /** The length of the document. */
  readonly length: number;
  /** Each range, from its start to before its end, that an attempt read. */
  readonly ranges: [start: number, end: number][];
  /**
   * 1 at each offset that an attempt read, made from `ranges` when first
   * read, once the parse is done: an attempt inside others is in their
   * ranges too, so marking each as it ends would cost their depth.
   */
  readonly reads: Uint8Array;
  /**
   * Whether the literals that the text constructs may hold are GFM's, as
   * this records them, or none: otherwise `reads` may miss what one read.
   */
  isKnown: boolean;
}

/**
 * Literal reads of a document of `length` to fill with
 * {@link recordLiteralReads}.
 *
 * @internal
 */
export function createLiteralReads(length: number): LiteralReads {
  const ranges: [number, number][] = [];
  let reads: Uint8Array | null = null;
  return {
    isKnown: false,
    length,
    ranges,
    get reads() {
      if (!reads) {
        const depth = new Int32Array(length + 1);
        for (const [start, end] of ranges) {
          depth[start]++;
          depth[end]--;
        }
        reads = new Uint8Array(length);
        let held = 0;
        for (let i = 0; i < length; i++) {
          held += depth[i];
          reads[i] = held > 0 ? 1 : 0;
        }
      }
      return reads;
    },
  };
}

// The literal autolinks of GFM's syntax, by name: those that this records,
// and the email literal, which this need not (see below).
const isRecordedLiteral = (name: string | undefined) =>
  name === 'wwwAutolink' || name === 'protocolAutolink';
const isKnownLiteral = (name: string | undefined) =>
  isRecordedLiteral(name) || name === 'emailAutolink';
// The codes that a `www.` or protocol literal starts at (`H`, `W`, `h`,
// `w`), where CommonMark has no text construct.
const LITERAL_STARTS = [72, 87, 104, 119];

/**
 * A `prepare` for `parseEvents` that records in `into` each offset that an
 * attempt of a `www.` or protocol literal autolink of GFM's syntax consumed,
 * and the character after, which it looked at: a reference in place of a
 * character there may end the literal's domain or path. An email literal
 * lies in a word with `@`, where the search proposes ASCII punctuation
 * alone, which a parse judges anyway; and a literal tests the character
 * before it only for whether it is ASCII and of which kind, which a
 * reference in place of any other character leaves as it is.
 *
 * Literals are found by name, so `into` is known only where each text
 * construct at a code that a literal starts at, and each one named as an
 * autolink but CommonMark's, is a literal of GFM's: one that is not there
 * reads nothing.
 *
 * @internal
 */
export function recordLiteralReads(
  into: LiteralReads,
): (parser: ParseContext) => void {
  const {length, ranges} = into;
  return parser => {
    const {text} = parser.constructs;
    let isKnown = true;
    for (const code in text) {
      const value = text[code];
      for (const construct of Array.isArray(value) ? value : [value]) {
        const name = construct && construct.name;
        // CommonMark's `autolink` is the one in angle brackets.
        if (
          construct &&
          (LITERAL_STARTS.includes(Number(code)) ||
            (typeof name === 'string' &&
              name !== 'autolink' &&
              /autolink/i.test(name)))
        ) {
          isKnown &&= isKnownLiteral(name);
        }
      }
    }
    into.isKnown = isKnown;
    const tracked = new WeakSet<Effects>();
    const attempts: AttemptRead[] = [];
    const track = (construct: Construct): Construct =>
      isRecordedLiteral(construct.name)
        ? inheriting(construct, {
            tokenize(effects, ok, nok) {
              const now = () => this.now().offset;
              if (!tracked.has(effects)) {
                tracked.add(effects);
                const {consume} = effects;
                effects.consume = code => {
                  if (attempts.length > 0) {
                    readInAttempts(attempts, now());
                  }
                  consume(code);
                };
              }
              const start = now();
              const attempt = {max: start - 1};
              attempts.push(attempt);
              const end = () => {
                const max = endAttempt(attempts, attempt);
                const from = Math.max(0, start);
                const to = Math.min(length, Math.max(max + 1, now()) + 1);
                ranges.push([from, to]);
              };
              return construct.tokenize.call(
                this,
                effects,
                code => {
                  end();
                  return ok(code);
                },
                code => {
                  end();
                  return nok(code);
                },
              );
            },
          })
        : construct;
    for (const code in text) {
      const value = text[code];
      text[code] = Array.isArray(value)
        ? value.map(track)
        : value
          ? track(value)
          : value;
    }
  };
}
