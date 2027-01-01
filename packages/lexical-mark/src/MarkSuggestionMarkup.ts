/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  computed,
  getPeerDependencyFromEditor,
  namedSignals,
  type NamedSignalsOutput,
} from '@lexical/extension';
import {domOverride, DOMRenderExtension} from '@lexical/html';
import {
  $createRangeSelection,
  $getDOMSlot,
  $getEditor,
  $getRoot,
  $getSelection,
  $getState,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type AnyLexicalExtensionArgument,
  COMMAND_PRIORITY_EDITOR,
  configExtension,
  createCommand,
  defineExtension,
  type DOMSlot,
  type ElementNode,
  isHTMLElement,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalExtension,
  type LexicalNode,
  mergeRegister,
  type NodeKey,
  type PointType,
  safeCast,
} from 'lexical';

import {
  $getBlock,
  type AnyMarkFlavorExtension,
  registerMarkIDShownRerender,
} from './MarkStateExtension';
import {
  SuggestedDeletionExtension,
  SuggestedInsertionExtension,
} from './MarkSuggestions';

const SUGGESTION_MARKUP_NAME = '@lexical/mark/SuggestionMarkup';

/** The kind of a suggestion's leaves, on the rendered leaf */
const KIND_ATTRIBUTE = 'data-lexical-suggestion';

/**
 * What a suggestion does to a leaf: `insertion` for a pending insertion,
 * `deletion` for a pending deletion.
 *
 * @experimental
 */
export type SuggestionKind = 'insertion' | 'deletion';

/**
 * Configuration for {@link SuggestionMarkupExtension}. Each property is a
 * signal of the same name in its output; assigning a new function re-renders
 * the leaves of every suggestion.
 *
 * @experimental
 */
export interface SuggestionMarkupConfig {
  /**
   * The `aria-description` of a leaf of the pending suggestions `ids` of one
   * `kind`, for example "suggested deletion by Ana", or `null` for none. A
   * leaf under both kinds (a pending deletion of someone else's pending
   * insertion) is described with both, the deletion first, joined with
   * `'; '`. Called while the editor renders: read your own store, do not
   * update the editor. Default `null`.
   */
  describe:
    null | ((kind: SuggestionKind, ids: readonly string[]) => null | string);
  /**
   * The `aria-details` of a leaf of the pending suggestions `ids` (its
   * deletion ids first): the id of the element that holds the suggestion's
   * card, or `null` for none. Called while the editor renders. Default
   * `null`.
   */
  details: null | ((ids: readonly string[]) => null | string);
}

/**
 * Output of {@link SuggestionMarkupExtension}: a signal for each property of
 * {@link SuggestionMarkupConfig}.
 *
 * @experimental
 */
export type SuggestionMarkupOutput = NamedSignalsOutput<SuggestionMarkupConfig>;

type SuggestionMarkupExtensionType = LexicalExtension<
  SuggestionMarkupConfig,
  typeof SUGGESTION_MARKUP_NAME,
  SuggestionMarkupOutput,
  void
>;

/**
 * One suggestion at the selection, see {@link SuggestionAtSelection}.
 *
 * @experimental
 */
export interface SuggestionInfo {
  /** The suggestion id */
  id: string;
  /** What it does to the run: a replacement is `['deletion', 'insertion']` */
  kinds: readonly SuggestionKind[];
  /** The text of its run of leaves, deleted and inserted text in order */
  text: string;
  /** The text of its pending deletion in the run */
  deletedText: string;
  /** The text of its pending insertion in the run */
  insertedText: string;
}

/**
 * The suggestions at or around the selection, see
 * {@link $getSuggestionAtSelection}.
 *
 * @experimental
 */
export interface SuggestionAtSelection {
  /** Their ids, each once, in the order their first runs start */
  ids: readonly string[];
  /** The kinds among them, `deletion` first */
  kinds: readonly SuggestionKind[];
  /** The text of their runs, in document order */
  text: string;
  /**
   * Each run of them, in the order the runs start: a suggestion with
   * several runs at the selection (in two blocks, or around other text) has
   * an entry for each
   */
  suggestions: readonly SuggestionInfo[];
}

/**
 * Called by {@link registerSuggestionAtSelectionListener} when the selection
 * moves to a different suggestion, or off every suggestion (`null`).
 *
 * @experimental
 */
