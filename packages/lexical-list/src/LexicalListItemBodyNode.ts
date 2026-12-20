/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$isBlockLevel} from '@lexical/html';
import {
  $create,
  $createParagraphNode,
  $getDocument,
  $getEditor,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $isTextNode,
  addClassNamesToElement,
  type DOMExportOutput,
  type EditorConfig,
  ElementNode,
  INTERNAL_isInlineContent,
  type LexicalNode,
  type SerializedElementNode,
  type SerializedPartial,
} from 'lexical';

import {$isListItemNode, type ListItemNode} from './LexicalListItemNode';
import {$isListNode} from './LexicalListNode';

/**
 * The serialized form of a {@link ListItemBodyNode}: an element of type
 * `'listitem-body'` whose `children` are blocks.
 *
 * @experimental
 */
export type SerializedListItemBodyNode = SerializedElementNode;

/**
 * Keeps a {@link ListItemBodyNode} where it belongs. Outside a list item (a
 * paste, or code that moved it) it unwraps itself: under a root or a shadow
 * root (or in a list, whose own normalization makes an item of what it holds
 * that is not one), its blocks take its place; in
 * anything else (a paragraph its item's content was merged into), its
 * blocks go after that node, where blocks can be. An empty one is removed:
 * the item it was in holds its text alone. A transform runs on local edits
 * only, so a body that collaborators leave empty or outside an item at the
 * same time stays until an edit there.
 */
function $normalizeListItemBody(node: ListItemBodyNode): void {
  const parent = node.getParent();
  if (parent === null) {
    return;
  }
  if (!$isListItemNode(parent)) {
    if ($isRootOrShadowRoot(parent) || $isListNode(parent)) {
      for (const child of node.getChildren()) {
        node.insertBefore(child);
      }
    } else {
      let at: LexicalNode = parent;
      for (const child of node.getChildren()) {
        at.insertAfter(child, false);
        at = child;
      }
    }
    node.remove();
    return;
  }
  if (node.isEmpty()) {
    node.remove();
  }
}

// The serialized shape this node exports; the runtime implementation is the
// schema-driven LexicalNode.exportJSON.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface ListItemBodyNode {
  exportJSON(compact?: false): SerializedListItemBodyNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedListItemBodyNode>;
}

