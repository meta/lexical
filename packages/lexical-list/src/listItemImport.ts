/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createParagraphNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isTextNode,
  ArtificialNode__DO_NOT_USE,
  INTERNAL_isInlineContent,
  type LexicalNode,
} from 'lexical';

import {$isBlockListItemNode} from './blockListItem';
import {$isListItemNode, type ListItemNode} from './LexicalListItemNode';
import {$isListNode, type ListNode} from './LexicalListNode';
import {$isNestedListNode} from './utils';

/*
 * What the HTML importers (the DOMImportExtension rules, the legacy
 * `importDOM` conversions and the Word paste overlay) share to build list
 * items, for both shapes of item: a `ListItemNode` that holds its text
 * directly and a `BlockListItemNode` (`ListItemBlocksExtension`) that holds
 * a head paragraph and blocks.
 */

function $isBlock(node: LexicalNode): boolean {
  return !INTERNAL_isInlineContent(node);
}

/**
 * Whether an inline node shows nothing of its own between blocks: a line
 * break, or text that is only whitespace (the indentation of pretty-printed
 * HTML, the `&nbsp;` a word processor ends a paragraph with).
 */
function $isBlankInline(node: LexicalNode): boolean {
  return (
    $isLineBreakNode(node) ||
    ($isTextNode(node) && node.getTextContent().trim() === '')
  );
}

/**
 * The children of an imported list item that holds blocks
 * (`BlockListItemNode`), from what its element's children imported as:
 *
 * - each run of inline content becomes a paragraph, unless it shows nothing
 *   (only whitespace or line breaks, as between the blocks of
 *   pretty-printed HTML or after a word processor's last paragraph);
 * - blocks (paragraphs, headings, tables, quotes, code, block decorators)
 *   are kept as they are, and so are nested lists, which
 *   {@link $normalizeImportedListItems} lifts into items of their own;
 * - the first child is the head: when it is not a paragraph (`<li><h2>T</h2>
 *   </li>`), an empty head is put before it, so the block is kept whole
 *   rather than turned into the item's text;
 * - the item owns the fields of its line: the head's alignment and direction
 *   move to the item when it has none of its own (word processors put the
 *   alignment on the `<p>` in the `<li>`), and the head keeps no indent.
 */
export function $importBlockListItemChildren(
  item: ListItemNode,
  children: readonly LexicalNode[],
): LexicalNode[] {
  const out: LexicalNode[] = [];
  let run: LexicalNode[] = [];
  const flush = () => {
    if (run.length > 0 && !run.every($isBlankInline)) {
      out.push($createParagraphNode().splice(0, 0, run));
    }
    run = [];
  };
  for (const child of children) {
    if (child instanceof ArtificialNode__DO_NOT_USE) {
      // The legacy importer's wrapper for a run of inline content (a `<div>`
      // of text between two `<li>`s), unwrapped once the import is done: its
      // content is inline content of the item.
      for (const inline of child.getChildren()) {
        run.push(inline);
      }
    } else if ($isBlock(child)) {
      flush();
      out.push(child);
    } else {
      run.push(child);
    }
  }
  flush();
  const first = out.length > 0 ? out[0] : null;
  if ($isParagraphNode(first)) {
    const format = first.getFormatType();
    if (format) {
      if (!item.getFormatType()) {
        item.setFormat(format);
      }
      first.setFormat('');
    }
    const direction = first.getDirection();
    if (direction !== null) {
      if (item.getDirection() === null) {
        item.setDirection(direction);
      }
      first.setDirection(null);
    }
    if (first.getIndent() !== 0) {
      first.setIndent(0);
    }
  } else if (!$isListNode(first)) {
    out.unshift($createParagraphNode());
  }
  return out;
}

/**
 * Puts inline content (a Word list paragraph's, text between two `<li>`s)
 * in an imported list item: directly in a `ListItemNode`, in its head in a
 * `BlockListItemNode`.
 */
export function $appendImportedListItemText<T extends ListItemNode>(
  item: T,
  inlines: LexicalNode[],
): T {
  if ($isBlockListItemNode(item)) {
    item.splice(0, 0, $importBlockListItemChildren(item, inlines));
  } else {
    item.splice(item.getChildrenSize(), 0, inlines);
  }
  return item;
}

/**
 * A new item for the content an imported item holds after a nested list,
 * which keeps that item's checked state, alignment and direction.
 */
function $createContinuationItem(
  item: ListItemNode,
  listNode: ListNode,
): ListItemNode {
  const next = listNode.createListItemNode();
  // The field, not getChecked(), which reads the type of the item's list: the
  // item is not in one yet.
  next.setChecked(item.getLatest().__checked);
  next.setFormat(item.getFormatType());
  next.setDirection(item.getDirection());
  return next;
}

