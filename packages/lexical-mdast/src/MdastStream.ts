/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {CompiledMdast, MdastNode} from './types';
import type {LexicalNode} from 'lexical';
import type {
  Blockquote,
  Code,
  Heading,
  HtmlInlineRun,
  List,
  PhrasingContent,
  ThematicBreak,
} from 'mdast';

import isCjkCharacter from '@lexical/internal/isCjkCharacter';
import {fromMarkdown} from 'mdast-util-from-markdown';

import {createNodeImporter} from './MdastImport';

export type MdastBlockMatch =
  | {kind: 'heading'; node: Heading; markerLength: number}
  | {kind: 'blockquote'; node: Blockquote; markerLength: number}
  | {kind: 'list'; node: List; markerLength: number}
  | {kind: 'code'; node: Code; markerLength: number}
  | {kind: 'thematicBreak'; node: ThematicBreak; markerLength: number};

/**
 * Returns the offset of the first content character inside a block construct,
 * i.e. the length of the leading block marker (`"## "`, `"- "`, `"> "`, ...).
 * When the construct has no content yet (the user has only typed the marker)
 * the whole `line` is the marker.
 *
 * The walk descends through *container* levels only (blockquote -> paragraph,
 * list -> listItem -> paragraph) and stops at the first inline child of a
 * paragraph or heading — descending further would treat inline delimiters
 * (`**`, `[`, `` ` ``) as part of the block marker.
 */
function contentStartOffset(node: MdastNode, line: string): number {
  let current: MdastNode = node;
  for (;;) {
    if (current.type === 'heading' || current.type === 'paragraph') {
      const first = current.children[0];
      return first && first.position && first.position.start.offset != null
        ? first.position.start.offset
        : line.length;
    }
    if (!('children' in current) || current.children.length === 0) {
      return line.length;
    }
    current = current.children[0];
  }
}

// Scripts written without spaces between words, beside the CJK of the
// CJK-friendly amendment: those Unicode breaks into words by dictionary
// (Line_Break=SA). Matched by script, not by script extension, which also
// takes in letters other scripts share, such as the apostrophe U+02BC.
const UNSPACED_SCRIPT =
  /[\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\p{sc=Tai_Le}\p{sc=New_Tai_Lue}\p{sc=Tai_Tham}\p{sc=Tai_Viet}\p{sc=Ahom}]/u;
// A letter or a decimal digit: a number such as ① or ½ is not in a word.
const WORD_CHARACTER = /[\p{L}\p{Nd}]/u;
const MARK = /\p{M}/u;
// An emoji presentation selector or an enclosing mark (a keycap) makes the
// character before it a symbol.
const SYMBOL_MARK = /[\uFE0F\p{Me}]/u;

/**
 * Whether the character before `offset` in `value` is inside a word of a
 * script written with spaces between words: a letter or decimal digit of any
 * script but CJK and those Unicode breaks by dictionary (Thai, Lao, Khmer,
 * Myanmar and the other Tai scripts), with any marks after it. A character
 * that an emoji presentation selector or a keycap follows is a symbol instead.
 */
function followsWordCharacter(value: string, offset: number): boolean {
  let end = offset;
  while (end > 0) {
    const code = value.charCodeAt(end - 1);
    const start =
      code >= 0xdc00 && code <= 0xdfff && end > 1 ? end - 2 : end - 1;
    const character = value.slice(start, end);
    if (!MARK.test(character)) {
      return (
        WORD_CHARACTER.test(character) &&
        !isCjkCharacter(character) &&
        !UNSPACED_SCRIPT.test(character)
      );
    }
    if (SYMBOL_MARK.test(character)) {
      return false;
    }
    end = start;
  }
  return false;
}

/**
 * Whether `node` is a `__` run around one word of ASCII letters, digits and
 * underscores. CommonMark reads `__init__` as a bold "init", but typed it is
 * more often a name, like Python's `__init__`.
 */
