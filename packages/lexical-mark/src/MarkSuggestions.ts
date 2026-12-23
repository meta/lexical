/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $getClipboardDataFromSelection,
  copyToClipboard,
  GetClipboardDataExtension,
  setLexicalClipboardDataTransfer,
} from '@lexical/clipboard';
import {
  effect,
  getPeerDependencyFromEditor,
  namedSignals,
  type NamedSignalsOutput,
} from '@lexical/extension';
import {domOverride, DOMRenderExtension} from '@lexical/html';
import invariant from '@lexical/internal/invariant';
import {
  $getEditor,
  $getRoot,
  $getSelection,
  $getSlot,
  $getSlotNames,
  $getState,
  $hasUpdateTag,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $setSelection,
  $setState,
  type AnyLexicalExtensionArgument,
  type BaseSelection,
  BEFORE_INPUT_COMMAND,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_BEFORE_CRITICAL,
  COMMAND_PRIORITY_CRITICAL,
  COMPOSITION_END_COMMAND,
  COMPOSITION_START_COMMAND,
  configExtension,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  createCommand,
  CUT_COMMAND,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  DROP_COMMAND,
  type EditorState,
  type ElementNode,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  getDOMSelection,
  HISTORIC_TAG,
  INDENT_CONTENT_COMMAND,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  INSERT_TAB_COMMAND,
  INTERNAL_getActiveEditorState,
  isHTMLElement,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalExtension,
  type LexicalNode,
  mergeRegister,
  NODE_STATE_DIRECT,
  OUTDENT_CONTENT_COMMAND,
  PASTE_COMMAND,
  type PointType,
  type RangeSelection,
  REMOVE_TEXT_COMMAND,
  RootNode,
  safeCast,
  type SerializedEditorState,
  type SerializedLexicalNode,
  type TextNode,
} from 'lexical';

import {
  $getAdjacentLeaf,
  $getBlock,
  $getMarkIDNodes,
  $keepReplacedSelection,
  $recordSplitPieces,
  $removeMarkID,
  $reviseTextChange,
  $splitsIntoOwnClass,
  defineMarkExtension,
  getInsertedRange,
  type MarkDeletedTextContext,
  type MarkFlavorExtension,
  type MarkInsertedTextContext,
  type MarkUnsplittableTextPolicy,
} from './MarkStateExtension';

/**
 * The NodeState key of {@link SuggestedInsertionExtension}: a leaf that is
 * the pending insertion of suggestion `s1` has
 * `{"suggestedInsertionIds": ["s1"]}` in the `$` record of its JSON.
 *
 * @experimental
 */
export const SUGGESTED_INSERTION_STATE_KEY = 'suggestedInsertionIds';

/**
 * The NodeState key of {@link SuggestedDeletionExtension}: a leaf that is
 * the pending deletion of suggestion `s1` has
 * `{"suggestedDeletionIds": ["s1"]}` in the `$` record of its JSON.
 *
 * @experimental
 */
export const SUGGESTED_DELETION_STATE_KEY = 'suggestedDeletionIds';

const SUGGESTED_INSERTION_NAME = '@lexical/mark/SuggestedInsertion';
const SUGGESTED_DELETION_NAME = '@lexical/mark/SuggestedDeletion';
const SUGGESTION_NAME = '@lexical/mark/Suggestion';

/**
 * Why Suggesting mode refused an edit, see {@link SUGGESTION_REFUSED_COMMAND}:
 *
 * - `block-boundary`: the edit splits a block, joins two, or its selection
 *   spans more than one (Enter, Backspace at the start of a paragraph).
 * - `formatting`: it changes formatting, alignment or indentation.
 * - `multiline`: it pastes or drops text of more than one line.
 * - `unsplittable-text`: it would change part of a TextNode that cannot be
 *   split into nodes of its own class, so that only the text the edit
 *   inserts or deletes would carry the suggestion: a code highlighting
 *   token, a hashtag or another text entity, typing inside a token or
 *   segmented node, or typing right next to one of these where the editor
 *   or its transforms would add the text to it.
 * - `unsupported`: anything else that cannot be recorded as a suggestion
 *   yet (a selection that is not a text range, inserting or deleting a line
 *   break, a tab typed, pasted, input as text or composed, content that
 *   cannot carry suggestion ids, a paste or drop of nothing that is text, a
 *   drag and drop).
 *
 * @experimental
 */
export type SuggestionRefusalReason =
  | 'block-boundary'
  | 'formatting'
  | 'multiline'
  | 'unsplittable-text'
  | 'unsupported';

/**
 * The payload of {@link SUGGESTION_REFUSED_COMMAND}.
 *
 * @experimental
 */
export interface SuggestionRefusal {
  /** The command that was refused, for example `INSERT_PARAGRAPH_COMMAND` */
  command: LexicalCommand<unknown>;
  reason: SuggestionRefusalReason;
}

/**
 * Dispatched by {@link SuggestionExtension} when Suggesting mode refuses an
 * edit that it cannot record as a suggestion: the document and the selection
 * are left as they were. Register a handler to tell the user why nothing
 * happened.
 *
 * @experimental
 */
export const SUGGESTION_REFUSED_COMMAND: LexicalCommand<SuggestionRefusal> =
  createCommand('SUGGESTION_REFUSED_COMMAND');

/**
 * Configuration for {@link SuggestionExtension}. Each property is a signal
 * of the same name in its output, to change it at runtime.
 *
 * @experimental
 */
export interface SuggestionConfig {
  /**
   * Whether the editor is in Suggesting mode: local edits are recorded as
   * suggestions instead of changing the text. Default `false`.
   */
  suggesting: boolean;
  /**
   * Who is editing, as the application identifies them. The library does
   * not store it in the document or interpret it: it is passed to
   * `createSuggestionID` and `isOwnSuggestion`. Default `''`.
   */
  author: string;
  /**
   * Mint the id of a new suggestion by `author`: a non-empty string without
   * whitespace that is unique among everyone who edits the document. The
   * application keeps what it knows about the suggestion (author, time,
   * status, discussion) in its own store under that id; see
   * `registerMarkIDsListener` for when ids appear in the document. The
   * default is a random UUID.
   */
  createSuggestionID: (author: string) => string;
  /**
   * Whether the suggestion `id` belongs to `author`: text typed next to
   * their own pending insertion joins it, and deleting their own pending
   * insertion removes the text. The default, `null`, only knows the ids this
   * editor instance minted since it was created or `author` last changed,
   * so provide it from the application's store to recognize the author's
   * suggestions after a reload.
   */
  isOwnSuggestion: null | ((id: string, author: string) => boolean);
}

/**
 * Output of {@link SuggestionExtension}: a signal for each property of
 * {@link SuggestionConfig}.
 *
 * @experimental
 */
export type SuggestionOutput = NamedSignalsOutput<SuggestionConfig>;

/**
 * What Suggesting mode remembers between edits, none of it in the document.
 */
interface SuggestionSession {
  /**
   * The suggestion of the current gesture: the one the last edit made or
   * extended, for as long as the caret stays next to it. Deleting next to
   * its pending deletion extends that, and typing next to it makes the text
   * its insertion (a replacement).
   */
  gestureID: null | string;
  /** The id given to the text inserted since the last commit */
  pendingID: null | string;
  /** The id the last `$deleteAsSuggestion` marked text with, if it did */
  deletedID: null | string;
  /**
   * The suggestion that the text about to be inserted belongs to: set by
   * the command that prepared the insertion, when it marked the selection
   * the text replaces or moved the caret past the deletion the text follows.
   * The inserted-text rule takes it as it is, wherever the text lands (after
   * someone else's pending deletion at the end of the selection, say). It
   * lasts until the next commit, or the end of a composition.
   */
  replacementID: null | string;
  /** Every id the inserted-text rule gave out since the last commit */
  assigned: Set<string>;
  /** The ids minted here, for the default `isOwnSuggestion` */
  minted: Set<string>;
  /**
   * The suggestions accepted or rejected since the last commit: the text
   * that removed is not put back as a pending deletion
   */
  decided: Set<string>;
  /**
   * The editor state from before the composition in progress, to tell the
   * text it composed (see {@link $removeComposedTabs}); `null` when there is
   * none
   */
  compositionBase: null | EditorState;
}

/**
 * The init result of {@link SuggestionExtension}.
 *
 * @experimental
 */
export interface SuggestionInit {
  /** @internal */
  session: SuggestionSession;
}

type SuggestionExtensionType = LexicalExtension<
  SuggestionConfig,
  typeof SUGGESTION_NAME,
  SuggestionOutput,
  SuggestionInit
>;

type SuggestionDependency = NonNullable<
  ReturnType<typeof getPeerDependencyFromEditor<SuggestionExtensionType>>
>;

function getSuggestionDependency(
  editor: LexicalEditor,
): undefined | SuggestionDependency {
  return getPeerDependencyFromEditor<SuggestionExtensionType>(
    editor,
    SUGGESTION_NAME,
  );
}

