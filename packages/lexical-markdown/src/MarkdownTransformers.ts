/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createCodeNode, $isCodeNode, CodeNode} from '@lexical/code-core';
import {
  $createLinkNode,
  $isAutoLinkNode,
  $isLinkNode,
  LinkNode,
} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $isBlockListItemNode,
  $isListItemContinuation,
  $isListItemNode,
  $isListNode,
  ListItemNode,
  ListNode,
  type ListType,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteContainerNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteContainerNode,
  $isQuoteNode,
  HeadingNode,
  type HeadingTagType,
  QuoteContainerNode,
  QuoteNode,
} from '@lexical/rich-text';
import {$sliceSelectedTextNodeContent} from '@lexical/selection';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $generateNodesFromRawText,
  $getState,
  $isElementNode,
  $isLineBreakNode,
  $isNodeSelection,
  $isParagraphNode,
  $isTextNode,
  $setState,
  type BaseSelection,
  createState,
  type ElementNode,
  type Klass,
  type LexicalNode,
  type LineBreakNode,
  type TextFormatType,
  type TextNode,
} from 'lexical';

import {scanCodeSpans} from './importTextFormatTransformer';
import {
  isEmptyParagraph,
  isEscaped,
  toCharacterReference,
  unescapeText,
} from './utils';

export type Transformer =
  | ElementTransformer
  | MultilineElementTransformer
  | TextFormatTransformer
  | TextMatchTransformer;

export type ElementTransformer = {
  dependencies: Klass<LexicalNode>[];
  /**
   * `export` is called when the `$convertToMarkdownString` is called to convert the editor state into markdown.
   *
   * @param selection - Optional selection to filter exported content. When provided, only selected content should be included.
   * @return return null to cancel the export, even though the regex matched. Lexical will then search for the next transformer.
   */
  export: (
    node: LexicalNode,
    // eslint-disable-next-line no-shadow
    traverseChildren: (node: ElementNode) => string,
    selection?: BaseSelection | null,
    /**
     * Exports the children of `node` as blocks, each with the element
     * transformers of the export and separated by a blank line: what a node
     * that holds blocks (a quote container) writes, where `traverseChildren`
     * writes one line of inline content. Not given by callers written before
     * it existed, so check for it.
     */
    // eslint-disable-next-line no-shadow
    traverseBlocks?: (node: ElementNode) => string,
  ) => string | null;
  regExp: RegExp;
  /**
   * `replace` is called when markdown is imported or typed in the editor
   *
   * @return return false to cancel the transform, even though the regex matched. Lexical will then search for the next transformer.
   */
  replace: (
    parentNode: ElementNode,
    children: LexicalNode[],
    match: string[],
    /**
     * Whether the match is from an import operation (e.g. through `$convertFromMarkdownString`) or not (e.g. through typing in the editor).
     */
    isImport: boolean,
  ) => boolean | void;
  type: 'element';
  /**
   * When set, `registerMarkdownShortcuts` may run this transformer from `KEY_ENTER_COMMAND`
   * at end-of-line without requiring a trailing space (the update listener still uses the
   * space after the markdown token). Omit or false to disable Enter-triggered shortcuts.
   */
  triggerOnEnter?: boolean;
};

export type MultilineElementTransformer = {
  /**
   * Use this function to manually handle the import process, once the `regExpStart` has matched successfully.
   * Without providing this function, the default behavior is to match until `regExpEnd` is found, or until the end of the document if `regExpEnd.optional` is true.
   *
   * @returns a tuple or null. The first element of the returned tuple is a boolean indicating if a multiline element was imported. The second element is the index of the last line that was processed. If null is returned, the next multilineElementTransformer will be tried. If undefined is returned, the default behavior will be used.
   */
  handleImportAfterStartMatch?: (args: {
    lines: string[];
    rootNode: ElementNode;
    startLineIndex: number;
    startMatch: RegExpMatchArray;
    transformer: MultilineElementTransformer;
  }) => [boolean, number] | null | undefined;
  dependencies: Klass<LexicalNode>[];
  /**
   * `export` is called when the `$convertToMarkdownString` is called to convert the editor state into markdown.
   *
   * @param selection - Optional selection to filter exported content. When provided, only selected content should be included.
   * @return return null to cancel the export, even though the regex matched. Lexical will then search for the next transformer.
   */
  export?: (
    node: LexicalNode,
    // eslint-disable-next-line no-shadow
    traverseChildren: (node: ElementNode) => string,
    selection?: BaseSelection | null,
    /**
     * Exports the children of `node` as blocks; see
     * {@link ElementTransformer}'s `export`. Not given by callers written
     * before it existed, so check for it.
     */
    // eslint-disable-next-line no-shadow
    traverseBlocks?: (node: ElementNode) => string,
  ) => string | null;
  /**
   * This regex determines when to start matching
   */
  regExpStart: RegExp;
  /**
   * This regex determines when to stop matching. Anything in between regExpStart and regExpEnd will be matched
   */
  regExpEnd?:
    | RegExp
    | {
        /**
         * Whether the end match is optional. If true, the end match is not required to match for the transformer to be triggered.
         * The entire text from regexpStart to the end of the document will then be matched.
         */
        optional?: true;
        regExp: RegExp;
      };
  /**
   * `replace` is called only when markdown is imported in the editor, not when it's typed
   *
   * @return return false to cancel the transform, even though the regex matched. Lexical will then search for the next transformer.
   */
  replace: (
    rootNode: ElementNode,
    /**
     * During markdown shortcut transforms, children nodes may be provided to the transformer. If this is the case, no `linesInBetween` will be provided and
     * the children nodes should be used instead of the `linesInBetween` to create the new node.
     */
    children: LexicalNode[] | null,
    startMatch: string[],
    endMatch: string[] | null,
    /**
     * linesInBetween includes the text between the start & end matches, split up by lines, not including the matches themselves.
     * This is null when the transformer is triggered through markdown shortcuts (by typing in the editor)
     */
    linesInBetween: string[] | null,
    /**
     * Whether the match is from an import operation (e.g. through `$convertFromMarkdownString`) or not (e.g. through typing in the editor).
     */
    isImport: boolean,
  ) => boolean | void;
  type: 'multiline-element';
};

export type TextFormatTransformer = Readonly<{
  format: readonly TextFormatType[];
  tag: string;
  intraword?: boolean;
  type: 'text-format';
}>;

export type TextMatchTransformer = Readonly<{
  dependencies: Klass<LexicalNode>[];
  /**
   * Determines how a node should be exported to markdown. Return null when
   * this transformer does not export `node`.
   *
   * Markdown export may also call this with placeholder callbacks only to learn
   * whether the transformer writes `node` in its own syntax (to decide which
   * neighbouring brackets to escape), so it should have no side effects.
   */
  export?: (
    node: LexicalNode,
    // eslint-disable-next-line no-shadow
    exportChildren: (node: ElementNode) => string,
    // eslint-disable-next-line no-shadow
    exportFormat: (node: TextNode, textContent: string) => string,
  ) => string | null;
  /**
   * This regex determines what text is matched during markdown imports
   */
  importRegExp?: RegExp;
  /**
   * This regex determines what text is matched for markdown shortcuts while typing in the editor
   */
  regExp: RegExp;
  /**
   * Determines how the matched markdown text should be transformed into a node during the markdown import process
   *
   * @returns nothing, or a TextNode that may be a child of the new node that is created.
   * If a TextNode is returned, text format matching will be applied to it (e.g. bold, italic, etc.)
   */
  replace?: (node: TextNode, match: RegExpMatchArray) => void | TextNode;
  /**
   * For import operations, this function can be used to determine the end index of the match, after `importRegExp` has matched.
   * Without this function, the end index will be determined by the length of the match from `importRegExp`. Manually determining the end index can be useful if
   * the match from `importRegExp` is not the entire text content of the node. That way, `importRegExp` can be used to match only the start of the node, and `getEndIndex`
   * can be used to match the end of the node.
   *
   * @returns The end index of the match, or false if the match was unsuccessful and a different transformer should be tried.
   */
  getEndIndex?: (node: TextNode, match: RegExpMatchArray) => number | false;
  /**
   * Single character that allows the transformer to trigger when typed in the editor. This does not affect markdown imports outside of the markdown shortcut plugin.
   * If the trigger is matched, the `regExp` will be used to match the text in the second step.
   */
  trigger?: string;
  type: 'text-match';
}>;