export type SuggestionAtSelectionListener = (
  suggestion: null | SuggestionAtSelection,
  previous: null | SuggestionAtSelection,
) => void;

/**
 * Move the selection to the next suggestion in document order, selecting
 * its whole run (a replacement's deleted and inserted text together).
 * Handled by {@link SuggestionMarkupExtension}; the dispatch returns `false`
 * when there is no suggestion after the selection.
 *
 * @experimental
 */
export const SELECT_NEXT_SUGGESTION_COMMAND: LexicalCommand<void> =
  createCommand('SELECT_NEXT_SUGGESTION_COMMAND');

/**
 * Move the selection to the previous suggestion in document order, see
 * {@link SELECT_NEXT_SUGGESTION_COMMAND}.
 *
 * @experimental
 */
export const SELECT_PREVIOUS_SUGGESTION_COMMAND: LexicalCommand<void> =
  createCommand('SELECT_PREVIOUS_SUGGESTION_COMMAND');

const NO_IDS: readonly string[] = [];

/** The ids of `flavor` on `node` that the flavor renders. */
function $getShownIDs(
  flavor: AnyMarkFlavorExtension,
  node: LexicalNode,
  editor: LexicalEditor,
): readonly string[] {
  const ids: readonly string[] = $getState(node, flavor.__markFlavor.state);
  if (ids.length === 0) {
    return ids;
  }
  const dep = getPeerDependencyFromEditor<AnyMarkFlavorExtension>(
    editor,
    flavor.name,
  );
  if (!dep || dep.output.disabled.peek()) {
    return NO_IDS;
  }
  const isShown = dep.output.isMarkIDShown.peek();
  return ids.filter(id => isShown(id));
}

interface ShownSuggestionIDs {
  deletion: readonly string[];
  insertion: readonly string[];
}

function $getShownSuggestionIDs(
  node: LexicalNode,
  editor: LexicalEditor,
): ShownSuggestionIDs {
  return {
    deletion: $getShownIDs(SuggestedDeletionExtension, node, editor),
    insertion: $getShownIDs(SuggestedInsertionExtension, node, editor),
  };
}

/** A leaf under both kinds is rendered as a deletion */
function getRenderedKind(ids: ShownSuggestionIDs): null | SuggestionKind {
  return ids.deletion.length > 0
    ? 'deletion'
    : ids.insertion.length > 0
      ? 'insertion'
      : null;
}

function setOrRemoveAttribute(
  dom: HTMLElement,
  name: string,
  value: null | string,
): void {
  if (value === null) {
    dom.removeAttribute(name);
  } else {
    dom.setAttribute(name, value);
  }
}

/** Set while a node is exported to HTML, which is not given the markup */
let exportDepth = 0;

/**
 * The `<del>` and `<ins>` elements this module put around the text of a
 * TextNode's DOM. Module scope: a WeakSet of elements holds nothing alive.
 */
let wrappers: undefined | WeakSet<Element>;

function isWrapper(element: Element): boolean {
  return wrappers !== undefined && wrappers.has(element);
}

/** The `<del>` or `<ins>` in the DOM of a TextNode, at any depth below `dom`. */
function getWrapper(dom: Element): null | HTMLElement {
  if (wrappers !== undefined) {
    for (const element of Array.from(dom.querySelectorAll('del, ins'))) {
      if (isWrapper(element)) {
        return element as HTMLElement;
      }
    }
  }
  return null;
}

type TextDOMSlot = DOMSlot<HTMLElement>;
type TextDOMSlotClass = new (
  element: HTMLElement,
  before?: Node | null,
  after?: Node | null,
) => TextDOMSlot;

/** The slot classes below, by the class of the slot they stand in for */
let wrappedSlotClasses: undefined | WeakMap<object, TextDOMSlotClass>;

/**
 * A slot like `slot` that looks through a `<del>` or `<ins>` of this module:
 * where the first child the slot manages is one, the text is the wrapper's
 * first child, and text is inserted into the wrapper. `$setTextContent` reads
 * and writes a TextNode's DOM text with exactly these two methods, so the
 * text is found wherever the slot is: in the keyed element, in an inner
 * formatting element, after another extension's decoration (a `withAfter`
 * boundary) or in an element further down that another extension's
 * `$getDOMSlot` points to (`withElement`), whichever of the two overrides
 * runs first. The slots derived from it look through the wrapper too.
 * `DOMSlot` is not exported as a value, so the class extends that of the
 * slot it stands in for.
 */