function isTypedName(
  node: HtmlInlineRun | PhrasingContent,
  value: string,
): boolean {
  if (
    node.type !== 'strong' ||
    !node.position ||
    value[node.position.start.offset ?? 0] !== '_' ||
    node.children.length !== 1
  ) {
    return false;
  }
  const only = node.children[0];
  return only.type === 'text' && /^[A-Za-z0-9_]+$/.test(only.value);
}

/**
 * Turns each name (see `isTypedName`) inside `node` back into the text that
 * was typed, so `*the __init__*` keeps its underscores when its emphasis
 * converts.
 */
function keepTypedNames(
  node: HtmlInlineRun | PhrasingContent,
  value: string,
): void {
  if (!('children' in node)) {
    return;
  }
  const children: (HtmlInlineRun | PhrasingContent)[] = node.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (
      isTypedName(child, value) &&
      child.position &&
      // `___word___` is one delimiter run (bold italic), not a name: its `__`
      // strong is flanked by the `_` of the surrounding emphasis. Leave it.
      !(
        value[(child.position.start.offset ?? 0) - 1] === '_' &&
        value[child.position.end.offset ?? 0] === '_'
      )
    ) {
      children[i] = {
        position: child.position,
        type: 'text',
        value: value.slice(
          child.position.start.offset,
          child.position.end.offset,
        ),
      };
    } else {
      keepTypedNames(child, value);
    }
  }
}

/**
 * `MarkdownStreamScanner` is the streaming heart of the shortcut engine. Each
 * keystroke feeds the growing line/inline buffer back through micromark (via
 * `mdast-util-from-markdown`), so shortcut recognition uses the *exact* same
 * grammar — and the same enabled extensions — as full-document import. There
 * is no second, divergent set of regular expressions to keep in sync.
 *
 * It is constructed from the {@link CompiledMdast} registry assembled by
 * {@link MdastExtension}, so it stays in lock-step with whatever feature
 * extensions are enabled — including the inline construct types and trigger
 * characters contributed via `inlineShortcutTypes` / `inlineShortcutTriggers`.
 */
export class MarkdownStreamScanner {
  private readonly compiled: CompiledMdast;
  private readonly importNode: (
    node: MdastNode,
    format: number,
  ) => LexicalNode[];
  /**
   * Whether the registry's grammar recognizes GFM task-list items (i.e.
   * `MdastTaskListExtension` contributed `gfmTaskListItem`). Probed by
   * parsing rather than configured, so it can never drift from the grammar.
   */
  readonly supportsTaskListItems: boolean;

  constructor(compiled: CompiledMdast) {
    this.compiled = compiled;
    this.importNode = createNodeImporter(compiled, '').$importNode;
    const probe = this.parse('- [x] a').children[0];
    this.supportsTaskListItems =
      probe != null &&
      probe.type === 'list' &&
      probe.children[0].checked === true;
  }

  /** Characters that can close an inline construct for this registry. */
  get inlineTriggers(): ReadonlySet<string> {
    return this.compiled.inlineShortcutTriggers;
  }

  private parse(value: string) {
    return fromMarkdown(value, {
      extensions: this.compiled.micromarkExtensions,
      mdastExtensions: this.compiled.mdastExtensions,
    });
  }

  /**
   * Materializes an mdast inline node into Lexical nodes using the same
   * import handlers as the full-document importer.
   */
  importInline(node: MdastNode): LexicalNode[] {
    return this.importNode(node, 0);
  }

  /**
   * Recognizes a block-level construct at the start of `line`. Returns the
   * matched construct together with the marker length, or `null`.
   */
  scanBlock(line: string): MdastBlockMatch | null {
    const match = this.scanBlockConstruct(line);
    if (match === null) {
      return null;
    }
    // A marker is on one line. Text holding a line break (a TextNode can hold
    // a newline when app code inserts one) can make an empty construct (a
    // rule, a fence, a heading or list item with no content) span the rest of
    // the text as its marker, and the lines after it would be stripped with
    // it. Blank lines before the construct are not part of it.
    const position = match.node.position;
    const start =
      position !== undefined && position.start.offset != null
        ? position.start.offset
        : 0;
    return /[\n\r]/.test(line.slice(start, match.markerLength)) ? null : match;
  }