function createRandomSuggestionID(_author: string): string {
  const {crypto} = globalThis;
  return crypto && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function isOwnSuggestionID(dep: SuggestionDependency, id: string): boolean {
  const isOwn = dep.output.isOwnSuggestion.peek();
  return isOwn !== null
    ? isOwn(id, dep.output.author.peek())
    : dep.init.session.minted.has(id);
}

function mintSuggestionID(dep: SuggestionDependency): string {
  const id = dep.output.createSuggestionID.peek()(dep.output.author.peek());
  invariant(
    typeof id === 'string' && id !== '' && !/\s/.test(id),
    'SuggestionExtension: createSuggestionID returned %s, a suggestion id must be a non-empty string without whitespace',
    JSON.stringify(id),
  );
  dep.init.session.minted.add(id);
  return id;
}

function $insertionIDs(node: LexicalNode): readonly string[] {
  return $getState(node, SuggestedInsertionExtension.__markFlavor.state);
}

function $deletionIDs(node: LexicalNode): readonly string[] {
  return $getState(node, SuggestedDeletionExtension.__markFlavor.state);
}

/** Whether `node` carries `id` as a pending insertion or deletion. */
function $hasSuggestionID(node: null | LexicalNode, id: string): boolean {
  return (
    node !== null &&
    ($deletionIDs(node).includes(id) || $insertionIDs(node).includes(id))
  );
}

/**
 * The inserted-text rule of pending insertions.
 *
 * In Suggesting mode, inserted text is the typist's pending insertion,
 * whatever it was typed into and whatever ids it brought or replaced: of
 * the suggestion the command that prepared the insertion gave it (the
 * deletion of the selection it replaces, see `replacementID`), otherwise of
 * the gesture's suggestion when the text comes right after its pending
 * deletion (the replacement of a deletion just made, also when the
 * typist's own pending insertion follows), otherwise of their own pending
 * insertion next to it, otherwise of the gesture's suggestion when the text
 * is next to it, otherwise of a new suggestion.
 *
 * Otherwise text typed inside a pending insertion joins it, text typed at
 * its edge does not, and neither the ids of replaced text nor the ids that
 * pasted content carries are kept: a suggestion id is not copied by a paste.
 */
function $getInsertedTextInsertionIDs(
  context: MarkInsertedTextContext,
): readonly string[] {
  const dep = getSuggestionDependency($getEditor());
  if (!dep || !dep.output.suggesting.peek()) {
    return context.beforeIDs.filter(id => context.afterIDs.includes(id));
  }
  const {session} = dep.init;
  // What this rule gave the text earlier in the same batch of updates
  for (const own of context.ownIDs) {
    if (session.assigned.has(own)) {
      return [own];
    }
  }
  const isOwn = (candidate: string) => isOwnSuggestionID(dep, candidate);
  const gesture = session.gestureID;
  // The command that prepared this insertion says which suggestion it is
  // of. Text that no command inserted is placed by what is next to it.
  let id: undefined | string =
    session.replacementID !== null
      ? session.replacementID
      : gesture !== null &&
          context.beforeNode !== null &&
          $deletionIDs(context.beforeNode).includes(gesture)
        ? gesture
        : context.beforeIDs.find(isOwn) || context.afterIDs.find(isOwn);
  if (id === undefined) {
    id =
      gesture !== null &&
      ($hasSuggestionID(context.beforeNode, gesture) ||
        $hasSuggestionID(context.afterNode, gesture))
        ? gesture
        : session.pendingID || mintSuggestionID(dep);
  }
  session.assigned.add(id);
  session.pendingID = id;
  session.gestureID = id;
  return [id];
}

/**
 * The inserted-text rule of pending deletions: inserted text is never one,
 * wherever it was typed and whatever it brought or replaced.
 */
function $getInsertedTextDeletionIDs(): readonly string[] {
  return [];
}

/**
 * In Suggesting mode, text that a local edit deleted without going through
 * the commands (a DOM mutation, as some input methods delete, or code that
 * shortens a TextNode) is put back as a pending deletion: of the gesture's
 * suggestion when it is next to its pending deletion, otherwise of the
 * suggestion of the text that replaced it, or a new one. Text that was
 * already a pending deletion is put back as it was. The typist's own
 * pending insertion stays deleted, and so does what accepting or rejecting
 * a suggestion removed.
 */
function $getDeletedTextDeletionIDs(
  context: MarkDeletedTextContext,
): null | readonly string[] {
  const dep = getSuggestionDependency($getEditor());
  if (!dep || !dep.output.suggesting.peek()) {
    return null;
  }
  // A line break is not recorded yet, see `$collectLeaves`
  if ($isLineBreakNode(context.node)) {
    return null;
  }
  const {session} = dep.init;
  const insertionIDs = $getState(
    context.node,
    SuggestedInsertionExtension.__markFlavor.state,
    NODE_STATE_DIRECT,
  );
  const isDecided = (id: string) => session.decided.has(id);
  if (insertionIDs.some(isDecided) || context.ids.some(isDecided)) {
    return null;
  }
  if (context.ids.length > 0) {
    return context.ids;
  }
  if (insertionIDs.some(id => isOwnSuggestionID(dep, id))) {
    return null;
  }
  const gesture = session.gestureID;
  const isGestureDeletion = (node: null | LexicalNode) =>
    gesture !== null && node !== null && $deletionIDs(node).includes(gesture);
  const id =
    gesture !== null &&
    (isGestureDeletion(context.beforeNode) ||
      isGestureDeletion(context.afterNode))
      ? gesture
      : session.pendingID || mintSuggestionID(dep);
  session.pendingID = id;
  session.gestureID = id;
  return [id];
}

/**
 * In Suggesting mode, text inserted without a command right before the
 * pending deletion of the gesture goes after it, as it does when the
 * commands insert it (see {@link $moveCaretPastGestureDeletion}).
 */
function $isInsertedTextMovedPastDeletion(
  leaf: LexicalNode,
  beforeNode: null | LexicalNode,
): boolean {
  const dep = getSuggestionDependency($getEditor());
  const gesture = dep ? dep.init.session.gestureID : null;
  return (
    dep !== undefined &&
    gesture !== null &&
    dep.output.suggesting.peek() &&
    $deletionIDs(leaf).includes(gesture) &&
    !(
      beforeNode !== null &&
      $insertionIDs(beforeNode).some(id => isOwnSuggestionID(dep, id))
    )
  );
}

/**
 * In Suggesting mode, text that a local edit inserted into a TextNode that
 * cannot be split into its own class, beside text that was there, is taken
 * back out: a pending insertion of it would cover all of the node. That is
 * text that no command inserted (an input method, autocorrect, a
 * composition), or that a transform merged into such a node (typing `#`
 * right before a word makes a hashtag of both). It is refused as
 * `unsplittable-text`, as `CONTROLLED_TEXT_INSERTION_COMMAND`.
 */
const UNSPLITTABLE_TEXT_POLICY: MarkUnsplittableTextPolicy = {
  $onInsertionRemoved: () => {
    const editor = $getEditor();
    editor.dispatchCommand(SUGGESTION_REFUSED_COMMAND, {
      command: CONTROLLED_TEXT_INSERTION_COMMAND as LexicalCommand<unknown>,
      reason: 'unsplittable-text',
    });
  },
  $takesOutInsertions: () => {
    const dep = getSuggestionDependency($getEditor());
    return dep !== undefined && dep.output.suggesting.peek();
  },
};

/**
 * The mark flavor of pending insertions: the ids of the suggestions that
 * propose to insert a leaf, stored under `suggestedInsertionIds`. A
 * replacement is a pending deletion and a pending insertion with the same
 * id. Used through {@link SuggestionExtension}, and with the `$` functions
 * of mark flavors, for example
 * `$getMarkIDsAtSelection(SuggestedInsertionExtension)` or
 * `registerMarkIDsListener(editor, SuggestedInsertionExtension, listener)`.
 *
 * It renders the `data-lexical-suggested-insertion-ids` attribute on the
 * leaves and no class.
 *
 * @experimental
 */
export const SuggestedInsertionExtension: MarkFlavorExtension<
  typeof SUGGESTED_INSERTION_NAME,
  typeof SUGGESTED_INSERTION_STATE_KEY
> = defineMarkExtension({
  $getInsertedTextIDs: $getInsertedTextInsertionIDs,
  __unsplittableText: UNSPLITTABLE_TEXT_POLICY,
  name: SUGGESTED_INSERTION_NAME,
  stateKey: SUGGESTED_INSERTION_STATE_KEY,
});

/**
 * The mark flavor of pending deletions: the ids of the suggestions that
 * propose to delete a leaf, stored under `suggestedDeletionIds`. See
 * {@link SuggestedInsertionExtension}.
 *
 * It renders the `data-lexical-suggested-deletion-ids` attribute on the
 * leaves and no class.
 *
 * @experimental
 */
export const SuggestedDeletionExtension: MarkFlavorExtension<
  typeof SUGGESTED_DELETION_NAME,
  typeof SUGGESTED_DELETION_STATE_KEY
> = defineMarkExtension({
  $getInsertedTextIDs: $getInsertedTextDeletionIDs,
  __textChanges: {
    $getDeletedTextIDs: $getDeletedTextDeletionIDs,
    $isInsertedTextMovedPast: $isInsertedTextMovedPastDeletion,
    $revise: $reviseTextChange,
  },
  __unsplittableText: UNSPLITTABLE_TEXT_POLICY,
  name: SUGGESTED_DELETION_NAME,
  stateKey: SUGGESTED_DELETION_STATE_KEY,
});

/**
 * A leaf of a block (looking through its inline elements) with its place in
 * the block's units: a UTF-16 code unit of a TextNode, or one unit for any
 * other leaf.
 */
interface Leaf {
  node: LexicalNode;
  start: number;
  size: number;
  /**
   * A nested block, a block decorator or a line break: no suggestion can
   * cover it. (A pending deletion of a line break would have nothing to
   * show, and inserting one is refused too.)
   */
  opaque: boolean;
}

/**
 * The leaves of `block`, and the unit offset of each of `points` in it (-1
 * for a point that is not in the block's inline content).
 */
function $collectLeaves(
  block: ElementNode,
  points: readonly PointType[],
): {leaves: Leaf[]; offsets: number[]} {
  const leaves: Leaf[] = [];
  const offsets = points.map(() => -1);
  let total = 0;
  const locate = (key: string, index: number, atEnd: boolean) => {
    points.forEach((point, i) => {
      if (
        point.type === 'element' &&
        point.key === key &&
        (point.offset === index || (atEnd && point.offset > index))
      ) {
        offsets[i] = total;
      }
    });
  };
  const $walk = (element: ElementNode) => {
    const key = element.getKey();
    let index = 0;
    for (
      let child = element.getFirstChild();
      child !== null;
      child = child.getNextSibling()
    ) {
      locate(key, index++, false);
      if ($isElementNode(child) && child.isInline()) {
        $walk(child);
        continue;
      }
      const size = $isTextNode(child) ? child.getTextContentSize() : 1;
      if ($isTextNode(child)) {
        const childKey = child.getKey();
        points.forEach((point, i) => {
          if (
            point.type === 'text' &&
            point.key === childKey &&
            point.offset <= size
          ) {
            offsets[i] = total + point.offset;
          }
        });
      }
      leaves.push({
        node: child,
        opaque:
          $isElementNode(child) ||
          $isLineBreakNode(child) ||
          ($isDecoratorNode(child) && !child.isInline()),
        size,
        start: total,
      });
      total += size;
    }
    locate(key, index, true);
  };
  $walk(block);
  return {leaves, offsets};
}

/**
 * The leaf that holds the unit before `offset` (when `isBackward`) or the
 * unit at `offset`.
 */
function leafAt(
  leaves: readonly Leaf[],
  offset: number,
  isBackward: boolean,
): null | Leaf {
  for (const leaf of leaves) {
    const end = leaf.start + leaf.size;
    if (
      isBackward
        ? leaf.start < offset && offset <= end
        : leaf.start <= offset && offset < end
    ) {
      return leaf;
    }
  }
  return null;
}

/**
 * The size of the character (a grapheme cluster where the runtime can tell,
 * otherwise a code point) before or after `offset` in `text`.
 */
function characterSize(
  text: string,
  offset: number,
  isBackward: boolean,
): number {
  // Enough for any cluster that a person would call one character
  const WINDOW = 64;
  const slice = isBackward
    ? text.slice(Math.max(0, offset - WINDOW), offset)
    : text.slice(offset, offset + WINDOW);
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    let size = 0;
    for (const {segment} of new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    }).segment(slice)) {
      size = segment.length;
      if (!isBackward) {
        break;
      }
    }
    return size;
  }
  const code = slice.codePointAt(
    isBackward ? Math.max(0, slice.length - 2) : 0,
  );
  return code !== undefined && code > 0xffff && slice.length > 1 ? 2 : 1;
}

