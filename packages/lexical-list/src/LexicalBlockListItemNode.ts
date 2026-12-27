/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createParagraphNode,
  $getDocument,
  $isParagraphNode,
  addClassNamesToElement,
  type DOMExportOutput,
  type EditorConfig,
  type ElementDOMSlot,
  INTERNAL_isInlineContent,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
  type RangeSelection,
} from 'lexical';

import {
  $collapseBlockListItemAtStart,
  $normalizeBlockListItem,
  $replaceBlockListItem,
  $splitBlockListItem,
  CHECKBOX_CONTROL_ATTRIBUTE,
  getCheckboxControl,
} from './blockListItem';
import {$isListItemNode, ListItemNode} from './LexicalListItemNode';
import {ListNode} from './LexicalListNode';
import {$isListItemContinuation} from './listItemImport';

/**
 * A list item that holds blocks: its first child is a paragraph, its head,
 * which holds the item's text, and any blocks after it (more paragraphs, a
 * table, a code block, a quote) are part of the item too:
 * `li > paragraph block*`. A list item that only nests a list (the item
 * indent builds) holds that list alone, with no head.
 *
 * Its JSON type is `'listitem'`, like the {@link ListItemNode} it replaces:
 * an editor registers it with {@link ListItemBlocksExtension}, which makes
 * every list item of that editor one (`$createListItemNode()` builds one,
 * and `$isListItemNode` is true of it). An item saved without blocks (its
 * text as its children) loads with that text in its head, so JSON written
 * before the extension was registered still loads.
 *
 * The class declares what it holds (`children: 'block'`, and its head with
 * `head: {klass: ParagraphNode}`) and is always a shadow root, as a table
 * cell and `QuoteContainerNode` are, so code that reads declarations
 * (`NodeStructureExtension`, `BlockIdExtension`, `@lexical/y`'s storage)
 * handles it without a special case. The head stands for the item: list
 * commands (Enter, Backspace at its start, Tab, the list type and check
 * list commands) treat it as the item's line, and the item owns what the
 * line would otherwise carry (alignment, direction, text format and style):
 * those set on the head are moved to the item.
 *
 * Exported HTML leaves a lone head out (`<li>text</li>`) and writes an item
 * with blocks as `<li><p>text</p><table>…</table></li>`.
 *
 * @experimental
 * @noInheritDoc
 */
export class BlockListItemNode extends ListItemNode {
  /** @internal */
  $config() {
    return this.config('listitem', {
      $transform: $normalizeBlockListItem,
      children: 'block',
      extends: ListItemNode,
      head: {klass: ParagraphNode, unlessOnly: [ListNode]},
    });
  }

  /** Always `true`: an item holds blocks. */
  isShadowRoot(): boolean {
    return true;
  }

  /**
   * As {@link ListItemNode.updateListItemDOM}, except that the checkbox of an
   * item with one (in a check list, or a task item) is a control of its own,
   * a `<span role="checkbox">` before the item's content (theme class
   * `list.listitemCheckbox`), rather than the `<li>` itself: the item keeps
   * the semantics of a list item for assistive technology, and so do the
   * blocks it holds (a table in a check item is still a table).
   */
  updateListItemDOM(
    prevNode: ListItemNode | null,
    dom: HTMLLIElement,
    config: EditorConfig,
  ): void {
    super.updateListItemDOM(prevNode, dom, config);
    const checked = dom.getAttribute('aria-checked');
    let control = getCheckboxControl(dom);
    if (checked === null) {
      if (control !== null) {
        control.remove();
      }
      return;
    }
    dom.removeAttribute('role');
    dom.removeAttribute('tabIndex');
    dom.removeAttribute('aria-checked');
    if (control === null) {
      control = $getDocument().createElement('span');
      control.setAttribute(CHECKBOX_CONTROL_ATTRIBUTE, 'true');
      control.setAttribute('role', 'checkbox');
      control.setAttribute('tabIndex', '-1');
      control.contentEditable = 'false';
      const list = config.theme.list;
      if (list && list.listitemCheckbox) {
        addClassNamesToElement(control, list.listitemCheckbox);
      }
      dom.insertBefore(control, dom.firstChild);
    }
    control.setAttribute('aria-checked', checked);
  }