const ORDERED_LIST_REGEX = /^(\s*)(\d{1,})\.\s/;
const UNORDERED_LIST_REGEX = /^(\s*)[-*+]\s/;
const CHECK_LIST_REGEX = /^(\s*)(?:[-*+]\s)?\s?(\[(\s|x)?\])\s/i;
const HEADING_REGEX = /^(#{1,6})\s/;
const isSpaceOrTab = (c: string) => c === ' ' || c === '\t';

function findHeadingClosingSequence(
  text: string,
): {hashEnd: number; trimStart: number} | null {
  let end = text.length;
  while (end > 0 && isSpaceOrTab(text[end - 1])) {
    end--;
  }
  let start = end;
  while (start > 0 && text[start - 1] === '#') {
    start--;
  }
  if (start === end || (start > 0 && !isSpaceOrTab(text[start - 1]))) {
    return null;
  }
  let trimStart = start;
  while (trimStart > 0 && isSpaceOrTab(text[trimStart - 1])) {
    trimStart--;
  }
  return {hashEnd: end, trimStart};
}

function stripHeadingClosingSequence(text: string): string {
  const match = findHeadingClosingSequence(text);
  return match === null ? text : text.slice(0, match.trimStart);
}

function escapeHeadingClosingSequence(text: string): string {
  const match = findHeadingClosingSequence(text);
  if (match === null) {
    return text;
  }
  return text.slice(0, match.hashEnd - 1) + '\\#' + text.slice(match.hashEnd);
}
const QUOTE_REGEX = /^>\s/;
const QUOTE_BLANK_LINE_REGEX = /^>\s*$/;
/**
 * Whether `line` is a blank line of the quote `previous` is in: `>` alone (its
 * space trimmed) right after a quote line.
 */
function isBlankQuoteLine(line: string, previous: string | undefined): boolean {
  return (
    QUOTE_BLANK_LINE_REGEX.test(line) &&
    previous !== undefined &&
    previous.startsWith('>')
  );
}

/** A quote line, `>` and a space or `>` alone (see $replaceWithQuote). */
const QUOTE_LINE_REGEX = /^>(\s|$)/;
const CODE_START_REGEX = /^([ \t]*`{3,})([\w-]+)?[ \t]?/;
const CODE_END_REGEX = /^[ \t]*`{3,}$/;
const CODE_SINGLE_LINE_REGEX =
  /^[ \t]*```[^`]+(?:(?:`{1,2}|`{4,})[^`]+)*```(?:[^`]|$)/;
const TABLE_ROW_REG_EXP = /^(?:\|)(.+)(?:\|)\s?$/;

/**
 * Whether `line` is a Markdown table delimiter row such as `| --- | :--: |`.
 *
 * This is the linear-time equivalent of `/^(\| ?:?-*:? ?)+\|\s?$/`. That
 * pattern nests `-*` inside a `(...)+` group, a shape that backtracking regexp
 * engines (e.g. Safari/JavaScriptCore) may run in super-linear time. A manual
 * scan is guaranteed O(n).
 */
export function isTableRowDivider(line: string): boolean {
  // Must start with a leading pipe.
  if (line[0] !== '|') {
    return false;
  }
  const {length} = line;
  let i = 1;
  let cells = 0;
  // Each iteration consumes one ` ?:?-*:? ?\|` cell-and-pipe unit. Cell
  // characters (space, colon, dash) are disjoint from the `|` delimiter, so a
  // greedy scan never needs to backtrack.
  while (i < length) {
    let j = i;
    if (line[j] === ' ') {
      j++;
    }
    if (line[j] === ':') {
      j++;
    }
    while (line[j] === '-') {
      j++;
    }
    if (line[j] === ':') {
      j++;
    }
    if (line[j] === ' ') {
      j++;
    }
    if (line[j] !== '|') {
      break;
    }
    cells++;
    i = j + 1;
  }
  // Require at least one cell, then an optional single trailing whitespace
  // character (`\s?`) before the end of the line (`$`).
  return (
    cells > 0 && (i === length || (i === length - 1 && /\s/.test(line[i])))
  );
}
const TAG_START_REGEX = /^<[a-z_][\w-]*(?:\s[^<>]*)?\/?>/i;
const TAG_END_REGEX = /^<\/[a-z_][\w-]*\s*>/i;
const ENDS_WITH = (regex: RegExp) =>
  new RegExp(`(?:${regex.source})$`, regex.flags);

export const listMarkerState = createState('mdListMarker', {
  parse: v => (typeof v === 'string' && /^[-*+]$/.test(v) ? v : '-'),
  resetOnCopyNode: true,
});

export const codeFenceState = createState('mdCodeFence', {
  parse: val => {
    if (typeof val === 'string' && /^`{3,}$/.test(val)) {
      return val;
    }
    return '```';
  },
  resetOnCopyNode: true,
});

/**
 * The info-string tail after a fenced code block's language (e.g. `title="x"`
 * in ```` ```js title="x" ````). `CodeNode` models only the language, so the
 * rest is kept here to survive the round trip.
 */
export const codeMetaState = createState('mdCodeMeta', {
  parse: val => (typeof val === 'string' ? val : ''),
  resetOnCopyNode: true,
});

export type MarkdownHardLineBreak = string;

export const hardLineBreakState = createState('mdHardLineBreak', {
  parse: (val): MarkdownHardLineBreak => {
    if (typeof val === 'string' && /^(\\| {2,})$/.test(val)) {
      return val;
    }
    return '';
  },
  resetOnCopyNode: true,
});

export function parseMarkdownHardLineBreak(
  line: string,
): [string, MarkdownHardLineBreak] | null {
  if (line.endsWith('\\')) {
    // A trailing backslash is a hard line break only when it is not itself
    // escaped. `foo\\` is an escaped backslash — a literal `\` followed by an
    // ordinary (soft) line ending — so only an odd-length run counts.
    // https://spec.commonmark.org/0.31.2/#backslash-escapes
    let backslashes = 0;
    for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i--) {
      backslashes++;
    }
    return backslashes % 2 === 1 ? [line.slice(0, -1), '\\'] : null;
  }

  const spaces = line.match(/^(.*?\S)( {2,})$/);
  return spaces ? [spaces[1], spaces[2]] : null;
}

function hasNonWhitespaceContentOnLine(
  children: LexicalNode[],
  endIndex: number,
): boolean {
  for (let i = endIndex - 1; i >= 0; i--) {
    if ($isLineBreakNode(children[i])) {
      return false;
    }
    if (/\S/.test(children[i].getTextContent())) {
      return true;
    }
  }
  return false;
}

function $extractMarkdownHardLineBreakMarker(
  previousNode: ElementNode,
): MarkdownHardLineBreak | null {
  const children = previousNode.getChildren();
  const lastChildIndex = children.length - 1;
  const lastChild = children[lastChildIndex];

  if (!$isTextNode(lastChild)) {
    return null;
  }

  const lastText = lastChild.getTextContent();
  const hardLineBreak = parseMarkdownHardLineBreak(lastText);

  if (hardLineBreak !== null) {
    const [text, marker] = hardLineBreak;
    lastChild.setTextContent(text);
    return marker;
  }

  if (
    /^ {2,}$/.test(lastText) &&
    hasNonWhitespaceContentOnLine(children, lastChildIndex)
  ) {
    lastChild.setTextContent('');
    return lastText;
  }

  return null;
}

export function $createMarkdownLineBreakNode(
  previousNode: ElementNode,
): LineBreakNode {
  const lineBreakNode = $createLineBreakNode();
  const hardLineBreak = $extractMarkdownHardLineBreakMarker(previousNode);

  if (hardLineBreak !== null) {
    $setState(lineBreakNode, hardLineBreakState, hardLineBreak);
  }

  return lineBreakNode;
}

/**
 * Block-level shortcuts convert by replacing the enclosing block, which
 * discards it. A QuoteNode holds inline content, so there is nowhere to nest
 * the new block and the quote would simply be lost. Import already refuses:
 * `$convertFromMarkdownString('> # x')` keeps the quote and leaves `# x` as
 * literal text, so the shortcut declines too rather than dropping the quote
 * out from under the caret. See #7407.
 */
function $isUnreplaceableBlock(parentNode: ElementNode): boolean {
  return $isQuoteNode(parentNode);
}

/**
 * CommonMark: "If the leading code fence is indented N spaces, then up to N
 * spaces of indentation are removed from each line of the content (if
 * present)." https://spec.commonmark.org/0.31.2/#fenced-code-blocks
 */
function stripFenceIndent(line: string, indent: number): string {
  let index = 0;
  while (index < indent && (line[index] === ' ' || line[index] === '\t')) {
    index++;
  }
  return line.slice(index);
}

/**
 * Attaches the opening fence's info-string tail to the `CodeNode` that
 * `CODE.replace` just appended. `replace` takes the match rather than the
 * source line, so the tail is applied here, where the line is in hand.
 */