/** 0 for whitespace, 1 for a letter, digit or underscore, 2 otherwise */
function characterClass(character: string): 0 | 1 | 2 {
  return /\s/.test(character)
    ? 0
    : /[\p{L}\p{N}\p{M}_]/u.test(character)
      ? 1
      : 2;
}

type Granularity = 'character' | 'word' | 'lineboundary';

/**
 * The offset past the pending deletions that are next to `offset` in the
 * direction of a deletion: they are stepped over before anything is deleted.
 */
function $skipPendingDeletions(
  leaves: readonly Leaf[],
  offset: number,
  isBackward: boolean,
): number {
  let near = offset;
  for (
    let leaf = leafAt(leaves, near, isBackward);
    leaf !== null && !leaf.opaque && $deletionIDs(leaf.node).length > 0;
    leaf = leafAt(leaves, near, isBackward)
  ) {
    near = isBackward ? leaf.start : leaf.start + leaf.size;
  }
  return near;
}

/**
 * Whether `node` is a TextNode that cannot hold part of a suggestion: it
 * does not split into nodes of its own class (see `$splitsIntoOwnClass`), so
 * a pending insertion or deletion of part of its text could only cover all
 * of it. A code highlighting token, a hashtag or another text entity, a
 * token or segmented node.
 */
function $isUnsplittableText(node: null | LexicalNode): node is TextNode {
  return $isTextNode(node) && !$splitsIntoOwnClass(node);
}

/**
 * Whether all of `node`'s text is the typist's own pending insertion and
 * none of it a pending deletion: text typed into it, or deleted from it,
 * changes only their own suggestion, as anywhere in their own insertion.
 */
function $isOwnInsertionOnly(
  dep: SuggestionDependency,
  node: LexicalNode,
): boolean {
  const insertionIDs = $insertionIDs(node);
  return (
    $deletionIDs(node).length === 0 &&
    insertionIDs.length > 0 &&
    insertionIDs.every(id => isOwnSuggestionID(dep, id))
  );
}

/**
 * Whether text typed at the collapsed caret `point` could land in a TextNode
 * that cannot be split into its own class, so that the suggestion would
 * cover text it did not insert: the caret is inside one (also a token or a
 * segmented node, which the editor replaces with plain text there), or
 * right next to one that is not a token or segmented node (whose edges the
 * editor writes text into, or a transform merges it with, as a hashtag and
 * code highlighting do). Such a node that is all the typist's own pending
 * insertion takes their text like any other.
 */