/**
 * The blocks a list item holds after its own text: a table, a code block, a
 * quote, a heading, more paragraphs. Its JSON type is `'listitem-body'`.
 *
 * A {@link ListItemNode} holds inline content, a nested list (in an item of
 * its own, the shape indent builds), or a body, which its class declares
 * (`children: ['inline', ListNode, ListItemBodyNode]`). The body itself
 * declares that it holds blocks (`children: 'block'`) and is always a shadow
 * root, as a table cell and `QuoteContainerNode` are, so the rule that
 * blocks sit only under a root or a shadow root holds, and code that reads
 * the declarations (`NodeStructureExtension`, `BlockIdExtension`,
 * `@lexical/y`'s storage) needs no special case for it.
 *
 * Where the editor registers this class ({@link ListExtension} does), a
 * block in a list item goes into the item's body instead of splitting the
 * list: what `NodeStructureExtension` does with a block it finds there, what
 * inserting a table into an item does, and what the HTML, Markdown and mdast
 * importers build from an item that holds blocks.
 *
 * It renders as a `<div>` inside the item's `<li>` (theme class
 * `list.listitemBody`), so the item's blocks are part of the item for
 * assistive technology. Exported HTML leaves the `<div>` out:
 * `<li>text<table>…</table></li>`.
 *
 * Editing follows from being a shadow root: Enter splits the block the caret
 * is in. At the boundary with the item's text no text moves: Backspace at
 * the start of its first block moves the caret to the end of the item's text
 * (see {@link ListItemBodyNode.collapseAtStart}), and Delete at the end of the
 * item's text moves it to the body's start.
 *
 * @experimental
 * @noInheritDoc
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class ListItemBodyNode extends ElementNode {
  /** @internal */
  $config() {
    return this.config('listitem-body', {
      $transform: $normalizeListItemBody,
      children: 'block',
      extends: ElementNode,
    });
  }

  /** Always `true`: a list item's body holds blocks. */
  isShadowRoot(): true {
    return true;
  }

  createDOM(config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('div');
    const list = config.theme.list;
    if (list && list.listitemBody) {
      addClassNamesToElement(element, list.listitemBody);
    }
    return element;
  }

  updateDOM(): false {
    return false;
  }

  /**
   * Exports the body's blocks into the item's `<li>` without a wrapper, as
   * HTML nests a block in a list item (`<li>text<table>…</table></li>`).
   */
  exportDOM(): DOMExportOutput {
    return {element: $getDocument().createDocumentFragment()};
  }

  /**
   * Backspace at the start of the body's first block moves the caret to the
   * end of the item's text, as Backspace at the start of a table cell stays
   * in the cell: no text moves between the item's line and its body. Joining
   * the block's text to the item's would move it across containers, and a
   * collaborator's concurrent typing in it would be lost. An empty first
   * paragraph, which holds no text, is removed (and an emptied body with it).
   * In an item with no text (nothing but its body), the body's first block is
   * the item's first line,
   * and Backspace there does what it does at the start of any item
   * ({@link ListItemNode.collapseAtStart}).
   */
  collapseAtStart(): boolean {
    const item = this.getParent();
    const first = this.getFirstChild();
    if (!$isListItemNode(item) || first === null) {
      return false;
    }
    if (
      this.getPreviousSibling() === null &&
      item.getChildren().every(child => child instanceof ListItemBodyNode)
    ) {
      // The item has no text: the body's first block is its first line, and
      // Backspace at its start does what it does at the start of any item.
      const selection = $getSelection();
      return $isRangeSelection(selection) && item.collapseAtStart(selection);
    }
    if ($isParagraphNode(first) && first.isEmpty()) {
      first.remove();
      if (this.isEmpty()) {
        this.remove();
      }
    }
    $selectEndOfItemText(item, this);
    return true;
  }

  /**
   * Forward Delete at the end of the item's text, before this body: the
   * caret moves to the start of the body, as forward Delete at the end of a
   * table cell's text does not join the next cell: no text moves between the
   * item's line and its body.
   *
   * @internal
   */
  collapseAtEndOfItemText(): true {
    this.selectStart();
    return true;
  }

  /**
   * The body's text, after a line break when the item's own text comes
   * right before it, as a selection across them reads (`RangeSelection`'s
   * `getTextContent`): the body's first block is a line of its own. On the
   * body rather than the item, so that only an item's body has text content
   * of its own and list items keep `ElementNode`'s.
   */
  getTextContent(): string {
    const text = super.getTextContent();
    return this.$followsText() ? '\n' + text : text;
  }

  getTextContentSize(): number {
    return super.getTextContentSize() + (this.$followsText() ? 1 : 0);
  }

  private $followsText(): boolean {
    const previous = this.getPreviousSibling();
    return previous !== null && previous.isInline();
  }

  /**
   * A body is not left empty: a deletion that removes all it holds removes
   * it too (and its transform removes one left empty otherwise).
   */
  canBeEmpty(): false {
    return false;
  }
}

/**
 * Creates an empty {@link ListItemBodyNode}. Append blocks to it and put it in
 * a list item, after the item's text.
 *
 * @experimental
 */
export function $createListItemBodyNode(): ListItemBodyNode {
  return $create(ListItemBodyNode);
}

/** @experimental */
export function $isListItemBodyNode(
  node: LexicalNode | null | undefined,
): node is ListItemBodyNode {
  return node instanceof ListItemBodyNode;
}

/**
 * Selects the end of the text `item` holds before `body`, or the item's start
 * when it holds no text before it. After a text node the caret goes to its
 * end; after a line break or an inline decorator, which a point cannot be
 * in, it is an element point on the item, before the body, so that it does
 * not move on into the body.
 */