  private scanBlockConstruct(line: string): MdastBlockMatch | null {
    if (line.trim() === '') {
      return null;
    }
    const first = this.parse(line).children[0];
    // Only offer shortcuts for constructs the registry can actually import:
    // in a granular setup (e.g. no blockquote extension) the syntax should
    // stay literal rather than materialize an unregistered node.
    if (!first || !this.compiled.importHandlers.has(first.type)) {
      return null;
    }
    switch (first.type) {
      case 'heading':
        return {
          kind: 'heading',
          markerLength: contentStartOffset(first, line),
          node: first,
        };
      case 'blockquote':
        return {
          kind: 'blockquote',
          markerLength: contentStartOffset(first, line),
          node: first,
        };
      case 'list':
        return {
          kind: 'list',
          markerLength: contentStartOffset(first, line),
          node: first,
        };
      case 'code':
        // A line indented four columns is indented code: it has no marker and
        // all of it is content, so it is not a shortcut, and Enter must not
        // strip it. An opening fence alone on its line has no content yet.
        if (first.value !== '') {
          return null;
        }
        // A code construct recognized from a single line is just the opening
        // fence (possibly with a language); the entire line is the marker.
        return {kind: 'code', markerLength: line.length, node: first};
      case 'thematicBreak':
        // A thematic break has no content: the entire line is the marker.
        return {kind: 'thematicBreak', markerLength: line.length, node: first};
      default:
        return null;
    }
  }

  /**
   * Recognizes an inline construct (emphasis, strong, strikethrough, inline
   * code, link, plus any registered `inlineShortcutTypes`) whose closing
   * delimiter falls exactly at the end of `value` (the text up to the caret).
   * Returns the mdast node, or `null`.
   */
  scanInline(value: string): PhrasingContent | null {
    if (value.length === 0) {
      return null;
    }
    const tree = this.parse(value);
    const lastBlock = tree.children[tree.children.length - 1];
    if (!lastBlock || lastBlock.type !== 'paragraph') {
      return null;
    }
    const last = lastBlock.children[lastBlock.children.length - 1];
    if (
      !last ||
      !last.position ||
      last.position.end.offset !== value.length ||
      !this.compiled.inlineShortcutTypes.has(last.type)
    ) {
      return null;
    }
    // CommonMark reads `__init__` as a bold "init", but a `__` run around one
    // word of ASCII letters, digits and underscores is more often a name, like
    // Python's `__init__`, so typed it stays as typed. `**word**`,
    // `__two words__` and `_word_` still convert. Inside another construct it
    // stays as typed too (see `keepTypedNames` below).
    if (isTypedName(last, value)) {
      return null;
    }
    // Guard against firing mid-delimiter: while typing `**bold*` the parser
    // briefly sees emphasis (`*bold*`) closing at the caret with a stray `*`
    // in front. If the opening delimiter is immediately preceded by the same
    // delimiter character, defer until the user finishes the longer run.
    const start = last.position.start.offset ?? 0;
    const openChar = value[start];
    if (
      start > 0 &&
      value[start - 1] === openChar &&
      this.compiled.inlineShortcutTriggers.has(openChar)
    ) {
      return null;
    }
    // CommonMark also opens a `*` or `~` run inside a word, so `2*3*4` and
    // `x*y*z` read as emphasis. Typed, they are math or names, so emphasis,
    // strong and strikethrough convert only at the start of a word. (`_` runs
    // never open inside a word.) A letter or digit of any script counts, with
    // any marks after it (`café*x*`, `слово*курсив*`), except in scripts
    // written without spaces between words, such as Chinese, Japanese or
    // Thai, where it still converts.
    if (
      (last.type === 'emphasis' ||
        last.type === 'strong' ||
        last.type === 'delete') &&
      followsWordCharacter(value, start)
    ) {
      return null;
    }
    keepTypedNames(last, value);
    return last;
  }
}