  getDOMSlot(element: HTMLElement): ElementDOMSlot<HTMLElement> {
    const slot = super.getDOMSlot(element);
    const control = getCheckboxControl(element);
    return control === null ? slot : slot.withAfter(control);
  }

  /**
   * Appends `nodes`. Inline content (text, a link, a line break) goes into
   * the item's last paragraph, or a new one (its head, when the item is
   * empty): that is how JSON of an item that held its text directly loads,
   * and how code written for a {@link ListItemNode} adds its text. A list
   * item appended here has its children appended instead.
   */
  append(...nodes: LexicalNode[]): this {
    for (const node of nodes) {
      if ($isListItemNode(node)) {
        this.append(...node.getChildren());
        node.remove();
      } else if (!INTERNAL_isInlineContent(node)) {
        super.append(node);
      } else {
        const last = this.getLastChild();
        if ($isParagraphNode(last) && !last.isShadowRoot()) {
          last.append(node);
        } else {
          super.append($createParagraphNode().append(node));
        }
      }
    }
    return this;
  }

  canMergeWith(node: LexicalNode): boolean {
    return $isListItemNode(node);
  }

  collapseAtStart(selection: RangeSelection): boolean {
    return $collapseBlockListItemAtStart(this, selection);
  }

  insertNewAfter(
    selection: RangeSelection,
    restoreSelection = true,
  ): ListItemNode | ParagraphNode {
    return $splitBlockListItem(this, selection, restoreSelection);
  }

  replace<N extends LexicalNode>(
    replaceWithNode: N,
    includeChildren?: boolean,
  ): N {
    return $replaceBlockListItem(
      this,
      replaceWithNode,
      includeChildren,
      (node, children) => super.replace(node, children),
    );
  }

  exportDOM(editor: LexicalEditor): DOMExportOutput {
    const output = super.exportDOM(editor);
    if (isHTMLElement(output.element)) {
      const control = getCheckboxControl(output.element);
      if (
        control !== null &&
        this.getChildrenSize() > 1 &&
        !$isListItemContinuation(this)
      ) {
        // An item that holds blocks exports its checkbox as the editor shows
        // it, a control of its own named by the item's text, so that the
        // blocks keep their own semantics in the HTML too (a table is not a
        // checkbox's label).
        exportCheckboxControl(control, this.getFirstChild());
      } else if (control !== null) {
        // An item that holds only its text exports the HTML an item without
        // blocks writes: the check state on the <li>, in its order.
        const li = output.element;
        const rest = Array.from(li.attributes).map(
          ({name, value}) => [name, value] as const,
        );
        for (const [name] of rest) {
          li.removeAttribute(name);
        }
        li.setAttribute('role', 'checkbox');
        li.setAttribute('tabIndex', '-1');
        li.setAttribute(
          'aria-checked',
          control.getAttribute('aria-checked') || 'false',
        );
        for (const [name, value] of rest) {
          if (!li.hasAttribute(name)) {
            li.setAttribute(name, value);
          }
        }
        control.remove();
      }
    }
    const after = output.after;
    const continuation = $isListItemContinuation(this);
    return {
      ...output,
      after(containerElement) {
        let element = containerElement;
        if (isHTMLElement(element) && element.nodeName === 'LI') {
          if (continuation && foldIntoPreviousItem(element)) {
            return element;
          }
          unwrapLoneHead(element);
        }
        if (after) {
          element = after.call(this, element) || element;
        }
        return element;
      },
    };
  }
}

/**
 * Moves the blocks of a continuation item (see {@link $isListItemContinuation})
 * into the previous `<li>`, after the nested list the item that wraps it put
 * there; its empty head is left out. Nothing is moved where that `<li>` does
 * not end with a nested list (an export of a selection that leaves the
 * nested list out).
 */