function createWrappedTextSlot(slot: TextDOMSlot): TextDOMSlot {
  const Base = slot.constructor as TextDOMSlotClass;
  if (wrappedSlotClasses === undefined) {
    wrappedSlotClasses = new WeakMap();
  }
  let WrappedTextSlot = wrappedSlotClasses.get(Base);
  if (WrappedTextSlot === undefined) {
    const SlotClass: TextDOMSlotClass = class extends Base {
      withAfter(after: Node | undefined | null): TextDOMSlot {
        return new SlotClass(this.element, this.before, after);
      }
      withBefore(before: Node | undefined | null): TextDOMSlot {
        return new SlotClass(this.element, before, this.after);
      }
      withElement<ElementType extends HTMLElement>(
        element: ElementType,
      ): DOMSlot<ElementType> {
        return new SlotClass(
          element,
          this.before,
          this.after,
        ) as unknown as DOMSlot<ElementType>;
      }
      getFirstChild(): ChildNode | null {
        const first = super.getFirstChild();
        return isHTMLElement(first) && isWrapper(first)
          ? first.firstChild
          : first;
      }
      insertChild(dom: Node): this {
        const first = super.getFirstChild();
        if (isHTMLElement(first) && isWrapper(first)) {
          first.appendChild(dom);
          return this;
        }
        return super.insertChild(dom);
      }
    };
    WrappedTextSlot = SlotClass;
    wrappedSlotClasses.set(Base, WrappedTextSlot);
  }
  return new WrappedTextSlot(slot.element, slot.before, slot.after);
}

/**
 * Put a `<del>` or `<ins>` around the text in the DOM of a TextNode, inside
 * its formatting elements: `<strong><del>text</del></strong>`, or
 * `<code><em><ins>text</ins></em></code>`. The elements the TextNode created
 * keep their tags, so bold stays a `<strong>` with its default style, and
 * the suggestion semantics are innermost, right around the text.
 *
 * The text is where the editor's DOM slot of the node says it is, which is
 * also where the reconciler writes it: the slot of the keyed element, or of
 * the element that slot starts with (the inner element of a code, highlight,
 * subscript or superscript TextNode). So only the text is wrapped: what
 * another extension renders around it, outside the slot's boundaries or
 * above the element its `$getDOMSlot` points to, is left alone.
 */
function $wrapText(
  node: LexicalNode,
  dom: HTMLElement,
  tagName: 'del' | 'ins',
  editor: LexicalEditor,
): void {
  let slot: TextDOMSlot = $getDOMSlot(node, dom, editor);
  let first = slot.getFirstChild();
  for (
    let depth = 0;
    depth < 4 && isHTMLElement(first) && !isWrapper(first);
    depth++
  ) {
    slot = $getDOMSlot(node, first, editor);
    first = slot.getFirstChild();
  }
  const wrapper = dom.ownerDocument.createElement(tagName);
  if (first === null || first.parentNode === null) {
    slot.insertChild(wrapper);
  } else {
    const parent = first.parentNode;
    parent.insertBefore(wrapper, first);
    // The text, and any text that follows it up to the slot's boundary
    for (
      let text: null | ChildNode = first;
      text !== null && text.nodeType === 3 && text !== slot.before;
      text = wrapper.nextSibling
    ) {
      wrapper.appendChild(text);
    }
  }
  if (wrappers === undefined) {
    wrappers = new WeakSet();
  }
  wrappers.add(wrapper);
}