function $isTypingIntoUnsplittableText(
  dep: SuggestionDependency,
  point: PointType,
): boolean {
  const [before, after] = $getCaretLeaves(point);
  const isInside = before !== null && before === after;
  for (const leaf of isInside ? [before] : [before, after]) {
    if (
      $isUnsplittableText(leaf) &&
      (isInside || (!leaf.isToken() && !leaf.isSegmented())) &&
      !$isOwnInsertionOnly(dep, leaf)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The units `[from, to)` that deleting by `granularity` from the caret at
 * `offset` covers, without a DOM: a character, a word (the whitespace next
 * to the caret, then the letters or the punctuation that follow), or up to
 * the line break or the end of the block. Pending deletions next to the
 * caret are stepped over first, and those inside a word or line are part of
 * the range (they are skipped when it is marked). `null` when there is
 * nothing in the block to delete in that direction.
 */
function $getDeletionRange(
  leaves: readonly Leaf[],
  offset: number,
  isBackward: boolean,
  granularity: Granularity,
): null | [number, number] {
  const step = isBackward ? -1 : 1;
  const edge = (leaf: Leaf) =>
    isBackward ? leaf.start : leaf.start + leaf.size;
  const isPendingDeletion = (leaf: Leaf) =>
    !leaf.opaque && $deletionIDs(leaf.node).length > 0;
  const near = $skipPendingDeletions(leaves, offset, isBackward);
  let leaf = leafAt(leaves, near, isBackward);
  if (leaf === null) {
    return null;
  }
  let far = near;
  if (granularity === 'character') {
    const {node} = leaf;
    // A token is deleted whole, as the editor deletes it. A character of
    // other text that cannot be split is refused unless it is all of it, or
    // the typist's own pending insertion (see `$deleteAsSuggestion`).
    far =
      $isTextNode(node) && !node.isToken()
        ? near +
          step *
            characterSize(node.getTextContent(), near - leaf.start, isBackward)
        : edge(leaf);
  } else {
    let wordClass: null | 1 | 2 = null;
    for (; leaf !== null; leaf = leafAt(leaves, far, isBackward)) {
      if (isPendingDeletion(leaf)) {
        far = edge(leaf);
        continue;
      }
      const {node} = leaf;
      if (!$isTextNode(node)) {
        // A line break ends a line, and anything else is a word of its own
        if (
          far === near &&
          (granularity === 'word' || !$isLineBreakNode(node))
        ) {
          far = edge(leaf);
        }
        if (granularity === 'word' || $isLineBreakNode(node)) {
          break;
        }
        continue;
      }
      if (granularity === 'lineboundary') {
        far = edge(leaf);
        continue;
      }
      const text = node.getTextContent();
      const at = far - leaf.start;
      const size = characterSize(text, at, isBackward);
      const kind = characterClass(
        isBackward ? text.slice(at - size, at) : text.slice(at, at + size),
      );
      if (kind !== 0) {
        if (wordClass !== null && wordClass !== kind) {
          break;
        }
        wordClass = kind;
      } else if (wordClass !== null) {
        break;
      }
      far += step * size;
    }
  }
  return far === near ? null : isBackward ? [far, offset] : [offset, far];
}

/**
 * Extend the collapsed `selection` by `granularity` with the browser's
 * `Selection.modify`, as the core does to delete a word or a line (it knows
 * the platform's word boundaries, and where a wrapped line starts). `false`
 * without a DOM that can do it.
 */
function $extendSelectionNatively(
  selection: RangeSelection,
  leaves: readonly Leaf[],
  offset: number,
  isBackward: boolean,
  granularity: Granularity,
): boolean {
  const rootElement = $getEditor().getRootElement();
  const domSelection =
    rootElement !== null
      ? getDOMSelection(rootElement.ownerDocument.defaultView)
      : null;
  if (domSelection === null || typeof domSelection.modify !== 'function') {
    return false;
  }
  // Like the DOM-less path, from past the pending deletions next to the
  // caret: the browser would otherwise extend over text that is skipped
  const near = $skipPendingDeletions(leaves, offset, isBackward);
  const leaf = near !== offset ? leafAt(leaves, near, isBackward) : null;
  let extended = selection;
  if (leaf !== null) {
    const {node} = leaf;
    const moved = $isTextNode(node)
      ? node.select(near - leaf.start, near - leaf.start)
      : isBackward
        ? node.selectNext(0, 0)
        : node.selectPrevious();
    extended = moved;
  } else if (near !== offset) {
    // Only pending deletions up to the end of the block
    return true;
  }
  extended.modify('extend', isBackward, granularity);
  return true;
}

interface DeletionStep {
  /** `mark` as a pending deletion, `remove` for real, or `skip` */
  action: 'mark' | 'remove' | 'skip';
  /**
   * For `remove`: the units are taken out of the TextNode (which cannot be
   * split into its own class) rather than split off it and removed
   */
  splice: boolean;
  /** The units of the leaf that the range covers */
  from: number;
  to: number;
  leaf: Leaf;
  /** The node that holds exactly those units, once the leaf is split */
  target: LexicalNode;
}

/**
 * Delete in Suggesting mode: the selection, or from the caret by
 * `granularity`. Text is marked as a pending deletion (also someone else's
 * pending insertion, which stays one under the deletion), the typist's own
 * pending insertions are removed, and text that is already a pending
 * deletion is stepped over. The caret is left at the start or at the end of
 * what was deleted.
 *
 * A TextNode that cannot be split into its own class (see
 * {@link $isUnsplittableText}) is marked only when the range covers all of
 * it, and a token always is, as the editor deletes it whole. The typist's
 * own pending insertion in one is taken out of its text. With `replacing`
 * (the selection that typed or pasted text replaces), the range holds none
 * that is not their own pending insertion or a token: the text would be
 * inserted into it.
 *
 * Nothing changes when it returns a reason to refuse: the range leaves the
 * block, or holds content that cannot be marked.
 */
function $deleteAsSuggestion(
  dep: SuggestionDependency,
  isBackward: boolean,
  granularity: null | Granularity,
  collapseTo: 'start' | 'end',
  replacing = false,
): null | SuggestionRefusalReason {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return 'unsupported';
  }
  const initialSelection = selection.clone();
  const $refuse = (reason: SuggestionRefusalReason) => {
    $setSelection(initialSelection);
    return reason;
  };
  const block = $getBlock(selection.anchor.getNode());
  if (block === null) {
    return 'unsupported';
  }
  let {leaves, offsets} = $collectLeaves(block, [
    selection.anchor,
    selection.focus,
  ]);
  if (offsets[0] < 0 || offsets[1] < 0) {
    return 'block-boundary';
  }
  let from = Math.min(offsets[0], offsets[1]);
  let to = Math.max(offsets[0], offsets[1]);
  if (from === to) {
    if (granularity === null) {
      return null;
    }
    if (
      granularity !== 'character' &&
      $extendSelectionNatively(selection, leaves, from, isBackward, granularity)
    ) {
      const extended = $getSelection();
      if (!$isRangeSelection(extended)) {
        return $refuse('unsupported');
      }
      const origin = from;
      ({leaves, offsets} = $collectLeaves(block, [
        extended.anchor,
        extended.focus,
      ]));
      if (offsets[0] < 0 || offsets[1] < 0 || offsets[0] === offsets[1]) {
        return $refuse('block-boundary');
      }
      from = Math.min(origin, offsets[0], offsets[1]);
      to = Math.max(origin, offsets[0], offsets[1]);
    } else {
      const range = $getDeletionRange(leaves, from, isBackward, granularity);
      if (range === null) {
        return 'block-boundary';
      }
      [from, to] = range;
    }
  }
  const {session} = dep.init;
  const gesture = session.gestureID;
  const isGestureDeletion = (leaf: null | Leaf) =>
    gesture !== null &&
    leaf !== null &&
    !leaf.opaque &&
    $deletionIDs(leaf.node).includes(gesture);
  // Deleting next to the pending deletion of the gesture extends it
  let extendsGesture =
    isGestureDeletion(leafAt(leaves, from, true)) ||
    isGestureDeletion(leafAt(leaves, to, false));
  const steps: DeletionStep[] = [];
  for (const leaf of leaves) {
    const end = leaf.start + leaf.size;
    if (leaf.size === 0 || end <= from || leaf.start >= to) {
      continue;
    }
    if (leaf.opaque) {
      return $refuse('unsupported');
    }
    const {node} = leaf;
    const step: DeletionStep = {
      action: 'mark',
      from: Math.max(from, leaf.start) - leaf.start,
      leaf,
      splice: false,
      target: node,
      to: Math.min(to, end) - leaf.start,
    };
    if ($deletionIDs(node).length > 0) {
      step.action = 'skip';
      extendsGesture = extendsGesture || isGestureDeletion(leaf);
    } else if ($insertionIDs(node).some(id => isOwnSuggestionID(dep, id))) {
      step.action = 'remove';
    }
    if ($isUnsplittableText(node)) {
      if (node.isToken()) {
        // Deleted whole, as the editor deletes a token
        if (step.action !== 'skip') {
          step.from = 0;
          step.to = leaf.size;
        }
      } else if (step.action === 'remove' && $isOwnInsertionOnly(dep, node)) {
        // Only the typist's own text: what the range covers is taken out
        step.splice = step.from > 0 || step.to < leaf.size;
      } else if (
        replacing ||
        (step.action !== 'skip' && (step.from > 0 || step.to < leaf.size))
      ) {
        // A pending deletion of part of it would cover all of it, and so
        // would text inserted into it
        return $refuse('unsplittable-text');
      }
    }
    steps.push(step);
  }
  let id: null | string = null;
  for (const step of steps) {
    const {leaf} = step;
    const {node} = leaf;
    if (step.action === 'skip' || step.splice) {
      continue;
    }
    if ($isTextNode(node) && (step.from > 0 || step.to < leaf.size)) {
      const parts = node.splitText(
        ...(step.from > 0 ? [step.from] : []),
        ...(step.to < leaf.size ? [step.to] : []),
      );
      $recordSplitPieces(SuggestedDeletionExtension, node, parts);
      step.target = parts[step.from > 0 ? 1 : 0];
    }
    if (step.action === 'mark') {
      if (id === null) {
        id =
          extendsGesture && gesture !== null ? gesture : mintSuggestionID(dep);
      }
      const markID = id;
      $setState(
        step.target,
        SuggestedDeletionExtension.__markFlavor.state,
        prev => [...prev, markID],
      );
    }
  }
  // The caret, before the removals move it to where the removed text was
  const atStart = collapseTo === 'start';
  const edge = steps[atStart ? 0 : steps.length - 1];
  if (edge !== undefined) {
    const {target} = edge;
    if ($isTextNode(target)) {
      let offset = atStart ? 0 : target.getTextContentSize();
      if (edge.splice) {
        // Where the units taken out were
        offset = edge.from;
      } else if (edge.action === 'skip') {
        offset = atStart ? edge.from : edge.to;
      }
      target.select(offset, offset);
    } else if (atStart) {
      target.selectPrevious();
    } else {
      target.selectNext(0, 0);
    }
  }
  for (const step of steps) {
    if (step.splice && $isTextNode(step.target)) {
      step.target.spliceText(step.from, step.to - step.from, '');
    } else if (step.action === 'remove') {
      step.target.remove();
    }
  }
  session.deletedID = id;
  if (id !== null) {
    session.gestureID = id;
  }
  // The text stays in the document: what is typed next is not text that
  // replaced it, for the rule of any flavor
  $keepReplacedSelection($getEditor());
  return null;
}

/** The leaves right before and right after a collapsed caret, in its block. */
function $getCaretLeaves(
  point: PointType,
): [null | LexicalNode, null | LexicalNode] {
  const node = point.getNode();
  if ($isTextNode(node)) {
    return [
      point.offset === 0 ? $getAdjacentLeaf(node, 'previous') : node,
      point.offset === node.getTextContentSize()
        ? $getAdjacentLeaf(node, 'next')
        : node,
    ];
  }
  const $descend = (child: null | LexicalNode, toLast: boolean) => {
    while ($isElementNode(child) && child.isInline()) {
      const next: null | LexicalNode = toLast
        ? child.getLastChild()
        : child.getFirstChild();
      if (next === null) {
        break;
      }
      child = next;
    }
    return child;
  };
  return $isElementNode(node)
    ? [
        $descend(node.getChildAtIndex(point.offset - 1), true),
        $descend(node.getChildAtIndex(point.offset), false),
      ]
    : [null, null];
}

/** Whether the selection is a caret next to a leaf of the suggestion `id`. */
function $isCaretAtSuggestion(id: string): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return false;
  }
  const [before, after] = $getCaretLeaves(selection.anchor);
  return $hasSuggestionID(before, id) || $hasSuggestionID(after, id);
}

/**
 * Before text is inserted at a caret: when the caret is in or right before
 * the pending deletion of the gesture (after Backspace, say), move it after
 * that deletion, so that the text reads old then new. A caret right after
 * the typist's own pending insertion stays, the text joins that.
 */
function $moveCaretPastGestureDeletion(dep: SuggestionDependency): void {
  const selection = $getSelection();
  const gesture = dep.init.session.gestureID;
  if (
    gesture === null ||
    !$isRangeSelection(selection) ||
    !selection.isCollapsed()
  ) {
    return;
  }
  const [before, after] = $getCaretLeaves(selection.anchor);
  if (
    before !== null &&
    !before.is(after) &&
    $insertionIDs(before).some(id => isOwnSuggestionID(dep, id))
  ) {
    return;
  }
  let last: null | LexicalNode = null;
  for (
    let leaf = after;
    leaf !== null && $deletionIDs(leaf).includes(gesture);
    leaf = $getAdjacentLeaf(leaf, 'next')
  ) {
    last = leaf;
  }
  if ($isTextNode(last)) {
    const size = last.getTextContentSize();
    last.select(size, size);
  } else if (last !== null) {
    last.selectNext(0, 0);
  }
  if (last !== null) {
    dep.init.session.replacementID = gesture;
  }
}

/**
 * At the end of a composition, take the tabs out of the text it composed in
 * the caret's block (compared with `base`, the editor state from before the
 * composition): a tab is refused however it arrives, and a composition
 * cannot be cancelled. Firefox delivers text that an automation inserts
 * (Playwright's `insertText`), and that some input methods commit, as a
 * composition. The rest of the composed text is recorded as usual, and a
 * TabNode that the composition created is removed. Returns whether any tab
 * was taken out.
 */
function $removeComposedTabs(base: EditorState): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return false;
  }
  const block = $getBlock(selection.anchor.getNode());
  if (block === null) {
    return false;
  }
  // @internal access: the nodes of an editor state that is not active
  const prevNodes = base._nodeMap;
  let removedAny = false;
  for (const node of block.getAllTextNodes()) {
    const text = node.getTextContent();
    const prevNode = prevNodes.get(node.getKey());
    // @internal access: the text of the node in `base`
    const prevText = $isTextNode(prevNode) ? prevNode.__text : null;
    if (!text.includes('\t') || prevText === text) {
      continue;
    }
    if ($isTabNode(node)) {
      if (prevNode === undefined) {
        node.remove();
        removedAny = true;
      }
      continue;
    }
    const key = node.getKey();
    const {anchor, focus} = selection;
    const [start, end] =
      prevText === null
        ? [0, text.length]
        : getInsertedRange(
            prevText,
            text,
            anchor.type === 'text' && anchor.key === key ? anchor.offset : -1,
          );
    let next = text.slice(0, start);
    // The new offset of each offset of `text`
    const offsets: number[] = [];
    for (let i = start; i < end; i++) {
      offsets[i] = next.length;
      if (text[i] !== '\t') {
        next += text[i];
      }
    }
    if (next.length === end) {
      continue;
    }
    const shift = end - next.length;
    next += text.slice(end);
    const moved = (offset: number) =>
      offset <= start
        ? offset
        : offset >= end
          ? offset - shift
          : offsets[offset];
    removedAny = true;
    if (next === '' && prevNode === undefined) {
      node.remove();
      continue;
    }
    node.setTextContent(next);
    for (const point of [anchor, focus]) {
      if (point.type === 'text' && point.key === key) {
        point.set(key, moved(point.offset), 'text');
      }
    }
  }
  return removedAny;
}