function foldIntoPreviousItem(li: HTMLElement): boolean {
  const previous = li.previousElementSibling;
  const last = previous === null ? null : previous.lastElementChild;
  if (
    !isHTMLElement(previous) ||
    previous.nodeName !== 'LI' ||
    last === null ||
    (last.nodeName !== 'UL' && last.nodeName !== 'OL')
  ) {
    return false;
  }
  const head = li.firstChild;
  if (head !== null && head.nodeName === 'P') {
    head.remove();
  }
  while (li.firstChild) {
    previous.append(li.firstChild);
  }
  li.remove();
  return true;
}

/**
 * Writes a lone head as an item without blocks always was: `<li>text</li>`
 * rather than `<li><p>text</p></li>`, and `<li></li>` for an empty one.
 *
 * The head's own attributes decide:
 * - its class (the theme's paragraph class) is left out;
 * - its direction, style declarations and `data-` attributes go on the
 *   `<li>` where it has none of them, or the same (a head's block id from
 *   `BlockIdHTMLExtension` is written on the `<li>`, where an item without
 *   blocks writes its own);
 * - any other attribute, a `data-lexical-` attribute (the paragraph's own
 *   fields, such as an indent) or one that differs from the `<li>`'s keeps
 *   the paragraph, as an item with blocks writes it.
 */
function unwrapLoneHead(li: HTMLElement): void {
  const head = li.firstChild;
  if (
    head === null ||
    head !== li.lastChild ||
    !isHTMLElement(head) ||
    head.nodeName !== 'P'
  ) {
    return;
  }
  const attributes: [string, string][] = [];
  const styles: [string, string, string][] = [];
  for (const {name, value} of Array.from(head.attributes)) {
    if (name === 'class') {
      continue;
    }
    if (name === 'style') {
      const style = head.style;
      for (let i = 0; i < style.length; i++) {
        const property = style.item(i);
        const own = li.style.getPropertyValue(property);
        const mine = style.getPropertyValue(property);
        if (own === '') {
          styles.push([property, mine, style.getPropertyPriority(property)]);
        } else if (own !== mine) {
          return;
        }
      }
      continue;
    }
    if (
      name === 'dir' ||
      (name.startsWith('data-') && !name.startsWith('data-lexical-'))
    ) {
      const own = li.getAttribute(name);
      if (own === null) {
        attributes.push([name, value]);
      } else if (own !== value) {
        return;
      }
      continue;
    }
    return;
  }
  for (const [name, value] of attributes) {
    li.setAttribute(name, value);
  }
  for (const [property, value, priority] of styles) {
    li.style.setProperty(property, value, priority);
  }
  // An empty paragraph exports a <br> so that its line shows; an empty
  // <li> shows its line without one.
  const only = head.firstChild;
  if (
    only !== null &&
    only === head.lastChild &&
    isHTMLElement(only) &&
    only.nodeName === 'BR' &&
    only.attributes.length === 0
  ) {
    only.remove();
  }
  while (head.firstChild) {
    li.insertBefore(head.firstChild, head);
  }
  head.remove();
}

/**
 * A {@link BlockListItemNode} with the value and checked state of `node` (the
 * `ListItemNode` a factory constructed): the replacement
 * {@link ListItemBlocksExtension} registers.
 *
 * @internal
 */
export function $createBlockListItemNode(
  node: ListItemNode,
): BlockListItemNode {
  return new BlockListItemNode(node.__value, node.__checked);
}

/**
 * The checkbox control in exported HTML: `role` and `aria-checked`, named by
 * the item's text (`aria-label`), without what only the editor uses.
 */
function exportCheckboxControl(
  control: HTMLElement,
  head: LexicalNode | null,
): void {
  for (const name of [
    'contenteditable',
    'tabindex',
    'aria-labelledby',
    CHECKBOX_CONTROL_ATTRIBUTE,
  ]) {
    control.removeAttribute(name);
  }
  const label = head === null ? '' : head.getTextContent();
  if (label !== '') {
    control.setAttribute('aria-label', label);
  }
}