function $selectEndOfItemText(
  item: ListItemNode,
  body: ListItemBodyNode,
): void {
  const children = item.getChildren();
  let index = body.isAttached() ? body.getIndexWithinParent() : -1;
  if (index === -1) {
    // The body was removed: the end of the item's leading inline content.
    index = children.findIndex(child => !child.isInline());
    if (index === -1) {
      index = children.length;
    }
  }
  const prev = index > 0 ? children[index - 1] : null;
  if ($isTextNode(prev)) {
    prev.selectEnd();
  } else if ($isElementNode(prev) && prev.isInline()) {
    prev.selectEnd();
  } else {
    item.select(index, index);
  }
}

/**
 * Splits the children of a list item into its inline content and the blocks
 * its bodies hold: what code that turns an item into something else (a
 * paragraph, a heading) uses, since that cannot hold the body. The blocks
 * then go after the new node. The bodies stay in the item, emptied by that
 * move, and go with it: removing a body that still held its blocks would
 * move a selection in them out to the item's text.
 *
 * @internal
 */
export function $takeListItemBodies(children: readonly LexicalNode[]): {
  readonly blocks: LexicalNode[];
  readonly content: LexicalNode[];
} {
  const blocks: LexicalNode[] = [];
  const content: LexicalNode[] = [];
  for (const child of children) {
    if ($isListItemBodyNode(child)) {
      blocks.push(...child.getChildren());
    } else {
      content.push(child);
    }
  }
  return {blocks, content};
}

/**
 * Whether `node` is a block an item can take as its own text: a paragraph,
 * or an element whose children are all inline content (a heading, a quote,
 * a code block), which flattening unwraps without dropping any of it.
 *
 * @internal
 */
export function $isFlattenableListItemBlock(node: LexicalNode): boolean {
  return (
    $isParagraphNode(node) ||
    ($isElementNode(node) &&
      !node.isShadowRoot() &&
      node.getChildren().every(child => INTERNAL_isInlineContent(child)))
  );
}

/**
 * Where the editor registers {@link ListItemBodyNode} (the list extension
 * does), the children of an imported `<li>` that holds blocks: its text, then
 * a body with its blocks. The item's text is the inline content and plain
 * paragraphs up to the first other block, with the first block itself when
 * nothing comes before it and it can be flattened (`<li><h2>Title</h2></li>`
 * is an item whose text is "Title", as before); from the first other block
 * on, every block, paragraphs included, goes into the body, and each run of
 * inline content into a paragraph there. A nested list stays in the item
 * (the list importer gives it an item of its own). So `<li><p>text</p></li>`
 * is still the item's text, and `<li>text<table>…</table></li>` keeps the
 * table in the item. `$flatten` makes the item's text of what comes before
 * the body. Returns null when the item needs no body, or the editor has no
 * body class: the children are then flattened as before.
 *
 * @internal
 */
export function $splitListItemBody(
  children: LexicalNode[],
  $flatten: (head: LexicalNode[]) => LexicalNode[],
): LexicalNode[] | null {
  if (!$getEditor().hasNode(ListItemBodyNode)) {
    return null;
  }
  let start = -1;
  let hasText = false;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if ($isListNode(child)) {
      continue;
    }
    if (!$isBlockLevel(child) || $isParagraphNode(child)) {
      hasText = true;
      continue;
    }
    if (!hasText && $isFlattenableListItemBlock(child)) {
      hasText = true;
      continue;
    }
    start = i;
    break;
  }
  if (start === -1) {
    return null;
  }
  const body = $createListItemBodyNode();
  const lists: LexicalNode[] = [];
  const blocks: LexicalNode[] = [];
  let run: LexicalNode[] = [];
  const flush = () => {
    if (run.length > 0) {
      blocks.push($createParagraphNode().splice(0, 0, run));
      run = [];
    }
  };
  for (const child of children.slice(start)) {
    if ($isListNode(child)) {
      lists.push(child);
    } else if ($isBlockLevel(child)) {
      flush();
      blocks.push(child);
    } else {
      run.push(child);
    }
  }
  flush();
  body.splice(0, 0, blocks);
  return [...$flatten(children.slice(0, start)), body, ...lists];
}