/** The plain text of a paste or drop, or `null` when the event has none. */
function getEventPlainText(
  event: ClipboardEvent | InputEvent | KeyboardEvent,
): null | string {
  const data =
    'clipboardData' in event && event.clipboardData
      ? event.clipboardData
      : 'dataTransfer' in event && event.dataTransfer
        ? event.dataTransfer
        : null;
  const text = data !== null ? data.getData('text/plain') : '';
  if (text !== '') {
    return text;
  }
  // A replacement that the browser reports with its text only
  return 'data' in event && typeof event.data === 'string'
    ? event.data
    : data !== null
      ? ''
      : null;
}

function registerSuggestingMode(
  editor: LexicalEditor,
  dep: SuggestionDependency,
): () => void {
  const {session} = dep.init;
  const refuse = (
    command: LexicalCommand<unknown>,
    reason: SuggestionRefusalReason,
  ): true => {
    editor.dispatchCommand(SUGGESTION_REFUSED_COMMAND, {command, reason});
    return true;
  };
  // A refusal goes first among the critical handlers, ahead of those of
  // other extensions at the same priority whatever the order they were
  // registered in (TabIndentationExtension indents at critical priority):
  // Lexical calls the handlers of one priority in the order they were added,
  // and this mode is registered again whenever `suggesting` turns on.
  const refuseCommand = <P>(
    command: LexicalCommand<P>,
    reason: SuggestionRefusalReason,
  ) =>
    editor.registerCommand(
      command,
      () => refuse(command as LexicalCommand<unknown>, reason),
      COMMAND_PRIORITY_BEFORE_CRITICAL,
    );
  const $delete = <P>(
    command: LexicalCommand<P>,
    isBackward: boolean,
    granularity: null | Granularity,
    collapseTo: 'start' | 'end',
    replacing = false,
  ): boolean => {
    const reason = $deleteAsSuggestion(
      dep,
      isBackward,
      granularity,
      collapseTo,
      replacing,
    );
    if (reason !== null) {
      refuse(command as LexicalCommand<unknown>, reason);
    }
    return reason === null;
  };
  const registerDelete = (
    command: LexicalCommand<boolean>,
    granularity: Granularity,
  ) =>
    editor.registerCommand(
      command,
      isBackward => {
        $delete(command, isBackward, granularity, isBackward ? 'start' : 'end');
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  /**
   * Insert `raw` as plain text of one line in place of the selection, which
   * is marked as a pending deletion: the inserted-text rule makes the text a
   * pending insertion.
   */
  const $insertPlainText = <P>(
    command: LexicalCommand<P>,
    raw: string,
  ): true => {
    const text = raw.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (text.includes('\n') || (text === '' && raw !== '')) {
      return refuse(command as LexicalCommand<unknown>, 'multiline');
    }
    if (text === '' || text.includes('\t')) {
      // Nothing that is text (an image, a file), or a tab, which is refused
      // when typed too
      return refuse(command as LexicalCommand<unknown>, 'unsupported');
    }
    if ($prepareInsertion(command)) {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertText(text);
      }
    }
    return true;
  };
  /**
   * Make the selection a caret where inserted text belongs: a selection is
   * marked as a pending deletion with the caret after it. `false` when that
   * was refused, also when the text would land in a TextNode that cannot be
   * split into its own class (see {@link $isTypingIntoUnsplittableText}).
   */
  const $prepareInsertion = <P>(command: LexicalCommand<P>): boolean => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      refuse(command as LexicalCommand<unknown>, 'unsupported');
      return false;
    }
    // A replacement prepared earlier in this batch of updates is over once
    // the caret has left its suggestion
    const replacement = session.replacementID;
    if (
      replacement !== null &&
      (!selection.isCollapsed() || !$isCaretAtSuggestion(replacement))
    ) {
      session.replacementID = null;
    }
    if (!selection.isCollapsed()) {
      if (!$delete(command, false, null, 'end', true)) {
        return false;
      }
      // The text that follows is the insertion of what was just marked
      session.replacementID = session.deletedID;
      return true;
    }
    if ($isTypingIntoUnsplittableText(dep, selection.anchor)) {
      refuse(command as LexicalCommand<unknown>, 'unsplittable-text');
      return false;
    }
    const initialSelection = selection.clone();
    const initialReplacement = session.replacementID;
    $moveCaretPastGestureDeletion(dep);
    const caret = $getSelection();
    if (
      $isRangeSelection(caret) &&
      $isTypingIntoUnsplittableText(dep, caret.anchor)
    ) {
      // Past a deletion, next to such a node: the caret stays where it was
      $setSelection(initialSelection);
      session.replacementID = initialReplacement;
      refuse(command as LexicalCommand<unknown>, 'unsplittable-text');
      return false;
    }
    return true;
  };
  return mergeRegister(
    editor.registerUpdateListener(({editorState}) => {
      session.pendingID = null;
      session.assigned.clear();
      session.decided.clear();
      // A composition's text gets its id when it ends
      if (!editor.isComposing()) {
        session.replacementID = null;
        session.compositionBase = null;
      }
      const gesture = session.gestureID;
      // The gesture ends when the caret leaves its suggestion. A composition
      // is judged once it ends: its text has no ids until then.
      if (
        gesture !== null &&
        !editor.isComposing() &&
        !editorState.read(() => $isCaretAtSuggestion(gesture), {editor})
      ) {
        session.gestureID = null;
      }
    }),
    // The end of a composition, in the update that ends it (which also
    // changes the node it composed in)
    editor.registerNodeTransform(RootNode, () => {
      const base = session.compositionBase;
      if (
        base === null ||
        editor.isComposing() ||
        $hasUpdateTag(COLLABORATION_TAG) ||
        $hasUpdateTag(HISTORIC_TAG)
      ) {
        return;
      }
      session.compositionBase = null;
      if ($removeComposedTabs(base)) {
        refuse(
          COMPOSITION_END_COMMAND as LexicalCommand<unknown>,
          'unsupported',
        );
      }
    }),
    registerDelete(DELETE_CHARACTER_COMMAND, 'character'),
    registerDelete(DELETE_WORD_COMMAND, 'word'),
    registerDelete(DELETE_LINE_COMMAND, 'lineboundary'),
    editor.registerCommand(
      REMOVE_TEXT_COMMAND,
      () => {
        $delete(REMOVE_TEXT_COMMAND, true, null, 'start');
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      CUT_COMMAND,
      event => {
        const selection = $getSelection();
        if (event !== null && 'preventDefault' in event) {
          event.preventDefault();
        }
        if (!$isRangeSelection(selection)) {
          return refuse(CUT_COMMAND as LexicalCommand<unknown>, 'unsupported');
        }
        if (selection.isCollapsed()) {
          return true;
        }
        // What a copy puts on the clipboard: the preview of the selection
        const data = $getClipboardDataFromSelection(selection);
        if ($delete(CUT_COMMAND, true, null, 'start')) {
          const clipboardData =
            event !== null && 'clipboardData' in event
              ? event.clipboardData
              : null;
          if (clipboardData) {
            setLexicalClipboardDataTransfer(clipboardData, data);
          } else {
            // A keyboard shortcut: through a copy event of the editor's own
            copyToClipboard(editor, null, data).catch(() => {});
          }
        }
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      CONTROLLED_TEXT_INSERTION_COMMAND,
      payload => {
        if (typeof payload === 'string') {
          if (payload.includes('\t')) {
            // A tab is refused however it arrives
            return refuse(
              CONTROLLED_TEXT_INSERTION_COMMAND as LexicalCommand<unknown>,
              'unsupported',
            );
          }
          // The editor's own handler inserts the text at the caret, unless
          // the selection could not be marked
          return !$prepareInsertion(CONTROLLED_TEXT_INSERTION_COMMAND);
        }
        // A paste, a drop or a replacement that the browser reports as
        // input: its plain text
        return $insertPlainText(
          CONTROLLED_TEXT_INSERTION_COMMAND,
          getEventPlainText(payload) || '',
        );
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      event => {
        const text = getEventPlainText(event);
        if ('preventDefault' in event) {
          event.preventDefault();
        }
        return text === null
          ? refuse(PASTE_COMMAND as LexicalCommand<unknown>, 'unsupported')
          : $insertPlainText(PASTE_COMMAND, text);
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      COMPOSITION_START_COMMAND,
      () => {
        if (!editor.isComposing()) {
          session.compositionBase = editor.getEditorState();
        }
        const selection = $getSelection();
        if (
          !$prepareInsertion(COMPOSITION_START_COMMAND) &&
          $isRangeSelection(selection)
        ) {
          // A composition cannot be refused: when the selection cannot be
          // marked, compose after it instead of over it
          const {key, offset, type} = selection.isBackward()
            ? selection.anchor
            : selection.focus;
          const caret = selection.clone();
          caret.anchor.set(key, offset, type);
          caret.focus.set(key, offset, type);
          $setSelection(caret);
          $keepReplacedSelection(editor);
        }
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    // A drop would move text: the editor's own handler removes the dragged
    // selection for real and inserts it elsewhere. Not handling the event
    // would leave the move to the browser, so it is prevented.
    editor.registerCommand(
      DROP_COMMAND,
      event => {
        event.preventDefault();
        return refuse(DROP_COMMAND as LexicalCommand<unknown>, 'unsupported');
      },
      COMMAND_PRIORITY_BEFORE_CRITICAL,
    ),
    // A tab that arrives as text input with no key event (an input method,
    // dictation, an automation's insertText): the editor would let the
    // browser insert it, and Chromium puts it in an element of its own
    // inside the text's, which the editor does not read back correctly. It
    // is refused before the browser inserts it, as a typed tab is.
    editor.registerCommand(
      BEFORE_INPUT_COMMAND,
      event => {
        if (
          (event.inputType === 'insertText' ||
            event.inputType === 'insertTranspose') &&
          typeof event.data === 'string' &&
          event.data.includes('\t')
        ) {
          event.preventDefault();
          return refuse(
            BEFORE_INPUT_COMMAND as LexicalCommand<unknown>,
            'unsupported',
          );
        }
        return false;
      },
      COMMAND_PRIORITY_BEFORE_CRITICAL,
    ),
    refuseCommand(INSERT_PARAGRAPH_COMMAND, 'block-boundary'),
    refuseCommand(INSERT_LINE_BREAK_COMMAND, 'unsupported'),
    refuseCommand(INSERT_TAB_COMMAND, 'unsupported'),
    refuseCommand(FORMAT_TEXT_COMMAND, 'formatting'),
    refuseCommand(FORMAT_ELEMENT_COMMAND, 'formatting'),
    refuseCommand(INDENT_CONTENT_COMMAND, 'formatting'),
    refuseCommand(OUTDENT_CONTENT_COMMAND, 'formatting'),
    () => {
      session.compositionBase = null;
      session.gestureID = null;
      session.pendingID = null;
      session.replacementID = null;
      session.assigned.clear();
      session.decided.clear();
    },
  );
}

/** Set while the HTML of a clipboard preview is generated */
let isExportingPreviewHTML = false;

function $isLeaf(node: LexicalNode): node is LexicalNode {
  return !$isElementNode(node);
}

/** Whether `node` or a node below it is a pending insertion or deletion. */
function $holdsSuggestion(node: LexicalNode, deep: boolean): boolean {
  if (!$isElementNode(node)) {
    return $insertionIDs(node).length > 0 || $deletionIDs(node).length > 0;
  }
  if (deep) {
    for (
      let child = node.getFirstChild();
      child !== null;
      child = child.getNextSibling()
    ) {
      if ($holdsSuggestion(child, deep)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether what the clipboard serializes of `selection` holds a pending
 * insertion or deletion. A range selection lists every leaf it covers; any
 * other selection (a NodeSelection of a paragraph, the cells of a table
 * selection) is serialized with everything below its nodes.
 */
function $hasSuggestions(
  selection: null | BaseSelection,
): selection is BaseSelection {
  if (selection === null) {
    return false;
  }
  const deep = !$isRangeSelection(selection);
  return selection.getNodes().some(node => $holdsSuggestion(node, deep));
}

/**
 * The clipboard content of a selection that holds suggestions, for one MIME
 * type: its preview, as if every suggestion were accepted. `$next` is what
 * the editor would put on the clipboard.
 */
function $exportPreview(
  mimeType: 'application/x-lexical-editor' | 'text/html' | 'text/plain',
  selection: null | BaseSelection,
  $next: () => null | string,
): null | string {
  if (!$hasSuggestions(selection)) {
    return $next();
  }
  if (mimeType === 'text/plain') {
    return $getProjectedTextContent(selection, acceptAll);
  }
  if (mimeType === 'text/html') {
    // The export of each pending deletion is left out, see the override
    isExportingPreviewHTML = true;
    try {
      return $next();
    } finally {
      isExportingPreviewHTML = false;
    }
  }
  const content = $next();
  if (content === null) {
    return null;
  }
  const data = JSON.parse(content) as {nodes: SerializedLexicalNode[]};
  return JSON.stringify({
    ...data,
    nodes: projectSerializedNodes(data.nodes, acceptAll),
  });
}

/**
 * The dependencies of {@link SuggestionExtension}: the two flavors, and the
 * clipboard preview.
 *
 * @__NO_SIDE_EFFECTS__
 */
function createSuggestionDependencies(): AnyLexicalExtensionArgument[] {
  return [
    SuggestedInsertionExtension,
    SuggestedDeletionExtension,
    configExtension(DOMRenderExtension, {
      overrides: [
        domOverride([$isLeaf], {
          $exportDOM: (node, $next) => {
            if (!isExportingPreviewHTML) {
              return $next();
            }
            if ($deletionIDs(node).length > 0) {
              return {element: null};
            }
            // No suggestion ids in a preview, also when a flavor exports
            // its ids (`exportIDsToHTML`): removed once every override has
            // run, whatever their order
            const output = $next();
            const {after} = output;
            return {
              ...output,
              after: generated => {
                const element = after ? after.call(node, generated) : generated;
                const target = element || generated;
                if (isHTMLElement(target)) {
                  target.removeAttribute(SuggestedInsertionExtension.attribute);
                  target.removeAttribute(SuggestedDeletionExtension.attribute);
                }
                return element;
              },
            };
          },
        }),
      ],
    }),
    configExtension(GetClipboardDataExtension, {
      $exportMimeType: {
        'application/x-lexical-editor': [
          (selection, $next) =>
            $exportPreview('application/x-lexical-editor', selection, $next),
        ],
        'text/html': [
          (selection, $next) => $exportPreview('text/html', selection, $next),
        ],
        'text/plain': [
          (selection, $next) => $exportPreview('text/plain', selection, $next),
        ],
      },
    }),
  ];
}

/**
 * Suggesting mode (suggestions, or track changes) on mark flavors: while
 * `suggesting` is on, local edits are recorded in the document as pending
 * insertions and pending deletions instead of changing its text, and
 * {@link $acceptSuggestion} and {@link $rejectSuggestion} decide them.
 *
 * A suggestion is an id on ordinary leaves, in two mark flavors:
 * {@link SuggestedInsertionExtension} (text the suggestion adds) and
 * {@link SuggestedDeletionExtension} (text it removes). A replacement of
 * "Q3" by "Q4" is the run "Q3" as a pending deletion followed by the run
 * "Q4" as a pending insertion, both with the same id. Who made a suggestion,
 * when, and what was said about it are not in the document: keep them in
 * your own store by id, and provide `author`, `createSuggestionID` and
 * `isOwnSuggestion`.
 *
 * In Suggesting mode, within one block:
 *
 * - Typed, composed and pasted text becomes the typist's pending insertion,
 *   wherever it lands: inside someone else's pending insertion or deletion
 *   it is a run of its own. Next to their own pending insertion it joins
 *   that. This is the flavors' inserted-text rule, which runs as a root
 *   transform, so it also covers text that no command inserted (an input
 *   method, autocorrect, spellcheck).
 * - Backspace and Delete, by character, word or line, and deleting a
 *   selection, mark the text as a pending deletion and move the caret past
 *   it. The typist's own pending insertion is removed for real, and text
 *   that is already a pending deletion is stepped over. Someone else's
 *   pending insertion is marked too, and stays a pending insertion under
 *   the deletion: rejecting the insertion removes the text, and accepting
 *   or rejecting the deletion leaves the insertion pending (see
 *   {@link $acceptSuggestion}).
 * - Text deleted without a command (a DOM mutation, as some input methods
 *   delete, or code that shortens a TextNode in a local update) is put back
 *   as a pending deletion by the same root transform, with the caret before
 *   it (also after a forward delete, which then does not move on when it is
 *   repeated). The transform compares the update with the state before it
 *   around the caret, so this covers a change within one block that leaves
 *   a collapsed caret after it. It does not cover, and these delete for
 *   real: an update that leaves a range selection or none (as code does on
 *   an editor without focus), a mutation that joins two blocks or removes a
 *   block, a leaf whose parent is gone with it (a whole link), and a line
 *   break. To delete for real from code, turn `suggesting` off around the
 *   update, in a `{discrete: true}` update made outside another update: the
 *   transform runs again at the end of every later update before it
 *   commits, and reads `suggesting` then.
 * - Typing over a selection marks it as a pending deletion and makes the
 *   text the pending insertion of the same suggestion. So does typing right
 *   after deleting: the text lands after the deletion.
 * - A paste, and a paste or replacement that the browser reports as input,
 *   insert the plain text of the clipboard, when it is one line. Cut marks
 *   the selection, and puts on the clipboard what a copy does.
 * - Text in a TextNode that cannot be split into nodes of its own class (a
 *   code highlighting token, a hashtag or another text entity, a token or
 *   segmented node) is never partly a suggestion, which could only cover all
 *   of it: editing part of one is refused, and so is typing right next to
 *   one where the editor or a transform would add the text to it (unless it
 *   is all the typist's own pending insertion). Deleting one whole is a
 *   pending deletion of exactly it, and a token is always deleted whole, as
 *   the editor deletes it. Text that no command inserted into one, beside
 *   text that was there, is taken back out (also composed text, when the
 *   composition ends), and text that no command deleted from one is put
 *   back without a suggestion where the node's transform merges it back.
 * - What cannot be recorded yet is refused, leaving the document as it was
 *   and dispatching {@link SUGGESTION_REFUSED_COMMAND}: splitting or joining
 *   blocks, inserting or deleting a line break, tabs (typed, pasted, input
 *   as text, or composed: a tab is taken out of composed text when the
 *   composition ends), formatting, alignment and indentation, a paste of
 *   several lines or of nothing that is text, a drop (a drag and drop would
 *   move text for real). These refusals are registered at
 *   `COMMAND_PRIORITY_BEFORE_CRITICAL`, ahead of other extensions' critical
 *   handlers (`TabIndentationExtension`'s indent): only a handler that is
 *   registered at that priority after `suggesting` turned on runs before
 *   them. Only the core's commands are intercepted:
 *   disable the application's own structural commands (lists, tables, block
 *   type) while `suggesting` is on. Markdown shortcuts
 *   (`registerMarkdownShortcuts` of `@lexical/markdown`) run from an update
 *   listener, not a command, and are not intercepted either: unregister them
 *   while `suggesting` is on. A composition cannot be refused: over a
 *   selection that cannot be marked, the refusal is dispatched and the text
 *   is composed after the selection instead.
 *
 * Outside Suggesting mode edits are not recorded: text typed inside a
 * pending insertion joins it, and deleting pending text deletes it. Pasted
 * content never keeps the suggestion ids it carries, in either mode.
 *
 * In both modes, a copy, cut or drag of a selection that holds suggestions
 * puts its preview on the clipboard (`text/plain`, `text/html` and the
 * Lexical format): the text as if they were accepted, without pending
 * deletions and without suggestion ids. This goes through
 * `GetClipboardDataExtension` of `@lexical/clipboard`, which the editor's
 * own copy reads. So in Editing mode, moving text that holds suggestions
 * (cut and paste, or a drag within the editor) settles them as if they were
 * accepted.
 *
 * With `@lexical/history`, each suggested deletion is an undo step of its
 * own: it splits a TextNode and sets NodeState, which history does not merge
 * the way it merges a run of character deletions in Editing mode.
 *
 * Two people deciding the same suggestion at the same time (one accepts,
 * one rejects), or deciding it while someone edits its text, is not
 * resolved here: collaborative editing merges both changes, which can
 * leave half of a replacement. Decide a suggestion in one place (one
 * client, or a server that serializes decisions by id).
 *
 * With `@lexical/y`, text that a collaborator inserts inside a range while
 * someone else, unseen, marks it as a pending deletion ends up under that
 * deletion. Their pending insertion survives the deletion being accepted
 * (see {@link $acceptSuggestion}); ordinary text typed there in Editing mode
 * is deleted with it. Updates that the binding makes on its own (its rerun
 * of transforms over remote content) are not recorded as the user's.
 *
 * Readers that cannot show suggestions should read the accepted view, see
 * {@link $getAcceptedTextContent} and {@link getAcceptedJSON}.
 *
 * @experimental
 */
export const SuggestionExtension: LexicalExtension<
  SuggestionConfig,
  typeof SUGGESTION_NAME,
  SuggestionOutput,
  SuggestionInit
> = defineExtension<
  SuggestionConfig,
  typeof SUGGESTION_NAME,
  SuggestionOutput,
  SuggestionInit
>({
  build: (_editor, config): SuggestionOutput => namedSignals(config),
  config: safeCast<SuggestionConfig>({
    author: '',
    createSuggestionID: createRandomSuggestionID,
    isOwnSuggestion: null,
    suggesting: false,
  }),
  dependencies: createSuggestionDependencies(),
  init: (): SuggestionInit => ({
    session: {
      assigned: new Set(),
      compositionBase: null,
      decided: new Set(),
      deletedID: null,
      gestureID: null,
      minted: new Set(),
      pendingID: null,
      replacementID: null,
    },
  }),
  name: SUGGESTION_NAME,
  register: (editor, _config, state) => {
    const {author, suggesting} = state.getOutput();
    const {session} = state.getInitResult();
    let lastAuthor = author.peek();
    return mergeRegister(
      effect(() => {
        if (author.value !== lastAuthor) {
          lastAuthor = author.value;
          session.minted.clear();
          session.gestureID = null;
        }
      }),
      effect(() => {
        const dep = suggesting.value
          ? getSuggestionDependency(editor)
          : undefined;
        if (dep) {
          return registerSuggestingMode(editor, dep);
        }
      }),
    );
  },
});

/** The ids to decide, each once, noted so that what they remove stays removed. */
function $startDecision(ids: Iterable<string>): string[] {
  const list = Array.from(new Set(ids));
  const dep = getSuggestionDependency($getEditor());
  if (dep && dep.output.suggesting.peek()) {
    for (const id of list) {
      dep.init.session.decided.add(id);
    }
  }
  return list;
}

/**
 * Accept the suggestions `ids` together: the text of their pending deletions
 * is deleted, and their pending insertions become ordinary text (the
 * TextNodes that then no longer differ from their neighbors merge back).
 * Text that another suggestion also covers keeps that suggestion.
 *
 * A pending deletion only deletes text that is in the document for good.
 * Text that is still someone's pending insertion is not removed by
 * accepting a deletion over it: it loses the deletion's id and stays a
 * pending insertion, to be decided on its own (reject it to remove the
 * text). A deletion over a pending insertion is a vote against it, and it
 * is also what a collaborator's concurrent insertion inside the deleted
 * range looks like, which the deletion's author never saw.
 *
 * So the order of decisions matters, and this function fixes it: the
 * insertions of `ids` are accepted first, then the deletions. A deletion in
 * `ids` over an insertion in `ids` therefore deletes the text. The result is
 * what the previews show: the text and the marks of its accepted view are
 * those of `getSuggestionPreviewJSON(json, ids)`, and with every suggestion
 * in `ids` those of that document. Use it for "Accept all", rather than
 * accepting one by one in document order.
 *
 * The structure can differ from the preview's JSON, because the editor
 * normalizes what a decision leaves and a function of JSON does not: an
 * inline element that is left empty (a link whose text was all deleted) is
 * removed here and stays, empty, in the JSON, and TextNodes are merged by
 * the editor's own rules.
 *
 * Works in any mode, and does not need {@link SuggestionExtension}'s
 * Suggesting mode to be on. See {@link SuggestionExtension} about two
 * people deciding the same suggestion.
 *
 * @param ids - The suggestion ids
 * @returns `false` when the document has no leaf of any of them
 *
 * @experimental
 */
export function $acceptSuggestions(ids: Iterable<string>): boolean {
  const list = $startDecision(ids);
  let found = false;
  for (const id of list) {
    found =
      found || $getMarkIDNodes(SuggestedInsertionExtension, id).length > 0;
    $removeMarkID(SuggestedInsertionExtension, id);
  }
  for (const id of list) {
    let spared = false;
    for (const node of $getMarkIDNodes(SuggestedDeletionExtension, id)) {
      found = true;
      if ($insertionIDs(node).length > 0) {
        // Still a pending insertion, of a suggestion that is not in `ids`
        spared = true;
      } else {
        node.remove();
      }
    }
    if (spared) {
      $removeMarkID(SuggestedDeletionExtension, id);
    }
  }
  return found;
}

/**
 * Reject the suggestions `ids` together: the text of their pending
 * insertions is deleted, and their pending deletions become ordinary text
 * again. The order does not matter for rejections. See
 * {@link $acceptSuggestions}.
 *
 * @param ids - The suggestion ids
 * @returns `false` when the document has no leaf of any of them
 *
 * @experimental
 */
export function $rejectSuggestions(ids: Iterable<string>): boolean {
  let found = false;
  for (const id of $startDecision(ids)) {
    for (const node of $getMarkIDNodes(SuggestedInsertionExtension, id)) {
      found = true;
      node.remove();
    }
    found = found || $getMarkIDNodes(SuggestedDeletionExtension, id).length > 0;
    $removeMarkID(SuggestedDeletionExtension, id);
  }
  return found;
}

/**
 * Accept the suggestion `id`: {@link $acceptSuggestions} of one. To accept
 * several, pass them to that function together: accepting a deletion before
 * an insertion it covers leaves the insertion's text in the document (see
 * there).
 *
 * @param id - The suggestion id
 * @returns `false` when the document has no leaf of the suggestion
 *
 * @experimental
 */
export function $acceptSuggestion(id: string): boolean {
  return $acceptSuggestions([id]);
}

/**
 * Reject the suggestion `id`: the text of its pending insertions is deleted,
 * and its pending deletions become ordinary text again. See
 * {@link $acceptSuggestions}.
 *
 * @param id - The suggestion id
 * @returns `false` when the document has no leaf of the suggestion
 *
 * @experimental
 */
export function $rejectSuggestion(id: string): boolean {
  return $rejectSuggestions([id]);
}

/** Which suggestions a projection takes as accepted; the others are rejected */
type IsAccepted = (id: string) => boolean;

function acceptNone(): boolean {
  return false;
}

function acceptAll(): boolean {
  return true;
}

function acceptIDs(ids: undefined | Iterable<string>): IsAccepted {
  if (ids === undefined) {
    return acceptAll;
  }
  const accepted = new Set(ids);
  return id => accepted.has(id);
}

/**
 * Whether a leaf with these pending insertion and deletion ids is left out
 * when the suggestions `isAccepted` accepts are accepted and the others are
 * rejected: a rejected insertion, or an accepted deletion.
 */
function isLeftOut(
  insertionIDs: readonly string[],
  deletionIDs: readonly string[],
  isAccepted: IsAccepted,
): boolean {
  return (
    insertionIDs.some(id => !isAccepted(id)) || deletionIDs.some(isAccepted)
  );
}

function $isLeftOut(node: LexicalNode, isAccepted: IsAccepted): boolean {
  return isLeftOut($insertionIDs(node), $deletionIDs(node), isAccepted);
}

/**
 * The text of `node` without the leaves that are left out, and whether any
 * was. An element that holds none gives its own `getTextContent`.
 */
function $getProjectedText(
  node: LexicalNode,
  isAccepted: IsAccepted,
): {changed: boolean; text: string} {
  if (!$isElementNode(node)) {
    return $isLeftOut(node, isAccepted)
      ? {changed: true, text: ''}
      : {changed: false, text: node.getTextContent()};
  }
  let changed = false;
  let text = '';
  for (
    let child = node.getFirstChild();
    child !== null;
    child = child.getNextSibling()
  ) {
    const projected = $getProjectedText(child, isAccepted);
    changed = changed || projected.changed;
    text += projected.text;
    if (
      $isElementNode(child) &&
      !child.isInline() &&
      child.getNextSibling() !== null
    ) {
      text += '\n\n';
    }
  }
  return changed ? {changed, text} : {changed, text: node.getTextContent()};
}

function $getProjectedTextContent(
  selection: undefined | null | BaseSelection,
  isAccepted: IsAccepted,
): string {
  if (!selection) {
    return $getProjectedText($getRoot(), isAccepted).text;
  }
  const nodes = selection.getNodes();
  if (!$isRangeSelection(selection)) {
    // The selected nodes themselves (a NodeSelection of a decorator, the
    // cells of a table selection), each without what is left out of it
    const keys = new Set(nodes.map(node => node.getKey()));
    let changed = false;
    let text = '';
    // A table selection (of `@lexical/table`, known here by its `tableKey`)
    // joins its cells with a tab and its rows with a line break, as its
    // own `getTextContent` does
    const {tableKey} = selection as {tableKey?: unknown};
    const isOfTable = (node: null | LexicalNode) =>
      node !== null && node.getParentKeys()[0] === tableKey;
    const isCell = (node: LexicalNode) => isOfTable(node.getParent());
    const cells = typeof tableKey === 'string' ? nodes.filter(isCell) : [];
    const rowsWithCells = new Set(cells.map(cell => cell.getParentKeys()[0]));
    let cellIndex = 0;
    for (const node of nodes) {
      if (typeof tableKey === 'string') {
        if (isCell(node)) {
          const next: undefined | LexicalNode = cells[++cellIndex];
          const projected = $getProjectedText(node, isAccepted);
          changed = changed || projected.changed;
          text +=
            projected.text +
            (next === undefined || !next.getParent()!.is(node.getParent())
              ? '\n'
              : '\t');
        } else if (isOfTable(node) && !rowsWithCells.has(node.getKey())) {
          text += '\n';
        }
        continue;
      }
      if (node.getParentKeys().some(key => keys.has(key))) {
        continue;
      }
      const projected = $getProjectedText(node, isAccepted);
      changed = changed || projected.changed;
      text += projected.text;
    }
    return changed ? text : selection.getTextContent();
  }
  if (
    !nodes.some(node => !$isElementNode(node) && $isLeftOut(node, isAccepted))
  ) {
    return selection.getTextContent();
  }
  // As RangeSelection.getTextContent joins the selected nodes, without the
  // leaves that are left out: a block that they leave empty still separates
  // the blocks around it, as an empty block does
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  let text = '';
  let prevWasElement = true;
  for (const node of nodes) {
    if ($isElementNode(node)) {
      if (node.isInline()) {
        prevWasElement = false;
        continue;
      }
      if (!prevWasElement) {
        text += '\n';
      }
      let slotText = '';
      for (const name of $getSlotNames(node)) {
        const slot = $getSlot(node, name);
        if (slot !== null) {
          slotText += $getProjectedText(slot, isAccepted).text;
        }
      }
      text += slotText;
      prevWasElement =
        slotText === '' && !$isLeftEmpty(node, isAccepted, nodes);
      continue;
    }
    if ($isLeftOut(node, isAccepted)) {
      continue;
    }
    prevWasElement = false;
    let content = node.getTextContent();
    if ($isTextNode(node)) {
      const key = node.getKey();
      content = content.slice(
        start.type === 'text' && start.key === key ? start.offset : 0,
        end.type === 'text' && end.key === key ? end.offset : content.length,
      );
    }
    text += content;
  }
  return text;
}

/**
 * Whether none of the selected `nodes` is a leaf of the block `element`
 * that is kept: the block is empty, or what is selected of it is left out.
 */
function $isLeftEmpty(
  element: ElementNode,
  isAccepted: IsAccepted,
  nodes: readonly LexicalNode[],
): boolean {
  return !nodes.some(
    node =>
      !$isElementNode(node) &&
      !$isLeftOut(node, isAccepted) &&
      element.is($getBlock(node)),
  );
}

/**
 * The text of the document, or of `selection`, in the accepted view: as if
 * every pending suggestion were rejected. Pending insertions are left out
 * and pending deletions are ordinary text. This is what a reader that
 * cannot show suggestions should see (search indexing, an export, an
 * agent), since nothing pending has been agreed to. The clipboard gets the
 * preview instead, see {@link SuggestionExtension}.
 *
 * Without pending suggestions in it this is `getTextContent()` of the root
 * or of the selection. With them, the text of the remaining leaves is joined
 * with a blank line between blocks (one line break, in a selection), and the
 * text of slots is not included.
 *
 * @param selection - Limit the text to this selection
 * @returns The text
 *
 * @experimental
 */
export function $getAcceptedTextContent(
  selection?: null | BaseSelection,
): string {
  return $getProjectedTextContent(selection, acceptNone);
}

/**
 * The text of the document, or of `selection`, as if the suggestions `ids`
 * (every pending suggestion, when omitted) were accepted and the others
 * rejected: their pending deletions are left out and their pending
 * insertions are ordinary text. See {@link $getAcceptedTextContent}.
 *
 * @param ids - The suggestions to take as accepted, defaults to all
 * @param selection - Limit the text to this selection
 * @returns The text
 *
 * @experimental
 */
export function $getSuggestionPreviewTextContent(
  ids?: Iterable<string>,
  selection?: null | BaseSelection,
): string {
  return $getProjectedTextContent(selection, acceptIDs(ids));
}

function getSerializedIDs(
  state: undefined | Record<string, unknown>,
  key: string,
): readonly string[] {
  const value = state !== undefined ? state[key] : undefined;
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : [];
}

/**
 * Whether two serialized nodes are plain TextNodes that differ in their
 * text only, as the editor merges them.
 */
function canMergeSerializedText(
  a: SerializedLexicalNode,
  b: SerializedLexicalNode,
): boolean {
  const isPlainText = (node: Record<string, unknown>) =>
    node.type === 'text' &&
    typeof node.text === 'string' &&
    (node.mode === undefined || node.mode === 'normal') &&
    // IS_UNMERGEABLE
    (typeof node.detail !== 'number' || (node.detail & 2) === 0);
  const rest = (node: Record<string, unknown>) =>
    JSON.stringify(
      Object.keys(node)
        .filter(key => key !== 'text')
        .sort()
        .map(key => [key, node[key]]),
    );
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return isPlainText(left) && isPlainText(right) && rest(left) === rest(right);
}

/**
 * Copies of the serialized sibling `nodes` without suggestions and without
 * those that are left out, the plain TextNodes that then differ in their
 * text only merged.
 */
function projectSerializedNodes(
  nodes: readonly SerializedLexicalNode[],
  isAccepted: IsAccepted,
): SerializedLexicalNode[] {
  const projected: SerializedLexicalNode[] = [];
  for (const node of nodes) {
    const next = projectSerializedNode(node, isAccepted);
    const last = projected[projected.length - 1];
    if (next === null) {
      continue;
    }
    if (last !== undefined && canMergeSerializedText(last, next)) {
      const merged = last as SerializedLexicalNode & {text: string};
      merged.text += (next as typeof merged).text;
    } else {
      projected.push(next);
    }
  }
  return projected;
}

/**
 * A copy of the serialized `node` without suggestions, or `null` when it is
 * left out.
 */
function projectSerializedNode<T extends SerializedLexicalNode>(
  node: T,
  isAccepted: IsAccepted,
): null | T {
  const state = node.$;
  if (
    isLeftOut(
      getSerializedIDs(state, SUGGESTED_INSERTION_STATE_KEY),
      getSerializedIDs(state, SUGGESTED_DELETION_STATE_KEY),
      isAccepted,
    )
  ) {
    return null;
  }
  const out: Record<string, unknown> = {...node};
  if (state !== undefined) {
    const {
      [SUGGESTED_INSERTION_STATE_KEY]: _insertion,
      [SUGGESTED_DELETION_STATE_KEY]: _deletion,
      ...rest
    } = state;
    if (Object.keys(rest).length > 0) {
      out.$ = rest;
    } else {
      delete out.$;
    }
  }
  const {children, $slots: slots} = node as {
    $slots?: Record<string, SerializedLexicalNode>;
    children?: SerializedLexicalNode[];
  };
  if (Array.isArray(children)) {
    out.children = projectSerializedNodes(children, isAccepted);
  }
  if (slots !== undefined && slots !== null) {
    const projected: Record<string, SerializedLexicalNode> = {};
    for (const name of Object.keys(slots)) {
      // A slot is not left out: its host requires it
      projected[name] =
        projectSerializedNode(slots[name], isAccepted) || slots[name];
    }
    out.$slots = projected;
  }
  return out as T;
}

function projectSerializedEditorState<T extends SerializedEditorState>(
  serialized: T,
  isAccepted: IsAccepted,
): T {
  return {
    ...serialized,
    root: projectSerializedNode(serialized.root, isAccepted) || serialized.root,
  };
}

/**
 * The accepted view of a serialized editor state (`editorState.toJSON()`),
 * as a new serialized editor state without suggestions: as if every pending
 * suggestion were rejected. Pending insertions are left out, and pending
 * deletions are ordinary text, merged with the plain text next to them as
 * the editor would. The input is not changed.
 *
 * It is a pure function of the JSON and needs no editor, so a server can
 * run it, and feed the result to anything that reads a document (a headless
 * editor for an HTML or Markdown export, a search index, an agent). An
 * inline element that is left without children (a link whose text was all
 * pending) stays in the result, empty.
 *
 * @param serialized - A serialized editor state
 * @returns A serialized editor state without suggestions
 *
 * @experimental
 */
export function getAcceptedJSON<T extends SerializedEditorState>(
  serialized: T,
): T {
  return projectSerializedEditorState(serialized, acceptNone);
}

/**
 * A serialized editor state as if the suggestions `ids` (every pending
 * suggestion, when omitted) were accepted and the others rejected, as a new
 * serialized editor state without suggestions. See {@link getAcceptedJSON}.
 *
 * @param serialized - A serialized editor state
 * @param ids - The suggestions to take as accepted, defaults to all
 * @returns A serialized editor state without suggestions
 *
 * @experimental
 */
export function getSuggestionPreviewJSON<T extends SerializedEditorState>(
  serialized: T,
  ids?: Iterable<string>,
): T {
  return projectSerializedEditorState(serialized, acceptIDs(ids));
}

/** The editor state being read or updated. */
function $getActiveEditorState(): EditorState {
  // @internal access: `editor.getEditorState()` is the committed state, which
  // is not the one an update is working on
  return INTERNAL_getActiveEditorState() || $getEditor().getEditorState();
}

/**
 * {@link getAcceptedJSON} of the active editor state: the pending one,
 * inside an update.
 *
 * @returns A serialized editor state without suggestions
 *
 * @experimental
 */
export function $exportAcceptedJSON(): SerializedEditorState {
  return getAcceptedJSON($getActiveEditorState().toJSON());
}

/**
 * {@link getSuggestionPreviewJSON} of the active editor state: the pending
 * one, inside an update.
 *
 * @param ids - The suggestions to take as accepted, defaults to all
 * @returns A serialized editor state without suggestions
 *
 * @experimental
 */
export function $exportSuggestionPreviewJSON(
  ids?: Iterable<string>,
): SerializedEditorState {
  return getSuggestionPreviewJSON($getActiveEditorState().toJSON(), ids);
}