function $decorateSuggestionLeaf(
  node: LexicalNode,
  dom: HTMLElement,
  editor: LexicalEditor,
): void {
  const ids = $getShownSuggestionIDs(node, editor);
  const kind = getRenderedKind(ids);
  const prevKind = dom.getAttribute(KIND_ATTRIBUTE);
  if (kind === null && prevKind === null) {
    return;
  }
  const dep = getPeerDependencyFromEditor<SuggestionMarkupExtensionType>(
    editor,
    SUGGESTION_MARKUP_NAME,
  );
  const describe = dep ? dep.output.describe.peek() : null;
  const details = dep ? dep.output.details.peek() : null;
  let description: null | string = null;
  let detailsID: null | string = null;
  if (kind !== null) {
    if (describe !== null) {
      const parts: string[] = [];
      for (const [partKind, partIDs] of [
        ['deletion', ids.deletion],
        ['insertion', ids.insertion],
      ] as const) {
        const part = partIDs.length > 0 ? describe(partKind, partIDs) : null;
        if (part) {
          parts.push(part);
        }
      }
      description = parts.length > 0 ? parts.join('; ') : null;
    }
    if (details !== null) {
      detailsID =
        details([
          ...ids.deletion,
          ...ids.insertion.filter(id => !ids.deletion.includes(id)),
        ]) || null;
    }
  }
  setOrRemoveAttribute(dom, KIND_ATTRIBUTE, kind);
  // On the <del> or <ins> itself, where there is one: it has the role that
  // the description and the details belong to
  const described = getWrapper(dom) || dom;
  if (described !== dom) {
    dom.removeAttribute('aria-description');
    dom.removeAttribute('aria-details');
  }
  setOrRemoveAttribute(described, 'aria-description', description);
  setOrRemoveAttribute(described, 'aria-details', detailsID);
  if (kind === 'deletion') {
    dom.setAttribute('spellcheck', 'false');
  } else if (
    prevKind === 'deletion' &&
    !($isTextNode(node) && node.hasFormat('code'))
  ) {
    dom.removeAttribute('spellcheck');
  }
}

/** The leaves that can carry a suggestion, other than line breaks */
function $isSuggestionLeaf(node: LexicalNode): node is LexicalNode {
  return !$isElementNode(node) && !$isLineBreakNode(node);
}

/**
 * The dependencies of {@link SuggestionMarkupExtension}: the two flavors,
 * and the rendering.
 *
 * @__NO_SIDE_EFFECTS__
 */
function createSuggestionMarkupDependencies(): AnyLexicalExtensionArgument[] {
  return [
    SuggestedInsertionExtension,
    SuggestedDeletionExtension,
    configExtension(DOMRenderExtension, {
      overrides: [
        domOverride([$isTextNode], {
          $createDOM: (node, $next, editor) => {
            const dom = $next();
            if (exportDepth > 0) {
              return dom;
            }
            const kind = getRenderedKind($getShownSuggestionIDs(node, editor));
            if (kind === null) {
              return dom;
            }
            $wrapText(node, dom, kind === 'deletion' ? 'del' : 'ins', editor);
            dom.setAttribute(KIND_ATTRIBUTE, kind);
            return dom;
          },
          // The export of a TextNode goes through its `$createDOM`
          $exportDOM: (_node, $next) => {
            exportDepth++;
            try {
              return $next();
            } finally {
              exportDepth--;
            }
          },
          // The text of a wrapped TextNode is in its <del> or <ins>
          $getDOMSlot: (_node, _dom, $next) => {
            const slot = $next();
            return exportDepth > 0 ? slot : createWrappedTextSlot(slot);
          },
          // Recreate the element when the kind it renders changes (a new
          // suggestion, a decision, or ids hidden by `isMarkIDShown`)
          $updateDOM: (nextNode, _prevNode, dom, $next, editor) => {
            const kind = getRenderedKind(
              $getShownSuggestionIDs(nextNode, editor),
            );
            if (kind !== dom.getAttribute(KIND_ATTRIBUTE) || $next()) {
              return true;
            }
            if (kind !== null && getWrapper(dom) === null) {
              // A format change replaced the inner element, text and all
              $wrapText(
                nextNode,
                dom,
                kind === 'deletion' ? 'del' : 'ins',
                editor,
              );
            }
            return false;
          },
        }),
        domOverride([$isSuggestionLeaf], {
          $decorateDOM: (node, _prevNode, dom, editor) =>
            $decorateSuggestionLeaf(node, dom, editor),
        }),
      ],
    }),
  ];
}