function $setCodeMeta(parentNode: ElementNode, meta: string): void {
  const codeNode = parentNode.getLastChild();
  if (meta && $isCodeNode(codeNode)) {
    $setState(codeNode, codeMetaState, meta);
  }
}

/** @__NO_SIDE_EFFECTS__ */
const createBlockNode = (
  createNode: (match: string[]) => ElementNode,
): ElementTransformer['replace'] => {
  return (parentNode, children, match, isImport) => {
    const node = createNode(match);
    node.append(...children);
    parentNode.replace(node);
    if (!isImport) {
      node.select(0, 0);
    }
  };
};

// Amount of spaces that define indentation level
// TODO: should be an option
const LIST_INDENT_SIZE = 4;

function getIndent(whitespaces: string): number {
  const tabs = whitespaces.match(/\t/g);
  const spaces = whitespaces.match(/ /g);

  let indent = 0;

  if (tabs) {
    indent += tabs.length;
  }

  if (spaces) {
    indent += Math.floor(spaces.length / LIST_INDENT_SIZE);
  }

  return indent;
}

/**
 * The column the text after `whitespaces` starts at, expanding a tab to the
 * next multiple of `LIST_INDENT_SIZE` the way CommonMark does.
 */
function getColumn(whitespaces: string): number {
  let column = 0;
  for (const char of whitespaces) {
    column +=
      char === '\t' ? LIST_INDENT_SIZE - (column % LIST_INDENT_SIZE) : 1;
  }
  return column;
}

/**
 * The content columns of the list levels the lines placed so far have left
 * open, outermost first, or null outside a markdown import.
 *
 * A sublist is measured against the column where its parent item's content
 * begins rather than against a fixed number of spaces: that is what lets
 * `1. a` take a three-space sublist while `- a` takes a two-space one, and
 * what keeps two items written at the same column siblings even when that
 * column is deep enough to have opened a level.
 *
 * Only the line that opened a level knows the column it was written at, and
 * nothing in the tree records it afterwards, so the columns are carried from
 * line to line for the length of one import. A shortcut typed into an editor
 * is a line on its own with no such run behind it and keeps reading its indent
 * as a fixed `LIST_INDENT_SIZE` per level, which is the step `$listExport`
 * writes and the one the toolbar and Tab indent by.
 */
let importListColumns: number[] | null = null;
let importJoinsLooseLists = false;

/**
 * Run `fn` with the columns of a single markdown import tracked across the
 * lines it places. Restores whatever was being tracked around it, so an import
 * that runs inside another one does not disturb it.
 *
 * `joinLooseLists` reads a blank line between list lines as making the list
 * loose rather than ending it. An import that preserves new lines keeps blank
 * paragraphs as content, so there a blank line closes the list like any other
 * block.
 *
 * @internal
 */
export function withListIndentColumns<T>(
  joinLooseLists: boolean,
  fn: () => T,
): T {
  const previousColumns = importListColumns;
  const previousJoins = importJoinsLooseLists;
  importListColumns = [];
  importJoinsLooseLists = joinLooseLists;
  try {
    return fn();
  } finally {
    importListColumns = previousColumns;
    importJoinsLooseLists = previousJoins;
  }
}

/**
 * Strips `column` columns of indentation from `line` (fewer where it has
 * fewer), a tab counted as CommonMark counts it.
 */
export function stripColumns(line: string, column: number): string {
  let at = 0;
  let i = 0;
  while (i < line.length && at < column) {
    const char = line[i];
    if (char === ' ') {
      at++;
    } else if (char === '\t') {
      const next = at + LIST_INDENT_SIZE - (at % LIST_INDENT_SIZE);
      if (next > column) {
        // Part of the tab is left as spaces.
        return ' '.repeat(next - column) + line.slice(i + 1);
      }
      at = next;
    } else {
      break;
    }
    i++;
  }
  return line.slice(i);
}

/**
 * During an import into an editor whose list items hold blocks
 * (`ListItemBlocksExtension`), the list item a line belongs to as a block
 * of its own, and the column its content starts at: a line that is not a
 * list line, indented at least to the content column of an open item (the
 * deepest one it reaches), as CommonMark nests a block in a list item. A
 * line indented under an item that its sublist follows belongs to that item
 * after its sublist: it goes in a new item after the sublist's (see
 * `$isListItemContinuation`), since a nested list is all the item that
 * holds it holds. Null for any other line, and in an editor whose list
 * items hold their text directly.
 *
 * @internal
 */
export function $listItemForIndentedLine(
  rootNode: ElementNode,
  lineText: string,
): {item: ListItemNode; column: number} | null {
  const columns = importListColumns;
  if (
    columns === null ||
    columns.length === 0 ||
    lineText.trim() === '' ||
    UNORDERED_LIST_REGEX.test(lineText) ||
    ORDERED_LIST_REGEX.test(lineText) ||
    CHECK_LIST_REGEX.test(lineText)
  ) {
    return null;
  }
  const column = getColumn((lineText.match(/^[ \t]*/) || [''])[0]);
  if (column < columns[0]) {
    return null;
  }
  let top = rootNode.getLastChild();
  if (importJoinsLooseLists) {
    while (top !== null && isEmptyParagraph(top)) {
      top = top.getPreviousSibling();
    }
  }
  if (!$isListNode(top)) {
    return null;
  }
  let list: ListNode = top;
  let depth = 0;
  for (;;) {
    const last = list.getLastChild();
    const nested = $isListItemNode(last) ? last.getFirstChild() : null;
    if (
      !$isListNode(nested) ||
      depth + 1 >= columns.length ||
      column < columns[depth + 1]
    ) {
      break;
    }
    list = nested;
    depth++;
  }
  const last = list.getLastChild();
  if (!$isListItemNode(last) || !$isBlockListItemNode(last)) {
    return null;
  }
  if (!$isListNode(last.getFirstChild())) {
    return {column: columns[depth], item: last};
  }
  // The item before the sublist's holds the line, after its sublist.
  const before = last.getPreviousSibling();
  if (!$isListItemNode(before) || $isListNode(before.getFirstChild())) {
    return null;
  }
  const continuation = $createListItemNode(before.getChecked());
  continuation.append($createParagraphNode());
  last.insertAfter(continuation);
  return {column: columns[depth], item: continuation};
}

/**
 * The indent `whitespaces` names given the levels open above it: the innermost
 * level whose content column it reaches, or 0 when it reaches none of them.
 */
function getColumnIndent(
  columns: readonly number[],
  whitespaces: string,
): number {
  const column = getColumn(whitespaces);
  for (let i = columns.length - 1; i >= 0; i--) {
    if (column >= columns[i]) {
      return i + 1;
    }
  }
  return 0;
}

/**
 * The column this line opens its content at: where the matched marker ends,
 * with tabs expanded, so `-\ta` opens at the tab stop and not two columns in.
 * A check list item is marked by its bullet — the `[ ]` is content — so
 * `- [ ] a` opens where `- a` does. Capped one `LIST_INDENT_SIZE` past the
 * marker so that the indent `$listExport` writes always nests: a sublist of
 * `100. ` is exported with four spaces, short of that marker's real content
 * column.
 */
function getContentColumn(match: string[], listType: ListType): number {
  let prefix = match[0];
  if (listType === 'check') {
    const bullet = prefix.slice(match[1].length).match(/^[-*+]\s/);
    if (bullet) {
      prefix = match[1] + bullet[0];
    }
  }
  return Math.min(getColumn(prefix), getColumn(match[1]) + LIST_INDENT_SIZE);
}

/**
 * Record the content column that this line leaves open for the lines below it,
 * closing the levels it stepped back out of.
 */
function setOpenColumn(
  columns: number[],
  indent: number,
  match: string[],
  listType: ListType,
): void {
  // An indent read from `getIndent` rather than from the columns can name a
  // level no line of this import opened, so any gap below it is filled with
  // the fixed step that reading assumed.
  for (let i = columns.length; i < indent; i++) {
    columns[i] = (i + 1) * LIST_INDENT_SIZE;
  }
  columns.length = indent;
  columns[indent] = getContentColumn(match, listType);
}