/**
 * The items of an imported list, from what its element's children imported
 * as, in Lexical's nested list shape: a nested list is all the item that
 * holds it holds (the item indent builds).
 *
 * - An item that holds a nested list next to other content is split, in
 *   order: the content before the first nested list stays in the item, each
 *   nested list goes in an item of its own, and the content after a nested
 *   list goes in a new item after it (`<li>a<ul><li>b</li></ul><h2>H</h2>
 *   </li>` reads as `a`, the nested list, then an item holding `H`), so the
 *   order of the HTML is kept. The new item keeps the checked state,
 *   alignment and direction of the item; an item that holds blocks gets an
 *   empty head when its content does not start with a paragraph.
 * - Anything else (text, a stray block) goes in a new item, of the type the
 *   list makes (`ListNode.createListItemNode()`).
 */
export function $normalizeImportedListItems(
  children: readonly LexicalNode[],
  listNode: ListNode,
): ListItemNode[] {
  const out: ListItemNode[] = [];
  for (const child of children) {
    if (!$isListItemNode(child)) {
      const item = listNode.createListItemNode();
      // An item without blocks appends it as it always did: a paragraph is
      // unwrapped into its text (ListItemNode.append).
      out.push(
        $isBlockListItemNode(item)
          ? $appendImportedListItemText(item, [child])
          : item.append(child),
      );
      continue;
    }
    const nested = child.getChildren();
    if (nested.length <= 1 || !nested.some($isListNode)) {
      out.push(child);
      continue;
    }
    let current: ListItemNode | null = null;
    if (nested.every($isListNode)) {
      // An item that holds only nested lists keeps its own (empty) item
      // before them, as before.
      out.push(child);
    }
    for (const node of nested) {
      if ($isListNode(node)) {
        out.push(listNode.createListItemNode().append(node));
        current = null;
      } else if (current === null) {
        if (out.length === 0 || !out.includes(child)) {
          current = child;
        } else {
          current = $createContinuationItem(child, listNode);
          current.append(node);
        }
        out.push(current);
      } else if (current !== child) {
        current.append(node);
      }
    }
    for (const item of out) {
      if (
        item !== child &&
        $isBlockListItemNode(item) &&
        !$isListNode(item.getFirstChild()) &&
        !$isParagraphNode(item.getFirstChild())
      ) {
        item.splice(0, 0, [$createParagraphNode()]);
      }
    }
  }
  return out;
}

/**
 * Whether a list item that holds blocks is the rest of the item before a
 * nested list: what the HTML and Markdown importers make of the content an
 * item holds after its nested list (`<li>a<ul>…</ul><h2>H</h2></li>`, or a
 * Markdown block indented under an item after its sublist), since a nested
 * list is all the item that holds it holds. That is an item whose head is
 * empty and which holds blocks after it, right after an item that only wraps
 * a nested list, itself after an item with the same checked state.
 *
 * The exporters write such an item back where it came from, after the nested
 * list inside the item before it (HTML, Markdown and mdast), so that what
 * they write reads back the same.
 *
 * @experimental
 */
export function $isListItemContinuation(item: ListItemNode): boolean {
  if (!$isBlockListItemNode(item)) {
    return false;
  }
  const head = item.getFirstChild();
  if (
    !$isParagraphNode(head) ||
    !head.isEmpty() ||
    head.getNextSibling() === null
  ) {
    return false;
  }
  const wrapper = item.getPreviousSibling();
  if (!$isListItemNode(wrapper) || !$isNestedListNode(wrapper)) {
    return false;
  }
  const previous = wrapper.getPreviousSibling();
  return (
    $isListItemNode(previous) &&
    !$isNestedListNode(previous) &&
    previous.getChecked() === item.getChecked()
  );
}

/**
 * The check state an `<li>` carries: its own `aria-checked`, or that of the
 * checkbox control it starts with (`<span role="checkbox">`, how a list item
 * that holds blocks exports its checkbox). Undefined when it carries none.
 */
export function getListItemCheckedFromDOM(li: Element): boolean | undefined {
  let ariaChecked = li.getAttribute('aria-checked');
  if (ariaChecked === null) {
    const control = li.firstElementChild;
    if (control !== null && control.getAttribute('role') === 'checkbox') {
      ariaChecked = control.getAttribute('aria-checked');
    }
  }
  return ariaChecked === 'true'
    ? true
    : ariaChecked === 'false'
      ? false
      : undefined;
}