/**
 * Accessible rendering of suggestions, opt-in on top of
 * {@link SuggestedInsertionExtension} and {@link SuggestedDeletionExtension}
 * (it does not need {@link SuggestionExtension}, so a reader that only shows
 * suggestions can use it too).
 *
 * - In the editor, the text of a TextNode that is a pending deletion is
 *   rendered in a `<del>` and that of a pending insertion in an `<ins>`, so
 *   that assistive technology announces them. A leaf under both (a pending
 *   deletion of someone else's pending insertion) renders `<del>`. The
 *   element goes inside the elements the TextNode renders, right around the
 *   text: `<strong><del>text</del></strong>`, or
 *   `<code><em><ins>text</ins></em></code>`. Formatting keeps its own
 *   elements (`<strong>`, `<em>`, `<code>`, `<mark>`, `<sub>`, `<sup>`),
 *   their default styles and the theme classes. Ids that the flavor's
 *   `isMarkIDShown` hides are not rendered. HTML export
 *   (`$generateHtmlFromNodes`, the clipboard) is unchanged.
 * - Every leaf of a suggestion gets `data-lexical-suggestion="deletion"` or
 *   `"insertion"` on its own element as a hook for CSS, and
 *   `spellcheck="false"` when it is a pending deletion. The
 *   `aria-description` that `describe` gives and the `aria-details` that
 *   `details` gives go on the `<del>` or `<ins>` (on the leaf's own element
 *   for a leaf that is not text).
 * - {@link SELECT_NEXT_SUGGESTION_COMMAND} and
 *   {@link SELECT_PREVIOUS_SUGGESTION_COMMAND} move the selection between
 *   suggestions. With {@link $getSuggestionAtSelection} and
 *   {@link registerSuggestionAtSelectionListener}, announce the suggestion
 *   the caret enters through a live region of your own, such as the
 *   `announce` of `AriaLiveRegionExtension` from `@lexical/a11y`.
 *
 * Screen readers do not all announce `<del>` and `<ins>`. Cues that only
 * they read can be generated by CSS on the hooks: generated content is not
 * in the DOM text, so Lexical, the selection and copy ignore it.
 *
 * ```css
 * [data-lexical-suggestion]::before,
 * [data-lexical-suggestion]::after {
 *   clip-path: inset(100%);
 *   clip: rect(1px, 1px, 1px, 1px);
 *   height: 1px;
 *   overflow: hidden;
 *   position: absolute;
 *   white-space: nowrap;
 *   width: 1px;
 * }
 * [data-lexical-suggestion='deletion']::before {
 *   content: ' [suggested deletion start] ';
 * }
 * [data-lexical-suggestion='deletion']::after {
 *   content: ' [suggested deletion end] ';
 * }
 * [data-lexical-suggestion='insertion']::before {
 *   content: ' [suggested insertion start] ';
 * }
 * [data-lexical-suggestion='insertion']::after {
 *   content: ' [suggested insertion end] ';
 * }
 * ```
 *
 * In forced colors mode backgrounds are dropped, so keep the line-through
 * and the underline that tell the kinds apart without color:
 *
 * ```css
 * @media (forced-colors: active) {
 *   [data-lexical-suggestion='deletion'] {
 *     text-decoration: line-through;
 *   }
 *   [data-lexical-suggestion='insertion'] {
 *     text-decoration: underline;
 *   }
 * }
 * ```
 *
 * @experimental
 */
export const SuggestionMarkupExtension: SuggestionMarkupExtensionType =
  defineExtension<
    SuggestionMarkupConfig,
    typeof SUGGESTION_MARKUP_NAME,
    SuggestionMarkupOutput,
    void
  >({
    build: (_editor, config): SuggestionMarkupOutput => namedSignals(config),
    config: safeCast<SuggestionMarkupConfig>({
      describe: null,
      details: null,
    }),
    dependencies: createSuggestionMarkupDependencies(),
    name: SUGGESTION_MARKUP_NAME,
    register: (editor, _config, state) => {
      const {describe, details} = state.getOutput();
      const insertion = state.getDependency(SuggestedInsertionExtension);
      const deletion = state.getDependency(SuggestedDeletionExtension);
      return mergeRegister(
        registerMarkIDShownRerender(
          editor,
          computed(() => [describe.value, details.value]),
          () =>
            insertion.output.markIDNodeKeys.peek().size > 0 ||
            deletion.output.markIDNodeKeys.peek().size > 0,
        ),
        editor.registerCommand(
          SELECT_NEXT_SUGGESTION_COMMAND,
          () => $selectAdjacentSuggestion(false),
          COMMAND_PRIORITY_EDITOR,
        ),
        editor.registerCommand(
          SELECT_PREVIOUS_SUGGESTION_COMMAND,
          () => $selectAdjacentSuggestion(true),
          COMMAND_PRIORITY_EDITOR,
        ),
      );
    },
  });