/** @__NO_SIDE_EFFECTS__ */
const listReplace = (listType: ListType): ElementTransformer['replace'] => {
  return (parentNode, children, match, isImport) => {
    if (
      $isHeadingNode(parentNode) ||
      (!isImport && $isUnreplaceableBlock(parentNode))
    ) {
      return false;
    }

    const previousNode = parentNode.getPreviousSibling();
    const nextNode = parentNode.getNextSibling();
    const listItem = $createListItemNode(
      // CHECK_LIST_REGEX matches case-insensitively, so `[X]` is checked too.
      listType === 'check' ? /^x$/i.test(match[3] || '') : undefined,
    );
    const firstMatchChar = match[0].trim()[0];
    const listMarker =
      (listType === 'bullet' || listType === 'check') &&
      firstMatchChar === listMarkerState.parse(firstMatchChar)
        ? firstMatchChar
        : undefined;
    // A block of another kind closes every level above this line. Blank lines
    // do not: they only make the list loose, and a blank line must not decide
    // how the line after it is read, or the same sublist would be read one way
    // written tightly and another written with a blank line before it. So the
    // line is measured against, and placed into, the list it follows across
    // any blank lines, and the levels close only when the nearest block that
    // is not one is no longer the list itself. Outside such an import — a
    // typed shortcut, or an import that keeps its blank lines as content — a
    // blank line above the line is a block like any other.
    const columns = importListColumns;
    let precedingBlock = previousNode;
    if (columns !== null) {
      if (importJoinsLooseLists) {
        while (precedingBlock !== null && isEmptyParagraph(precedingBlock)) {
          precedingBlock = precedingBlock.getPreviousSibling();
        }
      }
      if (!$isListNode(precedingBlock)) {
        columns.length = 0;
      }
    }
    const indent =
      columns === null || columns.length === 0
        ? getIndent(match[1])
        : getColumnIndent(columns, match[1]);
    if ($isListNode(nextNode) && nextNode.getListType() === listType) {
      const firstChild = nextNode.getFirstChild();
      if (firstChild !== null) {
        firstChild.insertBefore(listItem);
      } else {
        // should never happen, but let's handle gracefully, just in case.
        nextNode.append(listItem);
      }
      // The new list item lands at index 0, so the typed number becomes the
      // list's starting value. #8677. An indented item only passes through —
      // `setIndent` below moves it into a sublist — so its number belongs to
      // that sublist, not to the list it leaves.
      if (listType === 'number' && indent === 0) {
        nextNode.setStart(Number(match[2]));
      }
      parentNode.remove();
    } else if (
      $isListNode(precedingBlock) &&
      (precedingBlock.getListType() === listType || indent > 0)
    ) {
      // An item of the same type continues the list, and inherits the
      // existing sequence — the typed number is intentionally ignored. An
      // indented item of another type belongs inside it too: it is appended
      // at the top level here, `setIndent` below moves it to its level, and a
      // list of the right type is spliced in once the level it lands in is
      // known.
      precedingBlock.append(listItem);
      parentNode.remove();
    } else {
      const list = $createListNode(
        listType,
        listType === 'number' ? Number(match[2]) : undefined,
      );
      list.append(listItem);
      parentNode.replace(list);
    }
    listItem.append(...children);
    if (!isImport) {
      listItem.select(0, 0);
    }
    if (indent) {
      listItem.setIndent(indent);
      $retypeNestedList(listItem, listType, match);
    }
    // The marker belongs to the list the item actually ends up in, which is
    // only known once it has been indented and retyped.
    const listNode = listItem.getParent();
    if (listMarker && $isListNode(listNode)) {
      $setState(listNode, listMarkerState, listMarker);
    }
    if (columns !== null) {
      setOpenColumn(columns, indent, match, listType);
    }
  };
};

/**
 * `setIndent` nests an item by copying the list it is in, so an item whose
 * type differs from the list above it lands in a nested list of the wrong
 * type. Split it out into a list of its own type, in place, so that a sublist
 * can change type the way CommonMark lets it — `1. a` may be followed by an
 * indented `- b`, and that by an indented `- [ ] c`.
 */
function $retypeNestedList(
  listItem: ListItemNode,
  listType: ListType,
  match: string[],
): void {
  const nestedList = listItem.getParent();
  if (!$isListNode(nestedList) || nestedList.getListType() === listType) {
    return;
  }
  const wrapper = nestedList.getParent();
  if (!$isListItemNode(wrapper)) {
    return;
  }
  const retypedList = $createListNode(
    listType,
    listType === 'number' ? Number(match[2]) : undefined,
  );
  // `setIndent` either appends the item to the nested list or puts it in
  // front of it, so the list of its own type belongs on whichever side of the
  // one it was placed in it already sits on.
  const isFirst = listItem.getPreviousSibling() === null;
  // `append` moves the item without disturbing the selection, which
  // `remove` would relocate to a sibling and leave there — the caret has to
  // stay in the item the shortcut just created.
  retypedList.append(listItem);
  const retypedWrapper = $createListItemNode();
  retypedWrapper.append(retypedList);
  if (isFirst) {
    wrapper.insertBefore(retypedWrapper);
  } else {
    wrapper.insertAfter(retypedWrapper);
  }
  if (nestedList.getChildrenSize() === 0) {
    wrapper.remove();
  }
}

/**
 * Whether `node` or a node in it is selected: a list item's child is its
 * text, or a block (its head among them, in a list item that holds blocks),
 * which a selection of text within it does not select itself.
 */
function $holdsSelection(node: LexicalNode, selection: BaseSelection): boolean {
  return (
    node.isSelected(selection) ||
    ($isElementNode(node) &&
      !node.isInline() &&
      node.getChildren().some(child => $holdsSelection(child, selection)))
  );
}

/**
 * Where the content of a list item starts after its marker, as CommonMark
 * reads it: after the number or bullet and one space. A task item's `[ ] `
 * is the start of its first paragraph (GFM), not part of the marker.
 */
function contentPrefixLength(prefix: string, listType: ListType): number {
  return listType === 'check' ? prefix.length - '[ ] '.length : prefix.length;
}

/**
 * The lines of `text`, Markdown of fenced code blocks only, without the
 * blank lines between the blocks: a fence ends its block, so the blocks
 * need none, and an import that keeps blank lines as content reads a block
 * after a blank line as one after the list. Blank lines in a block are kept.
 */