/** A leaf with its shown suggestion ids and its place in a layout */
interface LayoutLeaf {
  node: LexicalNode;
  /** The key of the block that holds it */
  block: NodeKey;
  start: number;
  end: number;
  deletion: readonly string[];
  insertion: readonly string[];
}

/**
 * The leaves of a subtree in document order, each at an offset: a TextNode
 * takes its size, any other leaf one, and a block boundary one (so that the
 * end of a block and the start of the next one differ).
 */
interface Layout {
  leaves: LayoutLeaf[];
  /** The start of each leaf, by key */
  leafOffsets: Map<NodeKey, number>;
  /** The offset of each child index of each element, and of its end */
  elementOffsets: Map<NodeKey, number[]>;
}

function $layoutSuggestions(
  editor: LexicalEditor,
  scope: ElementNode,
  // Of the children of `scope`, only those from `first` to `last`
  first: null | LexicalNode = null,
  last: null | LexicalNode = null,
): Layout {
  const layout: Layout = {
    elementOffsets: new Map(),
    leafOffsets: new Map(),
    leaves: [],
  };
  let offset = 0;
  const $walk = (element: ElementNode, block: NodeKey) => {
    const offsets: number[] = [];
    const isScope = element === scope;
    const start = isScope && first !== null ? first : element.getFirstChild();
    if (isScope && first !== null) {
      // The children before `first` are not laid out: no point is in them
      offsets.length = first.getIndexWithinParent();
      offsets.fill(offset);
    }
    for (
      let child: null | LexicalNode = start;
      child !== null;
      child =
        isScope && last !== null && child.is(last)
          ? null
          : child.getNextSibling()
    ) {
      offsets.push(offset);
      if ($isElementNode(child)) {
        if (child.isInline()) {
          $walk(child, block);
        } else {
          offset++;
          $walk(child, child.getKey());
          offset++;
        }
        continue;
      }
      const size = $isTextNode(child) ? child.getTextContentSize() : 1;
      const ids = $getShownSuggestionIDs(child, editor);
      layout.leafOffsets.set(child.getKey(), offset);
      layout.leaves.push({
        block,
        deletion: ids.deletion,
        end: offset + size,
        insertion: ids.insertion,
        node: child,
        start: offset,
      });
      offset += size;
    }
    offsets.push(offset);
    layout.elementOffsets.set(element.getKey(), offsets);
  };
  $walk(scope, scope.getKey());
  return layout;
}

function getPointOffset(layout: Layout, point: PointType): null | number {
  if (point.type === 'text') {
    const start = layout.leafOffsets.get(point.key);
    return start === undefined ? null : start + point.offset;
  }
  const offsets = layout.elementOffsets.get(point.key);
  return offsets === undefined
    ? null
    : offsets[Math.min(point.offset, offsets.length - 1)];
}

/** A contiguous run of the leaves of one suggestion, within one block */
interface SuggestionRun {
  id: string;
  start: number;
  end: number;
  leaves: LayoutLeaf[];
}

/** The runs of every suggestion, by start (the longer first on a tie). */
function collectRuns(leaves: readonly LayoutLeaf[]): SuggestionRun[] {
  const runs: SuggestionRun[] = [];
  let open = new Map<string, SuggestionRun>();
  let block: null | NodeKey = null;
  for (const leaf of leaves) {
    const ids = [
      ...leaf.deletion,
      ...leaf.insertion.filter(id => !leaf.deletion.includes(id)),
    ];
    if (ids.length === 0 && leaf.start === leaf.end) {
      // An empty TextNode does not end a run
      continue;
    }
    if (leaf.block !== block) {
      block = leaf.block;
      open = new Map();
    }
    const next = new Map<string, SuggestionRun>();
    for (const id of ids) {
      let run = open.get(id);
      if (run === undefined) {
        run = {end: leaf.end, id, leaves: [], start: leaf.start};
        runs.push(run);
      }
      run.leaves.push(leaf);
      run.end = leaf.end;
      next.set(id, run);
    }
    open = next;
  }
  return runs.sort((a, b) => a.start - b.start || b.end - a.end);
}

function getSuggestionInfo(run: SuggestionRun): SuggestionInfo {
  let text = '';
  let deletedText = '';
  let insertedText = '';
  let isDeletion = false;
  let isInsertion = false;
  for (const leaf of run.leaves) {
    const content = leaf.node.getTextContent();
    text += content;
    if (leaf.deletion.includes(run.id)) {
      isDeletion = true;
      deletedText += content;
    }
    if (leaf.insertion.includes(run.id)) {
      isInsertion = true;
      insertedText += content;
    }
  }
  const kinds: SuggestionKind[] = [];
  if (isDeletion) {
    kinds.push('deletion');
  }
  if (isInsertion) {
    kinds.push('insertion');
  }
  return {deletedText, id: run.id, insertedText, kinds, text};
}

function getSuggestionAtSelection(
  runs: readonly SuggestionRun[],
): SuggestionAtSelection {
  const suggestions = runs.map(getSuggestionInfo);
  const leaves = Array.from(new Set(runs.flatMap(run => run.leaves))).sort(
    (a, b) => a.start - b.start,
  );
  const kinds = (['deletion', 'insertion'] as const).filter(kind =>
    suggestions.some(suggestion => suggestion.kinds.includes(kind)),
  );
  return {
    // A suggestion with several runs (in two blocks, or around other text)
    // is listed once
    ids: Array.from(new Set(suggestions.map(suggestion => suggestion.id))),
    kinds,
    suggestions,
    text: leaves.map(leaf => leaf.node.getTextContent()).join(''),
  };
}

/**
 * The pending suggestions at or around the selection: those whose run of
 * leaves holds or touches a caret (both, at the boundary of two), or
 * overlaps a range. A range that is exactly the run of one or more
 * suggestions (as {@link SELECT_NEXT_SUGGESTION_COMMAND} selects it) gives
 * only those. Ids hidden by the flavor's `isMarkIDShown` are left out. A
 * replacement (its pending deletion followed by its pending insertion) is
 * one suggestion with both kinds.
 *
 * @returns The suggestions, or `null` when there is none or the selection is
 * not a range
 *
 * @experimental
 */
export function $getSuggestionAtSelection(): null | SuggestionAtSelection {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return null;
  }
  const anchorBlock = $getBlock(selection.anchor.getNode());
  let layout: Layout;
  if (
    anchorBlock !== null &&
    anchorBlock.is($getBlock(selection.focus.getNode()))
  ) {
    layout = $layoutSuggestions($getEditor(), anchorBlock);
  } else {
    // Across blocks: the children of the root from the one that holds one
    // end of the selection to the one that holds the other, not the whole
    // document
    const root = $getRoot();
    const tops = [selection.anchor, selection.focus].map(point => {
      const node = point.getNode();
      return node.is(root)
        ? root.getChildAtIndex(
            Math.min(point.offset, root.getChildrenSize() - 1),
          )
        : node.getTopLevelElement();
    });
    const [first, last] =
      tops[0] !== null &&
      tops[1] !== null &&
      tops[0].getIndexWithinParent() > tops[1].getIndexWithinParent()
        ? [tops[1], tops[0]]
        : tops;
    layout = $layoutSuggestions($getEditor(), root, first, last);
  }
  const anchor = getPointOffset(layout, selection.anchor);
  const focus = getPointOffset(layout, selection.focus);
  if (anchor === null || focus === null) {
    return null;
  }
  const start = Math.min(anchor, focus);
  const end = Math.max(anchor, focus);
  const runs = collectRuns(layout.leaves);
  let found: SuggestionRun[];
  if (start === end) {
    found = runs.filter(run => run.start <= start && start <= run.end);
  } else {
    found = runs.filter(run => run.start === start && run.end === end);
    if (found.length === 0) {
      found = runs.filter(run => run.start < end && run.end > start);
    }
  }
  return found.length > 0 ? getSuggestionAtSelection(found) : null;
}

/** The point before (`after` false) or after a leaf */
function $setPointAtLeaf(
  point: PointType,
  node: LexicalNode,
  after: boolean,
): void {
  if ($isTextNode(node)) {
    point.set(node.getKey(), after ? node.getTextContentSize() : 0, 'text');
  } else {
    point.set(
      node.getParentOrThrow().getKey(),
      node.getIndexWithinParent() + (after ? 1 : 0),
      'element',
    );
  }
}