function joinFencedCodeBlocks(text: string): string[] {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    if (fence === null) {
      if (line === '') {
        continue;
      }
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      fence = open ? open[1] : null;
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (
        close &&
        close[1][0] === fence[0] &&
        close[1].length >= fence.length
      ) {
        fence = null;
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * The Markdown of the blocks a list item holds after its head (a list item
 * that holds blocks, see `ListItemBlocksExtension`), written under the item,
 * indented to `column`, where its content starts, as CommonMark nests a
 * block in a list item; the import reads them back into the item. Code
 * blocks only follow the item's line directly (a fence can interrupt a
 * paragraph, and so the list stays tight); any other block follows a blank
 * line, without which a paragraph would continue the item's text. Null when
 * there is nothing to write.
 */
function $exportListItemBlocks(
  listItemNode: ListItemNode,
  column: number,
  exportBlocks: ((node: ElementNode) => string) | undefined,
  selection: BaseSelection | null | undefined,
): string | null {
  if (
    exportBlocks === undefined ||
    !$isBlockListItemNode(listItemNode) ||
    listItemNode.getChildrenSize() < 2
  ) {
    return null;
  }
  const blocks = listItemNode.getChildren().slice(1);
  if (selection && !blocks.some(block => $holdsSelection(block, selection))) {
    return null;
  }
  // The export of the item's children leaves its head out: the head is the
  // item's line.
  const text = exportBlocks(listItemNode);
  if (!text) {
    return null;
  }
  const pad = ' '.repeat(column);
  const indent = (lines: string[]) =>
    lines.map(line => (line === '' ? line : pad + line)).join('\n');
  return blocks.every($isCodeNode)
    ? indent(joinFencedCodeBlocks(text))
    : '\n' + indent(text.split('\n'));
}

/**
 * Whether a list item that holds blocks is stored with a nested list first,
 * and then only lists, with at most one paragraph, not empty, after each: a
 * shape an edit of the item takes apart.
 */
function $holdsListsAndText(listItemNode: ListItemNode): boolean {
  return (
    $isBlockListItemNode(listItemNode) &&
    listItemNode
      .getChildren()
      .every(
        child =>
          $isListNode(child) ||
          ($isParagraphNode(child) &&
            !child.isEmpty() &&
            $isListNode(child.getPreviousSibling())),
      )
  );
}

const $listExport = (
  listNode: ListNode,
  exportChildren: (node: ElementNode) => string,
  depth: number,
  selection?: BaseSelection | null,
  exportBlocks?: (node: ElementNode) => string,
): string => {
  const output = [];
  const children = listNode.getChildren();
  let index = 0;
  // The column where the content of the last item written starts: an item
  // after its sublist that holds what that item held after the sublist (see
  // `$isListItemContinuation`) is written there.
  let lastColumn = 0;
  const indent = ' '.repeat(depth * LIST_INDENT_SIZE);
  for (const listItemNode of children) {
    if ($isListItemNode(listItemNode)) {
      const $getPrefix = () => {
        const listType = listNode.getListType();
        const listMarker = $getState(listNode, listMarkerState);
        const prefix =
          listType === 'number'
            ? `${listNode.getStart() + index}. `
            : listType === 'check'
              ? `${listMarker} [${listItemNode.getChecked() ? 'x' : ' '}] `
              : listMarker + ' ';
        lastColumn = indent.length + contentPrefixLength(prefix, listType);
        return indent + prefix;
      };
      const $exportText = (node: ElementNode) => {
        const text = exportChildren(node);
        return listNode.getListType() === 'number'
          ? text
          : text.replace(/^(\s{0,3}\d+)(\.\s)/, '$1\\$2');
      };
      if (
        $isListNode(listItemNode.getFirstChild()) &&
        (listItemNode.getChildrenSize() === 1 ||
          (index > 0 && $holdsListsAndText(listItemNode)))
      ) {
        // As an edit of the item leaves it: the lists nested in the item
        // before, and each paragraph an item. All in one item, they would come
        // after an empty line, which ends it.
        for (const child of listItemNode.getChildren()) {
          if (selection && !$holdsSelection(child, selection)) {
            continue;
          }
          if ($isListNode(child)) {
            const nestedResult = $listExport(
              child,
              exportChildren,
              depth + 1,
              selection,
              exportBlocks,
            );
            if (nestedResult) {
              output.push(nestedResult);
            }
          } else if ($isElementNode(child)) {
            output.push($getPrefix() + $exportText(child));
            index++;
          }
        }
        continue;
      }
      // Skip unselected list items when selection is provided
      if (
        selection &&
        !listItemNode
          .getChildren()
          .some(child => $holdsSelection(child, selection))
      ) {
        continue;
      }
      if (index > 0 && $isListItemContinuation(listItemNode)) {
        const blocks = $exportListItemBlocks(
          listItemNode,
          lastColumn,
          exportBlocks,
          selection,
        );
        if (blocks !== null) {
          // After a blank line: right after the sublist's last item, a
          // paragraph would continue that item's text.
          output.push(blocks.startsWith('\n') ? blocks : '\n' + blocks);
          continue;
        }
      }
      const prefix = $getPrefix();
      const head = $getListItemHead(listItemNode);
      const blocks = $exportListItemBlocks(
        listItemNode,
        lastColumn,
        exportBlocks,
        selection,
      );
      // Without a head (an item stored with a nested list first) all the item holds is in `blocks`.
      output.push(
        prefix +
          (head === null && blocks !== null
            ? ''
            : $exportText(head || listItemNode)),
      );
      if (blocks !== null) {
        output.push(blocks);
      }
      index++;
    }
  }

  return output.join('\n');
};

const $replaceWithHeading = createBlockNode(match => {
  const tag = ('h' + match[1].length) as HeadingTagType;
  return $createHeadingNode(tag);
});

export const HEADING: ElementTransformer = {
  dependencies: [HeadingNode],
  export: (node, exportChildren) => {
    if (!$isHeadingNode(node)) {
      return null;
    }
    const level = Number(node.getTag().slice(1));
    return (
      '#'.repeat(level) +
      ' ' +
      escapeHeadingClosingSequence(exportChildren(node))
    );
  },
  regExp: HEADING_REGEX,
  replace: (parentNode, children, match, isImport) => {
    if (!isImport && $isUnreplaceableBlock(parentNode)) {
      return false;
    }
    if (isImport) {
      // An ATX heading may end with a closing sequence of `#`s, which is not
      // part of the content: `## Hello ##` is a heading reading "Hello".
      // The sequence must be preceded by a space or tab (or be the whole
      // content); `# C#` keeps its `#`.
      const lastChild = children[children.length - 1];
      if ($isTextNode(lastChild)) {
        const text = lastChild.getTextContent();
        const stripped = stripHeadingClosingSequence(text);
        if (stripped !== text) {
          lastChild.setTextContent(stripped);
        }
      }
    }
    return $replaceWithHeading(parentNode, children, match, isImport);
  },
  triggerOnEnter: true,
  type: 'element',
};

function exportQuote(
  node: LexicalNode,
  exportChildren: (element: ElementNode) => string,
  traverseBlocks?: (element: ElementNode) => string,
): string | null {
  if (!$isQuoteNode(node)) {
    return null;
  }

  // A quote that holds blocks (a quote container, or a QuoteNode with the
  // `shadowRoot` state) exports each as a block of its own (a paragraph, a
  // list, a nested quote), a blank line between two. A caller that passes no
  // block exporter gets the paragraphs' inline content.
  const content = !node.isShadowRoot()
    ? exportChildren(node)
    : traverseBlocks
      ? traverseBlocks(node)
      : node
          .getChildren()
          .map(child => ($isElementNode(child) ? exportChildren(child) : ''))
          .join('\n\n');
  const lines = content.split('\n');
  const output = [];
  for (const line of lines) {
    output.push('> ' + line);
  }
  return output.join('\n');
}

/**
 * Puts the content of one `> ` line into `quote`, a quote container. Lines
 * that follow one another are one paragraph, a line break between them, and
 * an empty line (`> ` alone) ends the paragraph. Only paragraphs are read:
 * this importer works line by line, so `> - item` is a paragraph of text, not
 * a list (`@lexical/mdast` reads the blocks of a quote).
 */
function $appendQuoteContainerLine(
  quote: QuoteContainerNode,
  children: LexicalNode[],
): void {
  const last = quote.getLastChild();
  const isBlank = children.every(
    child => $isTextNode(child) && child.getTextContentSize() === 0,
  );
  if (!$isParagraphNode(last)) {
    quote.append($createParagraphNode().append(...children));
  } else if (isBlank) {
    if (!last.isEmpty()) {
      quote.append($createParagraphNode());
    }
  } else if (last.isEmpty()) {
    last.append(...children);
  } else {
    last.append($createMarkdownLineBreakNode(last), ...children);
  }
}

function $replaceWithQuote(
  $createQuote: () => QuoteNode,
  parentNode: ElementNode,
  children: LexicalNode[],
  match: string[],
  isImport: boolean,
): boolean | void {
  if (match[0] === '>') {
    // A bare `>` (CommonMark: a quote marker needs no space): the blank line
    // between two blocks of a quote that holds blocks. A quote of inline
    // content keeps reading it as text, as it always has. Typed (Enter after
    // a lone `>`), nothing happens: the shortcut strips the marker only when
    // `replace` succeeds, so the text is left as it is.
    if (!isImport) {
      return false;
    }
    const previousNode = parentNode.getPreviousSibling();
    if (!(
      $isQuoteContainerNode(previousNode) || $createQuote().isShadowRoot()
    )) {
      for (const child of children) {
        if ($isTextNode(child)) {
          child.setTextContent('>' + child.getTextContent());
          break;
        }
      }
      return false;
    }
  }
  if (isImport) {
    const previousNode = parentNode.getPreviousSibling();
    if ($isQuoteContainerNode(previousNode)) {
      $appendQuoteContainerLine(previousNode, children);
      parentNode.remove();
      return;
    }
    if ($isQuoteNode(previousNode)) {
      previousNode.splice(previousNode.getChildrenSize(), 0, [
        $createMarkdownLineBreakNode(previousNode),
        ...children,
      ]);
      parentNode.remove();
      return;
    }
  }

  const node = $createQuote();
  if ($isQuoteContainerNode(node)) {
    // A container holds blocks, so the line is a paragraph in it.
    const paragraph = $createParagraphNode().append(...children);
    parentNode.replace(node.append(paragraph));
    if (!isImport) {
      paragraph.select(0, 0);
    }
    return;
  }
  node.append(...children);
  parentNode.replace(node);
  if (!isImport) {
    node.select(0, 0);
  }
}

export const QUOTE: ElementTransformer = {
  dependencies: [QuoteNode],
  export: (node, exportChildren, _selection, traverseBlocks) =>
    exportQuote(node, exportChildren, traverseBlocks),
  regExp: QUOTE_LINE_REGEX,
  // Where QuoteNode is replaced by QuoteContainerNode, $createQuoteNode()
  // makes a container, and the quote is imported as one.
  replace: (parentNode, children, match, isImport) =>
    $replaceWithQuote($createQuoteNode, parentNode, children, match, isImport),
  triggerOnEnter: true,
  type: 'element',
};

/**
 * {@link QUOTE} for an editor that registers `QuoteContainerNode` next to
 * `QuoteNode`: `> ` makes a quote container, a quote that holds blocks. Put
 * it in place of `QUOTE` in the transformers; it exports both kinds of quote.
 *
 * An editor that replaces `QuoteNode` with `QuoteContainerNode`
 * (`QuoteContainerReplacementExtension`) does not need it: there `QUOTE`
 * makes a container already.
 *
 * Known limit: the importer reads a quote line by line, so it reads only
 * paragraphs into a container (lines that follow one another are one
 * paragraph, `> ` alone starts the next), and any other block inside the
 * quote (`> - item`, `> # title`, a fenced code block) as a paragraph of
 * text. Export writes every block. To import the blocks of a quote, use
 * `@lexical/mdast` (`MdastQuoteContainerExtension`), which follows
 * CommonMark: a block quote holds any blocks.
 *
 * @experimental
 */
export const QUOTE_CONTAINER: ElementTransformer = {
  dependencies: [QuoteContainerNode],
  export: (node, exportChildren, _selection, traverseBlocks) =>
    exportQuote(node, exportChildren, traverseBlocks),
  regExp: QUOTE_LINE_REGEX,
  replace: (parentNode, children, match, isImport) =>
    $replaceWithQuote(
      $createQuoteContainerNode,
      parentNode,
      children,
      match,
      isImport,
    ),
  triggerOnEnter: true,
  type: 'element',
};

function $getSelectedCodeTextContent(
  node: LexicalNode,
  selection: BaseSelection,
): string {
  if ($isNodeSelection(selection) && node.isSelected(selection)) {
    return node.getTextContent();
  }
  if ($isElementNode(node)) {
    return node
      .getChildren()
      .map(child => $getSelectedCodeTextContent(child, selection))
      .join('');
  }
  if (!node.isSelected(selection)) {
    return '';
  }
  return $isTextNode(node)
    ? $sliceSelectedTextNodeContent(selection, node, 'clone').getTextContent()
    : node.getTextContent();
}

export const CODE: MultilineElementTransformer = {
  dependencies: [CodeNode],
  export: (node: LexicalNode, _exportChildren, selection) => {
    if (!$isCodeNode(node)) {
      return null;
    }
    const textContent = selection
      ? $getSelectedCodeTextContent(node, selection)
      : node.getTextContent();
    let fence = $getState(node, codeFenceState);

    if (textContent.indexOf(fence) > -1) {
      const backticks = textContent.match(/`{3,}/g);
      if (backticks) {
        const maxLength = Math.max(...backticks.map(b => b.length));
        fence = '`'.repeat(maxLength + 1);
      }
    }
    const language = node.getLanguage() || '';
    const meta = language ? $getState(node, codeMetaState) : '';

    return (
      fence +
      language +
      (meta ? ' ' + meta : '') +
      (textContent ? '\n' + textContent : '') +
      '\n' +
      fence
    );
  },

  handleImportAfterStartMatch: ({
    lines,
    rootNode,
    startLineIndex,
    startMatch,
  }) => {
    const fence = startMatch[1];
    const fenceLength = fence.trim().length;
    const currentLine = lines[startLineIndex];
    const afterFenceIndex = startMatch.index! + fence.length;
    const afterFence = currentLine.slice(afterFenceIndex);

    const singleLineEndRegex = new RegExp(`\`{${fenceLength},}$`);

    if (singleLineEndRegex.test(afterFence)) {
      const endMatch = afterFence.match(singleLineEndRegex);
      const content = afterFence.slice(0, afterFence.lastIndexOf(endMatch![0]));

      const fakeStartMatch = [...startMatch] as RegExpMatchArray;
      fakeStartMatch[2] = '';

      CODE.replace(
        rootNode,
        null,
        fakeStartMatch as RegExpMatchArray,
        endMatch,
        [content],
        true,
      );
      return [true, startLineIndex];
    }

    const multilineEndRegex = new RegExp(`^[ \\t]*\`{${fenceLength},}$`);

    for (let i = startLineIndex + 1; i < lines.length; i++) {
      const line = lines[i];
      if (multilineEndRegex.test(line)) {
        const endMatch = line.match(multilineEndRegex);
        const linesInBetween = lines.slice(startLineIndex + 1, i);

        // Everything after the opening fence is the info string, and only its
        // first word is the language. When a language was captured, whatever
        // follows it on that line is metadata (```js title="x", ```ts {1,3})
        // and must not be prepended to the block's content.
        // https://spec.commonmark.org/0.31.2/#fenced-code-blocks
        //
        // With no language captured the fence carries no info string, so the
        // remainder is kept as content (``` code) as before.
        //
        // Either way the slot itself is always occupied: `replace` follows the
        // default $importMultiline contract, where linesInBetween[0] is the
        // remainder of the opening fence line and is discarded when blank. So
        // an empty placeholder goes in when the remainder is metadata, and a
        // blank remainder is unshifted rather than skipped — otherwise a code
        // block that genuinely starts with a blank line would have that line
        // mistaken for the (empty) remainder and dropped.
        const meta = startMatch[2]
          ? currentLine.slice(startMatch[0].length).trim()
          : '';
        linesInBetween.unshift(
          meta ? '' : currentLine.slice(startMatch[0].length),
        );

        CODE.replace(
          rootNode,
          null,
          startMatch,
          endMatch,
          linesInBetween,
          true,
        );
        $setCodeMeta(rootNode, meta);
        return [true, i];
      }
    }

    const linesInBetween = lines.slice(startLineIndex + 1);
    linesInBetween.unshift(currentLine.slice(startMatch[0].length));

    CODE.replace(rootNode, null, startMatch, null, linesInBetween, true);
    return [true, lines.length - 1];
  },

  regExpEnd: {
    optional: true,
    regExp: CODE_END_REGEX,
  },
  regExpStart: CODE_START_REGEX,

  replace: (
    rootNode,
    children,
    startMatch,
    endMatch,
    linesInBetween,
    isImport,
  ) => {
    let codeBlockNode: CodeNode;
    let code: string;

    const fence = startMatch[1] ? startMatch[1].trim() : '```';
    const language = startMatch[2] || undefined;
    // `startMatch[1]` keeps the whitespace that precedes the opening fence.
    const fenceIndent = startMatch[1]
      ? startMatch[1].length - startMatch[1].trimStart().length
      : 0;

    if (!children && linesInBetween) {
      if (linesInBetween.length === 1) {
        if (endMatch) {
          codeBlockNode = $createCodeNode(language);
          code = stripFenceIndent(linesInBetween[0], fenceIndent);
        } else {
          codeBlockNode = $createCodeNode(language);
          code = linesInBetween[0].startsWith(' ')
            ? linesInBetween[0].slice(1)
            : linesInBetween[0];
        }
      } else {
        codeBlockNode = $createCodeNode(language);

        if (linesInBetween.length > 0) {
          if (linesInBetween[0].trim().length === 0) {
            linesInBetween.shift();
          } else if (linesInBetween[0].startsWith(' ')) {
            linesInBetween[0] = linesInBetween[0].slice(1);
          }
        }

        while (
          linesInBetween.length > 0 &&
          !linesInBetween[linesInBetween.length - 1].length
        ) {
          linesInBetween.pop();
        }

        code = linesInBetween
          .map(line => stripFenceIndent(line, fenceIndent))
          .join('\n');
      }

      $setState(codeBlockNode, codeFenceState, fence);

      // The shape the editor writes in a code block (CodeNode.insertNewAfter,
      // paste, HTML import, the highlighters): one TextNode per run of text,
      // a LineBreakNode per line feed and a TabNode per tab. Spliced as a
      // list, not spread: a block can hold more nodes than a call takes
      // arguments.
      codeBlockNode.splice(0, 0, $generateNodesFromRawText(code));
      rootNode.append(codeBlockNode);
    } else if (children) {
      if (!isImport && $isUnreplaceableBlock(rootNode)) {
        return false;
      }
      createBlockNode(match => {
        return $createCodeNode(match ? match[2] : undefined);
      })(rootNode, children, startMatch, isImport);
    }
  },

  type: 'multiline-element',
};

export const UNORDERED_LIST: ElementTransformer = {
  dependencies: [ListNode, ListItemNode],
  export: (node, exportChildren, selection, exportBlocks) => {
    return $isListNode(node)
      ? $listExport(node, exportChildren, 0, selection, exportBlocks)
      : null;
  },
  regExp: UNORDERED_LIST_REGEX,
  replace: listReplace('bullet'),
  triggerOnEnter: true,
  type: 'element',
};

export const CHECK_LIST: ElementTransformer = {
  dependencies: [ListNode, ListItemNode],
  export: (node, exportChildren, selection, exportBlocks) => {
    return $isListNode(node)
      ? $listExport(node, exportChildren, 0, selection, exportBlocks)
      : null;
  },
  regExp: CHECK_LIST_REGEX,
  replace: listReplace('check'),
  triggerOnEnter: true,
  type: 'element',
};

export const ORDERED_LIST: ElementTransformer = {
  dependencies: [ListNode, ListItemNode],
  export: (node, exportChildren, selection, exportBlocks) => {
    return $isListNode(node)
      ? $listExport(node, exportChildren, 0, selection, exportBlocks)
      : null;
  },
  regExp: ORDERED_LIST_REGEX,
  replace: listReplace('number'),
  triggerOnEnter: true,
  type: 'element',
};

export const INLINE_CODE: TextFormatTransformer = {
  format: ['code'],
  tag: '`',
  type: 'text-format',
};

// Computes a CommonMark-compliant fence and padded content for an inline code
// span: https://spec.commonmark.org/#code-spans
export function getCodeSpanDelimiter(content: string): {
  fence: string;
  padded: string;
} {
  const backtickRuns = content.match(/`+/g);
  const longestRun = backtickRuns
    ? Math.max(...backtickRuns.map(run => run.length))
    : 0;
  const fence = '`'.repeat(longestRun + 1);
  // A reader strips one space from each end only when the content is not all
  // spaces, so content made only of spaces goes out as it is.
  const needsPadding =
    content.length === 0 ||
    content.includes('`') ||
    (/^\s/.test(content) && /\s$/.test(content) && /[^ ]/.test(content));
  const padded = needsPadding ? ` ${content} ` : content;
  return {fence, padded};
}

export const HIGHLIGHT: TextFormatTransformer = {
  format: ['highlight'],
  tag: '==',
  type: 'text-format',
};

export const BOLD_ITALIC_STAR: TextFormatTransformer = {
  format: ['bold', 'italic'],
  tag: '***',
  type: 'text-format',
};

export const BOLD_ITALIC_UNDERSCORE: TextFormatTransformer = {
  format: ['bold', 'italic'],
  intraword: false,
  tag: '___',
  type: 'text-format',
};

export const BOLD_STAR: TextFormatTransformer = {
  format: ['bold'],
  tag: '**',
  type: 'text-format',
};

export const BOLD_UNDERSCORE: TextFormatTransformer = {
  format: ['bold'],
  intraword: false,
  tag: '__',
  type: 'text-format',
};

export const STRIKETHROUGH: TextFormatTransformer = {
  format: ['strikethrough'],
  tag: '~~',
  type: 'text-format',
};

export const ITALIC_STAR: TextFormatTransformer = {
  format: ['italic'],
  tag: '*',
  type: 'text-format',
};

export const ITALIC_UNDERSCORE: TextFormatTransformer = {
  format: ['italic'],
  intraword: false,
  tag: '_',
  type: 'text-format',
};

// A raw link destination cannot hold an ASCII control character or a space in
// CommonMark, nor any Unicode whitespace in the raw branch of `LINK`'s import
// patterns, so export writes a URL with any of them in the pointy form. Import
// still reads control characters in a raw destination, as older exports wrote
// them there. A NUL reads back as U+FFFD in a CommonMark reader whichever form
// it is in, since no spelling of it avoids that.
// eslint-disable-next-line no-control-regex
const NOT_RAW_DESTINATION = /[\s\0-\x1f\x7f]/;

// A link destination or title is read back through `unescapeText`, which
// decodes a numeric character reference, and a CommonMark reader decodes the
// named ones too. So an `&` that begins one goes out as `&#38;`, or the part
// would come back as the character the reference names. An `&` that begins
// nothing is an ordinary character and stays as it is, so a query string keeps
// the separators it was written with.
//
// Then every match of `syntax`, a global regular expression for the characters
// the part's shape treats as syntax, gets a backslash. So does a backtick: this
// package's importer reads code spans before links, so one anywhere in the
// link could pair with one in the text after it and swallow the link, although
// a CommonMark reader would not let it.
//
// Neither part may hold a line ending either. CommonMark allows none in a
// destination and no blank line in a title, where two CRs make one as surely
// as two LFs, and the importer reads one LF-separated line at a time, so even
// a single LF would split the link. Each goes out as the character reference
// that `unescapeText` and a CommonMark reader both turn back into the line
// ending, written after the `&` escape so that one leaves it alone.
function escapeLinkPart(value: string, syntax: RegExp): string {
  return value
    .replace(/&(?=#\d+;|#[Xx][\dA-Fa-f]+;|[A-Za-z][\dA-Za-z]*;)/g, '&#38;')
    .replace(syntax, '\\$&')
    .replace(/`/g, '\\`')
    .replace(/[\r\n]/g, toCharacterReference);
}

// Mask escaped/code brackets without changing source offsets, then find an inner
// opener after a literal prefix. Return -1 for balanced labels or null when
// unmatched closers leave no recoverable opener.
export function getLinkLabelOpener(text: string): number | null {
  const codeSpans = scanCodeSpans(text);
  let codeIndex = 0;
  const brackets = text.replace(/\\.|[[\]]/g, (part, index: number) => {
    while (
      codeIndex < codeSpans.length &&
      index >= codeSpans[codeIndex].endIndex
    )
      codeIndex++;
    return (codeIndex < codeSpans.length &&
      index >= codeSpans[codeIndex].startIndex) ||
      part[0] === '\\'
      ? ' '.repeat(part.length)
      : part;
  });
  const openers: number[] = [];
  let unmatchedCloser = false;
  for (let index = 0; index < brackets.length; index++) {
    const character = brackets[index];
    if (character === '[') {
      openers.push(index);
    } else if (character === ']') {
      if (openers.pop() === undefined) unmatchedCloser = true;
    }
  }
  return openers.pop() ?? (unmatchedCloser ? null : -1);
}

function unescapeLinkPrefix(text: string): string {
  let output = '';
  let previous = 0;
  // Keep existing code-prefix source intact; only plain text has escapes.
  for (const {startIndex, endIndex} of scanCodeSpans(text)) {
    output +=
      unescapeText(text.slice(previous, startIndex)) +
      text.slice(startIndex, endIndex);
    previous = endIndex;
  }
  return output + unescapeText(text.slice(previous));
}

// Order of text transformers matters:
//
// - code should go first as it prevents any transformations inside
// - then longer tags match (e.g. ** or __ should go before * or _)
export const LINK: TextMatchTransformer = {
  dependencies: [LinkNode],
  export: (node, exportChildren, exportFormat) => {
    if (!$isLinkNode(node) || $isAutoLinkNode(node)) {
      return null;
    }
    const textContent = exportChildren(node);
    const title = node.getTitle();

    // A URL that `NOT_RAW_DESTINATION` matches goes in the pointy form, where
    // `<`, `>` and a backslash are syntax. An empty URL goes there too, since
    // the raw form has nothing left to match. Everywhere else the destination
    // is written raw, where a parenthesis would close it early, a backslash
    // would start an escape, and only a `<` in first place turns it into the
    // pointy form. An angle bracket anywhere else is an ordinary character and
    // goes out as it is.
    const rawUrl = node.getURL();
    const url =
      rawUrl === '' || NOT_RAW_DESTINATION.test(rawUrl)
        ? `<${escapeLinkPart(rawUrl, /[\\<>]/g)}>`
        : escapeLinkPart(rawUrl, /[\\()]|^</g);

    // In the double-quoted title only `"` and a backslash are syntax.
    const linkContent = title
      ? `[${textContent}](${url} "${escapeLinkPart(title, /[\\"]/g)}")`
      : `[${textContent}](${url})`;

    return linkContent;
  },
  // A link destination comes in two shapes, is itself optional, and may have
  // whitespace on either side of it inside the parentheses. Between `<` and
  // `>` it holds anything but a line ending and an unescaped angle bracket,
  // whitespace included. Written raw it may not begin with `<`, and it holds a
  // backslash and whatever follows it, a balanced pair of parentheses, or any
  // other character that is not a space, a parenthesis or a backslash. An
  // angle bracket anywhere but the first character is an ordinary character
  // there. A backslash in front of whitespace escapes nothing, so that branch
  // takes the backslash on its own and lets the whitespace end the
  // destination.
  //
  // The parentheses nest three deep. A regular expression cannot count them,
  // so the depth is a limit written down rather than a general rule, and no
  // URL in the wild reaches past the one level a disambiguated Wikipedia
  // article needs.
  //
  // A title comes after the destination and whitespace, in any of the three
  // spellings CommonMark gives it. Inside every shape here no two alternatives
  // can match at the same place, so none of them has anything to backtrack
  // over.
  //
  // The trailing whitespace sits inside the optional group with the
  // destination rather than after it. Outside, it would neighbour the leading
  // `\s*` whenever the destination is absent, and two runs of the same
  // whitespace side by side can be split between them in as many ways as there
  // are characters, which costs a quadratic walk of every run that never
  // reaches the closing parenthesis.
  importRegExp:
    /(?:\[(.+?)\])(?:\(\s*(?:(?:<((?:\\[^\n\r]|[^<>\n\r\\])*)>|((?!<)(?:\\[^\s]|\\(?=\s)|\((?:\\[^\s]|[^\s()\\]|\((?:\\[^\s]|[^\s()\\]|\((?:\\[^\s]|[^\s()\\])*\))*\))*\)|[^\s()\\])+))(?:\s+(?:"((?:\\[\s\S]|[^"\\])*)"|'((?:\\[\s\S]|[^'\\])*)'|\(((?:\\[\s\S]|[^()\\])*)\)))?\s*)?\))/,
  regExp:
    /(?:\[([^[\]]*(?:\[[^[\]]*\][^[\]]*)*)\])(?:\(\s*(?:(?:<((?:\\[^\n\r]|[^<>\n\r\\])*)>|((?!<)(?:\\[^\s]|\\(?=\s)|\((?:\\[^\s]|[^\s()\\]|\((?:\\[^\s]|[^\s()\\]|\((?:\\[^\s]|[^\s()\\])*\))*\))*\)|[^\s()\\])+))(?:\s+(?:"((?:\\[\s\S]|[^"\\])*)"|'((?:\\[\s\S]|[^'\\])*)'|\(((?:\\[\s\S]|[^()\\])*)\)))?\s*)?\))$/,
  replace: (textNode, match) => {
    // https://spec.commonmark.org/0.31.2/#inline-link
    const source = match.input || '';
    const startIndex = match.index || 0;
    if (
      $findMatchingParent(textNode, $isLinkNode) ||
      isEscaped(source, startIndex) ||
      isEscaped(source, startIndex + match[1].length + 1)
    ) {
      return;
    }
    const [
      ,
      linkText,
      pointyLinkUrl,
      rawLinkUrl,
      quotedTitle,
      apostrophedTitle,
      parenthesizedTitle,
    ] = match;

    // At most one destination shape matched, either may legitimately be empty,
    // and `[a]()` matches with no destination at all, so none of this can fall
    // back on truthiness.
    const linkUrl = unescapeText(pointyLinkUrl ?? rawLinkUrl ?? '');
    // A title has three spellings and only the one that matched is defined.
    const rawLinkTitle = quotedTitle ?? apostrophedTitle ?? parenthesizedTitle;
    const linkTitle =
      rawLinkTitle != null ? unescapeText(rawLinkTitle) : undefined;
    const linkNode = $createLinkNode(linkUrl, {title: linkTitle});
    // Import passes the label from its real opener, so this finds none, but
    // a custom caller may pass a match that starts at an earlier `[`.
    const openBracketIndex = getLinkLabelOpener(linkText);
    if (openBracketIndex === null) return;
    let parsedLinkText = linkText;
    let outsideLinkText = '';
    if (openBracketIndex !== -1) {
      outsideLinkText =
        '[' + unescapeLinkPrefix(linkText.slice(0, openBracketIndex));
      parsedLinkText = linkText.slice(openBracketIndex + 1);
    }
    // Both new nodes stand in for the TextNode being replaced, so the text
    // left outside the link carries its inline format just like the link's own
    // text node does. Read the format before the replace below detaches it.
    const format = textNode.getFormat();
    const linkTextNode = $createTextNode(parsedLinkText);
    linkTextNode.setFormat(format);
    linkNode.append(linkTextNode);
    textNode.replace(linkNode);

    if (outsideLinkText) {
      linkNode.insertBefore($createTextNode(outsideLinkText).setFormat(format));
    }
    return linkTextNode;
  },
  trigger: ')',
  type: 'text-match',
};

export const ELEMENT_TRANSFORMERS: ElementTransformer[] = [
  HEADING,
  QUOTE,
  UNORDERED_LIST,
  ORDERED_LIST,
];

export const MULTILINE_ELEMENT_TRANSFORMERS: MultilineElementTransformer[] = [
  CODE,
];

// Order of text format transformers matters:
//
// - code should go first as it prevents any transformations inside
// - then longer tags match (e.g. ** or __ should go before * or _)
export const TEXT_FORMAT_TRANSFORMERS: TextFormatTransformer[] = [
  INLINE_CODE,
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  HIGHLIGHT,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  STRIKETHROUGH,
];

export const TEXT_MATCH_TRANSFORMERS: TextMatchTransformer[] = [LINK];

/**
 * Concatenate transformer lists. A function declared side-effect free (so the
 * build annotates the call) rather than an array spread at module scope,
 * which is a side effect to bundlers and would pin every transformer into
 * every bundle that imports this module.
 *
 * @__NO_SIDE_EFFECTS__
 */
function concatTransformers(
  ...lists: (readonly Transformer[])[]
): Transformer[] {
  return lists.flat();
}

export const TRANSFORMERS: Transformer[] = concatTransformers(
  ELEMENT_TRANSFORMERS,
  MULTILINE_ELEMENT_TRANSFORMERS,
  TEXT_FORMAT_TRANSFORMERS,
  TEXT_MATCH_TRANSFORMERS,
);

export function normalizeMarkdown(
  input: string,
  shouldMergeAdjacentLines = false,
): string {
  const lines = input.split('\n');
  let codeBlockFenceLength = 0;
  const sanitizedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trimEnd();
    const lastLine = sanitizedLines[sanitizedLines.length - 1];
    const hardLineBreak =
      i < lines.length - 1 ? parseMarkdownHardLineBreak(rawLine) : null;
    const lastLineHasHardLineBreak =
      lastLine !== undefined && parseMarkdownHardLineBreak(lastLine) !== null;

    // Code blocks of ```single line``` don't toggle the inCodeBlock flag
    if (CODE_SINGLE_LINE_REGEX.test(line)) {
      sanitizedLines.push(line);
      continue;
    }

    if (codeBlockFenceLength === 0) {
      // An opening fence may carry an info string (e.g. ```ts)
      const openMatch = line.match(CODE_START_REGEX);
      if (openMatch) {
        codeBlockFenceLength = openMatch[1].trim().length;
        sanitizedLines.push(line);
        continue;
      }
    } else {
      // A code block is closed only by a bare fence (no info string) that is at
      // least as long as the opening fence. Fence-like lines that carry an info
      // string (e.g. a nested ```ts) are part of the code block's content.
      if (
        CODE_END_REGEX.test(line) &&
        line.trim().length >= codeBlockFenceLength
      ) {
        codeBlockFenceLength = 0;
        sanitizedLines.push(line);
        continue;
      }
      // Inside a code block, keep the line unchanged
      sanitizedLines.push(rawLine);
      continue;
    }

    // In markdown the concept of "empty paragraphs" does not exist.
    // Blocks must be separated by an empty line. Non-empty adjacent lines must be merged.
    if (
      line === '' ||
      lastLine === '' ||
      !lastLine ||
      HEADING_REGEX.test(lastLine) ||
      HEADING_REGEX.test(line) ||
      QUOTE_REGEX.test(line) ||
      // A blank quote line (`>`, its space trimmed) inside a quote separates
      // two blocks of it: it is not text to merge, and nothing merges into it.
      isBlankQuoteLine(line, lastLine) ||
      (lastLine !== undefined &&
        isBlankQuoteLine(
          lastLine,
          sanitizedLines[sanitizedLines.length - 2],
        )) ||
      ORDERED_LIST_REGEX.test(line) ||
      UNORDERED_LIST_REGEX.test(line) ||
      CHECK_LIST_REGEX.test(line) ||
      TABLE_ROW_REG_EXP.test(line) ||
      isTableRowDivider(line) ||
      lastLineHasHardLineBreak ||
      !shouldMergeAdjacentLines ||
      TAG_START_REGEX.test(line) ||
      TAG_END_REGEX.test(line) ||
      ENDS_WITH(TAG_END_REGEX).test(lastLine) ||
      ENDS_WITH(TAG_START_REGEX).test(lastLine) ||
      CODE_END_REGEX.test(lastLine)
    ) {
      // When not merging, preserve trailing whitespace (e.g. hard line-break
      // markers "  " or non-breaking spaces). Whitespace-only lines still
      // collapse to '' because trimEnd() already reduced them, so they
      // continue to act as paragraph separators. When merging, a blank quote
      // line inside a quote keeps the form `QUOTE` reads (`> `): trimmed to
      // `>`, it would read as text.
      sanitizedLines.push(
        shouldMergeAdjacentLines && isBlankQuoteLine(line, lastLine)
          ? '> '
          : (!shouldMergeAdjacentLines && line !== '') || hardLineBreak !== null
            ? rawLine
            : line,
      );
    } else {
      sanitizedLines[sanitizedLines.length - 1] =
        lastLine + ' ' + (hardLineBreak === null ? line : rawLine).trimStart();
    }
  }

  return sanitizedLines.join('\n');
}