/**
 * Select the next suggestion in document order (or the previous one, when
 * `isBackward`): the whole run of its leaves, a replacement's deleted and
 * inserted text together. Suggestions whose runs cover the same leaves are
 * one stop. From a caret inside a suggestion, the next one is the first that
 * starts after the caret and the previous one is the suggestion itself.
 * From a range that is not a stop, the next one is the first that starts
 * at or after its start and the previous one the last that starts before
 * its end, so a range that encloses suggestions reaches them both ways.
 * Without a selection it selects the first (or the last) suggestion. Ids
 * hidden by the flavor's `isMarkIDShown` are skipped. This is what
 * {@link SELECT_NEXT_SUGGESTION_COMMAND} and
 * {@link SELECT_PREVIOUS_SUGGESTION_COMMAND} do.
 *
 * @param isBackward - Select the previous suggestion instead
 * @returns `false` when there is no suggestion in that direction
 *
 * @experimental
 */
export function $selectAdjacentSuggestion(isBackward: boolean): boolean {
  const layout = $layoutSuggestions($getEditor(), $getRoot());
  const stops: SuggestionRun[] = [];
  for (const run of collectRuns(layout.leaves)) {
    const last = stops[stops.length - 1];
    if (!last || last.start !== run.start || last.end !== run.end) {
      stops.push(run);
    }
  }
  if (stops.length === 0) {
    return false;
  }
  const selection = $getSelection();
  let start: null | number = null;
  let end: null | number = null;
  if ($isRangeSelection(selection)) {
    const anchor = getPointOffset(layout, selection.anchor);
    const focus = getPointOffset(layout, selection.focus);
    if (anchor !== null && focus !== null) {
      start = Math.min(anchor, focus);
      end = Math.max(anchor, focus);
    }
  }
  let target: undefined | SuggestionRun;
  if (start === null || end === null) {
    target = stops[isBackward ? stops.length - 1 : 0];
  } else {
    const index = stops.findIndex(
      stop => stop.start === start && stop.end === end,
    );
    if (index >= 0) {
      target = stops[index + (isBackward ? -1 : 1)];
    } else if (isBackward) {
      // The last one that starts before the end of the selection: from a
      // caret that is the suggestion it is in, from a range that encloses
      // suggestions the last of them
      const limit = end;
      for (const stop of stops) {
        if (stop.start < limit) {
          target = stop;
        }
      }
    } else {
      target = stops.find(stop => stop.start >= start);
    }
  }
  if (target === undefined) {
    return false;
  }
  const range = $createRangeSelection();
  $setPointAtLeaf(range.anchor, target.leaves[0].node, false);
  $setPointAtLeaf(
    range.focus,
    target.leaves[target.leaves.length - 1].node,
    true,
  );
  $setSelection(range);
  return true;
}

function getSuggestionAtSelectionKey(
  suggestion: null | SuggestionAtSelection,
): string {
  return suggestion === null
    ? ''
    : suggestion.suggestions
        .map(({id, kinds}) => `${id}:${kinds.join(',')}`)
        .join(' ');
}

/**
 * Call `listener` after an update when the suggestions at the selection
 * ({@link $getSuggestionAtSelection}) differ from those after the previous
 * update: other ids or other kinds, or none (`null`). Typing inside a
 * suggestion does not call it. Announce the change through a live region
 * (the `announce` of `AriaLiveRegionExtension` from `@lexical/a11y`, or
 * your own), with the author and status from your store.
 *
 * Works without {@link SuggestionMarkupExtension}; reads only the block of
 * the caret.
 *
 * @param editor - The editor
 * @param listener - Called with the new and the previous suggestions
 * @returns A function that unregisters the listener
 *
 * @experimental
 */
export function registerSuggestionAtSelectionListener(
  editor: LexicalEditor,
  listener: SuggestionAtSelectionListener,
): () => void {
  let previous = editor
    .getEditorState()
    .read($getSuggestionAtSelection, {editor});
  let previousKey = getSuggestionAtSelectionKey(previous);
  return editor.registerUpdateListener(({editorState}) => {
    const current = editorState.read($getSuggestionAtSelection, {editor});
    const key = getSuggestionAtSelectionKey(current);
    if (key !== previousKey) {
      const prev = previous;
      previous = current;
      previousKey = key;
      listener(current, prev);
    }
  });
}
