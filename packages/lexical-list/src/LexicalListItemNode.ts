/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {INTERNAL_DOMExportChildPlacement} from '@lexical/html';

import invariant from '@lexical/internal/invariant';
import {
  $applyNodeReplacement,
  $copyNode,
  $createParagraphNode,
  $getDocument,
  $getEditor,
  $getSelection,
  $getSiblingCaret,
  $getState,
  $insertNodeToNearestRootAtCaret,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $rewindSiblingCaret,
  $setDirectionFromDOM,
  $setFormatFromDOM,
  $setState,
  addClassNamesToElement,
  type BaseSelection,
  booleanValue,
  buildImportMap,
  createState,
  type DOMConversionOutput,
  type DOMExportOutput,
  type EditorConfig,
  type EditorThemeClasses,
  ElementNode,
  getStyleObjectFromCSS,
  INTERNAL_isNodeStructureEnforced,
  isDOMTextNode,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  type LexicalParseJSON,
  type NodeKey,
  nodeSchema,
  normalizeClassNames,
  numberValue,
  optional,
  type ParagraphNode,
  type RangeSelection,
  removeClassNamesFromElement,
  type SerializedElementNode,
  type SerializedPartial,
  setDOMStyleFromCSS,
  type Spread,
  withAccessors,
  withField,
} from 'lexical';

import {$createListNode, $isListNode, type ListType} from './';
import {$handleIndent, $handleOutdent, mergeLists} from './formatList';
import {GENERATED_LISTITEM} from './LexicalListGeneratedJSON';
import {ListNode} from './LexicalListNode';
import {$getNewListStart, $isNestedListNode} from './utils';

/**
 * Marks a task item of a bullet or number list, and whether it is checked.
 * GFM decides per item whether it is a task (`- [x] done` next to `- plain`),
 * and a task list can be ordered. A ListItemNode's `checked` only means
 * something in a check list, where every item is a task, so a task item of
 * any other list keeps its checkbox here instead. See
 * {@link $getTaskListItemChecked} and {@link $setTaskListItemChecked}.
 */
const taskListItemState = createState('listTaskItem', {
  parse: (v): '' | 'checked' | 'unchecked' =>
    v === 'checked' || v === 'unchecked' ? v : '',
});

/**
 * For the selection's element points in `parent`, which holds the consecutive
 * `items`: returns what puts each of them back once the items are moved into
 * `list`, inserted in their place (a point before or after them stays so in
 * `parent`; one between two of them goes to the end of the first).
 */
function $pointsAround(
  parent: ElementNode,
  items: readonly LexicalNode[],
): null | ((list: ListNode) => void) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return null;
  }
  const parentKey = parent.getKey();
  const first = items[0].getIndexWithinParent();
  const saved = [selection.anchor, selection.focus]
    .filter(point => point.type === 'element' && point.key === parentKey)
    .map(point => ({offset: point.offset, point}));
  if (saved.length === 0) {
    return null;
  }
  return list => {
    for (const {point, offset} of saved) {
      if (offset <= first) {
        point.set(parentKey, offset, 'element');
      } else if (offset < first + items.length) {
        const item = items[offset - first - 1] as ElementNode;
        point.set(item.getKey(), item.getChildrenSize(), 'element');
      } else {
        point.set(parentKey, offset - items.length + 1, 'element');
      }
    }
  };
}

export type SerializedListItemNode = Spread<
  {
    checked: boolean | undefined;
    value: number;
  },
  SerializedElementNode
>;

/**
 * The deepest list nesting `setIndent` will walk to. Each level it steps
 * through nests or unwraps a whole list, so this bounds work an untrusted
 * `indent` could otherwise make unbounded.
 */
const MAX_LIST_ITEM_INDENT = 128;

const listItemNodeSchema = nodeSchema<ListItemNode>()({
  // getChecked computes from the parent list's type, so the getter stays a
  // method; setChecked is a bare field write.
  checked: withAccessors(optional(booleanValue()), {
    setter: {field: '__checked'},
  }),
  // Overrides the inherited ElementNode field to bound it. This indent is
  // structural — applying it nests or unwraps one whole list per level — so an
  // unbounded value out of untrusted JSON would build millions of nodes.
  // `clamp`, because the plain bounds fall back to the *default* for a value
  // outside them, which would read an over-deep item as indent 0 instead of as
  // deeply nested.
  // Derived: getIndent() computes it from the nesting (setIndent restructures).
  indent: withAccessors(
    numberValue(0, {
      clamp: true,
      integer: true,
      max: MAX_LIST_ITEM_INDENT,
      min: 0,
    }),
    {derived: true},
  ),
  // Derived: the list renumbers its items.
  value: withField(numberValue(1), {
    derived: true,
    field: '__value',
  }),
});

function applyMarkerStyles(
  dom: HTMLElement,
  node: ListItemNode,
  prevNode: ListItemNode | null,
): void {
  const nextTextStyle = node.__textStyle;
  const prevTextStyle = prevNode ? prevNode.__textStyle : '';

  if (prevNode !== null && prevTextStyle === nextTextStyle) {
    return;
  }

  const styles: Record<string, string> = getStyleObjectFromCSS(nextTextStyle);
  for (const k in styles) {
    dom.style.setProperty(`--listitem-marker-${k}`, styles[k]);
  }

  if (prevTextStyle !== '') {
    for (const k in getStyleObjectFromCSS(prevTextStyle)) {
      if (!(k in styles)) {
        dom.style.removeProperty(`--listitem-marker-${k}`);
      }
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface ListItemNode {
  exportJSON(compact?: false): SerializedListItemNode;
  exportJSON(compact: boolean): SerializedPartial<SerializedListItemNode>;
  updateFromJSON(
    serializedNode: LexicalParseJSON<SerializedListItemNode>,
  ): this;
}

/** @noInheritDoc */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class ListItemNode extends ElementNode {
  /** @internal */
  __value: number;
  /** @internal */
  __checked?: boolean;

  /** @internal */
  $config() {
    return this.config('listitem', {
      $transform: (node: ListItemNode): void => {
        const parent = node.getParent();
        if ($isListNode(parent)) {
          // The field, not getChecked(), which is undefined outside a check
          // list: a value an update without transforms left there would
          // otherwise show again once the list becomes a check list.
          if (
            parent.getListType() !== 'check' &&
            node.getLatest().__checked != null
          ) {
            node.setChecked(undefined);
          }
          if (parent.getListType() === 'check') {
            $adoptTaskListItem(node);
          }
        } else if (parent) {
          const newParent = node.createParentElementNode();
          invariant(
            $isListNode(newParent),
            'ListItemNode.createParentElementNode() must return a ListNode',
          );
          // Insert an empty ListNode at the orphan's position, splitting
          // any enclosing non-shadow-root blocks so the ListNode lifts to
          // a valid container before we move the orphan in. The ListNode
          // $transform merges adjacent same-type lists, so neighbouring
          // orphans will coalesce once their own transforms run.
          const children = [node];
          for (const dir of ['previous', 'next'] as const) {
            children.reverse();
            for (const {origin} of $getSiblingCaret(node, dir)) {
              if (!$isListItemNode(origin)) {
                break;
              }
              children.push(origin);
            }
          }
          // Where NodeStructureExtension enforces declared structure, it
          // lifts the new list out of whatever may not hold it, the same way
          // whichever node is dirty, and puts the selection back where it was
          // in the content: an element point in the parent is moved with the
          // items here (inserting the list shifts it, and moving the items
          // out does not), so that it is still next to the same content.
          const enforced = INTERNAL_isNodeStructureEnforced($getEditor());
          const points = enforced ? $pointsAround(parent, children) : null;
          node.insertBefore(newParent);
          newParent.splice(0, 0, children);
          if (points !== null) {
            points(newParent);
          }
          if (enforced) {
            // The ancestors' own transforms run on the result (a list that
            // holds the parent renumbers its items, as the parent may now
            // only wrap the new list), as after a repair of the normalization.
            for (
              let n: LexicalNode | null = parent;
              n !== null && !$isRootOrShadowRoot(n);
              n = n.getParent()
            ) {
              n.markDirty();
            }
          }
          if (!$isRootOrShadowRoot(parent) && !enforced) {
            $insertNodeToNearestRootAtCaret(
              newParent,
              $rewindSiblingCaret($getSiblingCaret(newParent, 'next')),
              {$shouldSplit: () => false, removeEmptyDestination: true},
            );
            if (parent.isEmpty() && parent.isAttached()) {
              parent.remove();
            }
          }
        }
      },
      children: ['inline', ListNode],
      extends: ElementNode,
      generated: GENERATED_LISTITEM,
      importDOM: buildImportMap({
        li: () => ({
          conversion: $convertListItemElement,
          priority: 0,
        }),
      }),
      json: listItemNodeSchema,
    });
  }

  constructor(
    value: number = 1,
    checked: undefined | boolean = undefined,
    key?: NodeKey,
  ) {
    super(key);
    this.__value = value === undefined ? 1 : value;
    this.__checked = checked;
  }

  createDOM(config: EditorConfig): HTMLElement {
    const element = $getDocument().createElement('li');
    this.updateListItemDOM(null, element, config);

    return element;
  }

  updateListItemDOM(
    prevNode: ListItemNode | null,
    dom: HTMLLIElement,
    config: EditorConfig,
  ) {
    $updateListItemChecked(dom, this, prevNode);

    $updateListItemValueDOM(dom, this);
    $setListItemThemeClassNames(dom, config.theme, this);
    const prevStyle = prevNode ? prevNode.__style : '';
    const nextStyle = this.__style;

    if (prevStyle !== nextStyle) {
      setDOMStyleFromCSS(dom.style, nextStyle, prevStyle);
    }
    applyMarkerStyles(dom, this, prevNode);
  }

  updateDOM(
    prevNode: ListItemNode,
    dom: HTMLElement,
    config: EditorConfig,
  ): boolean {
    // @ts-expect-error - this is always HTMLListItemElement
    const element: HTMLLIElement = dom;
    this.updateListItemDOM(prevNode, element, config);
    if (prevNode.__value !== this.__value) {
      // The next item's `value` is decided from this item's number, and the
      // next item is not always reconciled when only this one is renumbered
      // (an item that wraps a nested list keeps the number of the item after
      // it, so inserting above it renumbers the wrapper but not that item).
      $updateNextListItemValueDOM(this);
    }
    return false;
  }

  exportDOM(editor: LexicalEditor): DOMExportOutput {
    // Exported HTML keeps every item's value, so pasted lists number as before,
    // written where `createDOM` always wrote it.
    const wasExporting = exportingListItemValues;
    exportingListItemValues = true;
    let element: HTMLElement;
    try {
      element = this.createDOM(editor._config);
    } finally {
      exportingListItemValues = wasExporting;
    }

    const formatType = this.getFormatType();
    if (formatType) {
      element.style.textAlign = formatType;
    }

    const direction = this.getDirection();
    if (direction) {
      element.dir = direction;
    }

    if ($isNestedListNode(this)) {
      // A wrapper shows no number of its own (#7207). The list may place it
      // in the <li> of an item before it (see ListChildPlacement), and its
      // `after` unwraps it there.
      element.style.listStyleType = 'none';
      return {after: $finishWrapper, element};
    }

    return {
      element,
    };
  }

  append(...nodes: LexicalNode[]): this {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];

      if ($isElementNode(node) && this.canMergeWith(node)) {
        const children = node.getChildren();
        this.append(...children);
        node.remove();
      } else {
        super.append(node);
      }
    }

    return this;
  }

  replace<N extends LexicalNode>(
    replaceWithNode: N,
    includeChildren?: boolean,
  ): N {
    if ($isListItemNode(replaceWithNode)) {
      return super.replace(replaceWithNode);
    }
    this.setIndent(0);
    const list = this.getParentOrThrow();
    if (!$isListNode(list)) {
      return replaceWithNode;
    }
    if (list.__first === this.getKey()) {
      list.insertBefore(replaceWithNode);
    } else if (list.__last === this.getKey()) {
      list.insertAfter(replaceWithNode);
    } else {
      // Split the list
      const newList = $copyNode(list);
      let nextSibling = this.getNextSibling();
      while (nextSibling) {
        const nodeToAppend = nextSibling;
        nextSibling = nextSibling.getNextSibling();
        newList.append(nodeToAppend);
      }
      list.insertAfter(replaceWithNode);
      replaceWithNode.insertAfter(newList);
    }
    const toReplaceKey = this.__key;
    let prevSizeBeforeChildrenTransfer = 0;
    if (includeChildren) {
      invariant(
        $isElementNode(replaceWithNode),
        'includeChildren should only be true for ElementNodes',
      );
      prevSizeBeforeChildrenTransfer = replaceWithNode.getChildrenSize();
      replaceWithNode.splice(
        prevSizeBeforeChildrenTransfer,
        0,
        this.getChildren(),
      );
    }
    // The base LexicalNode.replace remaps element-anchored selection points
    // from the replaced node to the replacement, but this override skips
    // super and the trailing this.remove() would otherwise drop selection
    // onto a sibling list item via moveSelectionPointToSibling. Mirror the
    // base behavior here for the element-anchored case.
    if (includeChildren && $isElementNode(replaceWithNode)) {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        for (const point of selection.getStartEndPoints()) {
          if (point.key === toReplaceKey && point.type === 'element') {
            point.set(
              replaceWithNode.getKey(),
              prevSizeBeforeChildrenTransfer + point.offset,
              'element',
            );
          }
        }
      }
    }
    this.remove();
    if (list.getChildrenSize() === 0) {
      list.remove();
    }
    return replaceWithNode;
  }

  insertAfter(node: LexicalNode, restoreSelection = true): LexicalNode {
    const listNode = this.getParentOrThrow();

    if (!$isListNode(listNode)) {
      invariant(
        false,
        'insertAfter: list node is not parent of list item node',
      );
    }

    if ($isListItemNode(node)) {
      return super.insertAfter(node, restoreSelection);
    }

    const siblings = this.getNextSiblings();

    // Split the lists and insert the node in between them
    listNode.insertAfter(node, restoreSelection);

    if (siblings.length !== 0) {
      const newListNode = $copyNode(listNode);
      // $copyNode carries the original list's start, which would restart the
      // numbering at the split. The items moving into the new list keep the
      // numbers they were already rendered with, so the new list has to start
      // from the first of them (see issue #7032).
      const firstSibling = siblings[0];
      if (
        newListNode.getListType() === 'number' &&
        $isListItemNode(firstSibling)
      ) {
        newListNode.setStart($getNewListStart(listNode, firstSibling));
      }

      siblings.forEach(sibling => newListNode.append(sibling));

      node.insertAfter(newListNode, restoreSelection);
    }

    return node;
  }

  remove(preserveEmptyParent?: boolean): void {
    const prevSibling = this.getPreviousSibling();
    const nextSibling = this.getNextSibling();
    super.remove(preserveEmptyParent);

    if (
      prevSibling &&
      nextSibling &&
      $isNestedListNode(prevSibling) &&
      $isNestedListNode(nextSibling) &&
      // Only join the surrounding sublists when they are the same kind of
      // list, otherwise the second one loses its listType.
      prevSibling.getFirstChild().getListType() ===
        nextSibling.getFirstChild().getListType()
    ) {
      mergeLists(prevSibling.getFirstChild(), nextSibling.getFirstChild());
      nextSibling.remove();
    }
  }

  resetOnCopyNodeFrom(original: this): void {
    super.resetOnCopyNodeFrom(original);
    if (original.getChecked()) {
      this.setChecked(false);
    }
    // The same for a task item of a bullet or number list: a copy of it (the
    // next item, after Enter) is an unchecked task.
    if ($getState(original, taskListItemState) === 'checked') {
      $setState(this, taskListItemState, 'unchecked');
    }
  }

  insertNewAfter(
    _: RangeSelection,
    restoreSelection = true,
  ): ListItemNode | ParagraphNode {
    const newElement = $copyNode(this);

    this.insertAfter(newElement, restoreSelection);

    return newElement;
  }

  collapseAtStart(selection: RangeSelection): boolean {
    if ($isNestedListNode(this)) {
      return false;
    }

    const listNode = this.getParentOrThrow();
    const listNodeParent = listNode.getParentOrThrow();

    if ($isListItemNode(listNodeParent)) {
      $handleOutdent(this);
      return true;
    }

    const paragraph = $createParagraphNode().append(...this.getChildren());

    const nextSiblings = this.getNextSiblings();
    if (nextSiblings.length > 0) {
      const newList = $copyNode(listNode);
      newList.append(...nextSiblings);
      listNode.insertAfter(newList);
    }
    listNode.insertAfter(paragraph);
    this.remove();
    if (listNode.getChildrenSize() === 0) {
      listNode.remove();
    }
    paragraph.selectStart();

    return true;
  }

  getValue(): number {
    const self = this.getLatest();

    return self.__value;
  }

  setValue(value: number): this {
    const self = this.getWritable();
    self.__value = value;
    return self;
  }

  getChecked(): boolean | undefined {
    const self = this.getLatest();

    let listType: ListType | undefined;

    const parent = this.getParent();
    if ($isListNode(parent)) {
      listType = parent.getListType();
    }

    return listType === 'check' ? Boolean(self.__checked) : undefined;
  }

  setChecked(checked?: boolean): this {
    const self = this.getWritable();
    self.__checked = checked;
    return self;
  }

  toggleChecked(): this {
    const self = this.getWritable();
    return self.setChecked(!self.__checked);
  }

  getIndent(): number {
    // If we don't have a parent, we are likely serializing
    const parent = this.getParent();
    if (parent === null || !this.isAttached()) {
      return this.getLatest().__indent;
    }
    // ListItemNode should always have a ListNode for a parent.
    let listNodeParent = parent.getParentOrThrow();
    let indentLevel = 0;
    while ($isListItemNode(listNodeParent)) {
      listNodeParent = listNodeParent.getParentOrThrow().getParentOrThrow();
      indentLevel++;
    }

    return indentLevel;
  }

  setIndent(indent: number): this {
    invariant(typeof indent === 'number', 'Invalid indent value.');
    indent = Math.floor(indent);
    invariant(indent >= 0, 'Indent value must be non-negative.');
    // Deliberately not clamped here: the bound belongs on the parse path (see
    // listItemNodeSchema), because clamping the target of a walk that starts
    // from the node's *current* indent would outdent an item that is already
    // nested deeper than the bound — making `item.setIndent(item.getIndent())`
    // destroy structure rather than do nothing.
    const target = indent;
    let currentIndent = this.getIndent();
    while (currentIndent !== target) {
      if (currentIndent < target) {
        $handleIndent(this);
        currentIndent++;
      } else {
        $handleOutdent(this);
        currentIndent--;
      }
    }

    return this;
  }

  /** @deprecated @internal */
  canInsertAfter(node: LexicalNode): boolean {
    return $isListItemNode(node);
  }

  /** @deprecated @internal */
  canReplaceWith(replacement: LexicalNode): boolean {
    return $isListItemNode(replacement);
  }

  canMergeWith(node: LexicalNode): boolean {
    return $isListItemNode(node) || $isParagraphNode(node);
  }

  /**
   * @internal Not public API: asked by the node structure normalization
   * (`NodeStructureExtension`), which `lexical` implements and so cannot
   * import list code, about each child it allows here. A nested list may only
   * be all a list item holds: that is the shape indent, outdent and the HTML
   * import build, and the one the list code reads (indent, outdent and the
   * numbering treat an item whose first child is a list as a wrapper with no
   * marker or number of its own). Next to other content (left by a paste
   * into a nested list item) it is lifted out, the item split around it,
   * and the list wraps it in an item of its own, so the content before it,
   * it, and the content after it read in the same order, as consecutive
   * items. In an update's normalization, only an item the update creates or
   * changes itself (its children, its fields) is lifted: an item that
   * already held this list next to other content (a document stored that
   * way, by code that applied updates without the normalization) keeps it
   * through an edit elsewhere, even one inside it (typing in its text), so
   * that such an edit restructures only what it changes. The normalization
   * of what code changed without transforms (`explicit`) lifts every such
   * item it visits.
   */
  INTERNAL_$liftsFromStructure(
    child: LexicalNode,
    explicit: boolean = false,
  ): boolean {
    if (!$isListNode(child) || this.getChildrenSize() <= 1) {
      return false;
    }
    if (explicit) {
      return true;
    }
    const editor = $getEditor();
    const key = this.getKey();
    return (
      !editor.getEditorState()._nodeMap.has(key) ||
      editor._cloneNotNeeded.has(key)
    );
  }

  extractWithChild(child: LexicalNode, selection: BaseSelection): boolean {
    if (!$isRangeSelection(selection)) {
      return false;
    }

    const anchorNode = selection.anchor.getNode();
    const focusNode = selection.focus.getNode();

    return (
      this.isParentOf(anchorNode) &&
      this.isParentOf(focusNode) &&
      this.getTextContent().length === selection.getTextContent().length
    );
  }

  isParentRequired(): true {
    return true;
  }

  createParentElementNode(): ListNode {
    return $createListNode('bullet');
  }

  canMergeWhenEmpty(): true {
    return true;
  }
}

function $setListItemThemeClassNames(
  dom: HTMLElement,
  editorThemeClasses: EditorThemeClasses,
  node: ListItemNode,
): void {
  const listTheme = editorThemeClasses.list;
  if (!listTheme) {
    return;
  }

  const listItemClassName = listTheme.listitem;
  const nestedListItemClassName = listTheme.nested && listTheme.nested.listitem;
  // Defined for every item of a check list, and for a task item of a bullet or
  // number list.
  const checked = $getTaskListItemChecked(node);
  const isNested = node.getChildren().some(child => $isListNode(child));

  // Always remove the variable theme classes first so that the className
  // string stays in a canonical order regardless of how the dom got here
  // (fresh create vs. cross-parent reuse). classList.remove on a missing
  // class is a no-op, so this is safe even on a freshly-created element.
  const classesToRemove: string[] = [];
  if (listTheme.listitemChecked !== undefined) {
    classesToRemove.push(listTheme.listitemChecked);
  }
  if (listTheme.listitemUnchecked !== undefined) {
    classesToRemove.push(listTheme.listitemUnchecked);
  }
  if (nestedListItemClassName !== undefined) {
    classesToRemove.push(...normalizeClassNames(nestedListItemClassName));
  }
  if (classesToRemove.length > 0) {
    removeClassNamesFromElement(dom, ...classesToRemove);
  }

  const classesToAdd: string[] = [];
  if (listItemClassName !== undefined) {
    classesToAdd.push(...normalizeClassNames(listItemClassName));
  }
  if (checked !== undefined) {
    const checkClassName = checked
      ? listTheme.listitemChecked
      : listTheme.listitemUnchecked;
    if (checkClassName !== undefined) {
      classesToAdd.push(checkClassName);
    }
  }
  if (nestedListItemClassName !== undefined && isNested) {
    classesToAdd.push(...normalizeClassNames(nestedListItemClassName));
  }
  if (classesToAdd.length > 0) {
    addClassNamesToElement(dom, ...classesToAdd);
  }
}

function $updateListItemChecked(
  dom: HTMLElement,
  listItemNode: ListItemNode,
  prevListItemNode: ListItemNode | null,
): void {
  const checked = $getTaskListItemChecked(listItemNode);
  const isCheckbox =
    // Every item of a check list, or a task item of a bullet or number list
    checked !== undefined &&
    // Only add attributes for leaf list items
    !$isListNode(listItemNode.getFirstChild());
  if (!isCheckbox) {
    dom.removeAttribute('role');
    dom.removeAttribute('tabIndex');
    dom.removeAttribute('aria-checked');
  } else {
    dom.setAttribute('role', 'checkbox');
    dom.setAttribute('tabIndex', '-1');
    dom.setAttribute('aria-checked', checked ? 'true' : 'false');
  }
}

function $convertListItemElement(domNode: HTMLElement): DOMConversionOutput {
  const isGitHubCheckList = domNode.classList.contains('task-list-item');
  if (isGitHubCheckList) {
    for (const child of domNode.children) {
      if (child.tagName === 'INPUT') {
        return $convertCheckboxInput(child);
      }
    }
  }

  const isJoplinCheckList = domNode.classList.contains('joplin-checkbox');
  if (isJoplinCheckList) {
    for (const child of domNode.children) {
      if (
        child.classList.contains('checkbox-wrapper') &&
        child.children.length > 0 &&
        child.children[0].tagName === 'INPUT'
      ) {
        return $convertCheckboxInput(child.children[0]);
      }
    }
  }

  const ariaCheckedAttr = domNode.getAttribute('aria-checked');
  const checked =
    ariaCheckedAttr === 'true'
      ? true
      : ariaCheckedAttr === 'false'
        ? false
        : undefined;

  const node = $createListItemNode(checked);
  $setFormatFromDOM(node, domNode);

  return {
    after: setFormatFromChildren.bind(null, node),
    node: $setDirectionFromDOM(node, domNode),
  };
}

function $convertCheckboxInput(domNode: Element): DOMConversionOutput {
  const isCheckboxInput = domNode.getAttribute('type') === 'checkbox';
  if (!isCheckboxInput) {
    return {node: null};
  }
  const checked = domNode.hasAttribute('checked');
  const node = $createListItemNode(checked);
  return {after: setFormatFromChildren.bind(null, node), node};
}

function setFormatFromChildren(
  listItemNode: ListItemNode,
  children: LexicalNode[],
): LexicalNode[] {
  const firstChild = children[0];
  // google doc sets the alignment of the <p> tag inside the <li>
  if (
    children.length === 1 &&
    $isParagraphNode(firstChild) &&
    !listItemNode.getFormatType() &&
    firstChild.getFormatType()
  ) {
    listItemNode.setFormat(firstChild.getFormatType());
    return firstChild.getChildren();
  }
  return children;
}

/**
 * Creates a new List Item node, passing true/false will convert it to a checkbox input.
 * @param checked - Is the List Item a checkbox and, if so, is it checked? undefined/null: not a checkbox, true/false is a checkbox and checked/unchecked, respectively.
 * @returns The new List Item.
 */
export function $createListItemNode(checked?: boolean): ListItemNode {
  return $applyNodeReplacement(new ListItemNode(undefined, checked));
}

/**
 * Whether a list item is a task, and whether it is checked: `undefined` for a
 * plain item. Every item of a check list is a task, so there this is
 * {@link ListItemNode.getChecked}. In a bullet or number list only an item
 * made a task with {@link $setTaskListItemChecked} is one.
 * @param listItem - The list item.
 * @returns true or false for a task item, undefined for a plain item.
 */
export function $getTaskListItemChecked(
  listItem: ListItemNode,
): boolean | undefined {
  const checked = listItem.getChecked();
  if (checked !== undefined || !$isListNode(listItem.getParent())) {
    return checked;
  }
  const task = $getState(listItem, taskListItemState);
  return task === '' ? undefined : task === 'checked';
}

/**
 * Makes a task item of a bullet or number list that is now in a check list
 * (a paste, or a list made a check list with `setListType`) one of its items.
 * Those keep their checked state themselves, so the item keeps its tick there.
 * A checked state set in the check list before this runs wins, as when the
 * `[x] ` shortcut of `@lexical/mdast` makes the list a check list and checks
 * the item in one update. {@link $setTaskListItemChecked} clears the checked
 * state, so one left from before the item was a task does not win.
 * Called for each item by the list's transform, which runs whenever the list
 * changes, and by the item's own transform.
 * @param listItem - An item of a check list.
 */
export function $adoptTaskListItem(listItem: ListItemNode): void {
  const task = $getState(listItem, taskListItemState);
  if (task !== '') {
    if (listItem.getLatest().__checked == null) {
      listItem.setChecked(task === 'checked');
    }
    $setState(listItem, taskListItemState, '');
  }
}

/**
 * Makes a list item a task, checked or not, or a plain item with `undefined`.
 * In a check list this is {@link ListItemNode.setChecked}, as every item there
 * is a task. In a bullet or number list the item gets a checkbox of its own,
 * like `- [x] done` next to `- plain` in GFM. A list command (such as
 * INSERT_UNORDERED_LIST_COMMAND) makes the whole list one kind again.
 * @param listItem - The list item.
 * @param checked - true or false for a task item, undefined for a plain item.
 * @returns The list item.
 */
export function $setTaskListItemChecked(
  listItem: ListItemNode,
  checked: boolean | undefined,
): ListItemNode {
  const parent = listItem.getParent();
  if ($isListNode(parent) && parent.getListType() === 'check') {
    return listItem.setChecked(checked);
  }
  // The item can still hold a checked state here: from a check list it was in
  // earlier in this update, or from setChecked(), which only hides it outside
  // a check list. It must not win over the task state in $adoptTaskListItem.
  if (listItem.getLatest().__checked != null) {
    listItem.setChecked(undefined);
  }
  return $setState(
    listItem,
    taskListItemState,
    checked === undefined ? '' : checked ? 'checked' : 'unchecked',
  );
}

/**
 * Checks to see if the node is a ListItemNode.
 * @param node - The node to be checked.
 * @returns true if the node is a ListItemNode, false otherwise.
 */
export function $isListItemNode(
  node: LexicalNode | null | undefined,
): node is ListItemNode {
  return node instanceof ListItemNode;
}

/**
 * Writes `li.value` only where the item's number differs from the one the
 * browser draws from the list's own count: the `<ol start>` for the first
 * item, otherwise the previous item's number plus one. Every item still shows
 * its `__value`; bullet and check items never carry a `value`.
 *
 * Setting `HTMLLIElement.value` invalidates the whole list's ordinal cache in
 * Blink, and inserting an item renumbers (and reconciles) every item after it,
 * so writing it on every item made an insert near the top of an n-item list
 * O(n^2).
 */
function $updateListItemValueDOM(dom: HTMLLIElement, node: ListItemNode): void {
  if (exportingListItemValues) {
    dom.value = node.__value;
    return;
  }
  const parent = node.getParent();
  if ($isListNode(parent) && parent.getListType() === 'number') {
    const prev = node.getPreviousSibling();
    const shown = $isListItemNode(prev)
      ? prev.getValue() + 1
      : parent.getStart();
    if (node.__value !== shown) {
      dom.value = node.__value;
      return;
    }
  }
  if (dom.hasAttribute('value')) {
    dom.removeAttribute('value');
  }
}

/**
 * Set while `exportDOM` builds an item, so the exported `<li>` carries its
 * `value` as it always did.
 */
let exportingListItemValues = false;

/** Elements that draw without text. */
const DRAWN_WITHOUT_TEXT =
  'br,img,hr,input,iframe,video,audio,canvas,svg,object,embed,picture';

function isDrawn(node: Node): boolean {
  if (isHTMLElement(node)) {
    return (
      node.textContent !== '' ||
      node.matches(DRAWN_WITHOUT_TEXT) ||
      node.querySelector(DRAWN_WITHOUT_TEXT) !== null
    );
  }
  return isDOMTextNode(node) && /\S/.test(node.textContent || '');
}

/**
 * Whether an `<li>` holds anything besides nested lists: what an override put
 * there, before or after the lists, even an empty element or whitespace.
 */
function holdsMoreThanNestedLists(li: HTMLElement): boolean {
  for (let node = li.firstChild; node !== null; node = node.nextSibling) {
    if (
      !isHTMLElement(node) ||
      (node.nodeName !== 'UL' && node.nodeName !== 'OL')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Whether an `<li>` carries data of its own (a `data-` attribute that is not
 * Lexical's), which merging it into another `<li>` would lose.
 */
function carriesData(li: HTMLElement): boolean {
  for (const {name} of Array.from(li.attributes)) {
    if (name.startsWith('data-') && !name.startsWith('data-lexical-')) {
      return true;
    }
  }
  return false;
}

/** Whether an item's `<li>` draws something before any nested list in it. */
function hasDrawnContent(li: HTMLElement): boolean {
  for (let node = li.firstChild; node !== null; node = node.nextSibling) {
    if (
      isHTMLElement(node) &&
      (node.nodeName === 'LI' ||
        node.nodeName === 'UL' ||
        node.nodeName === 'OL')
    ) {
      return false;
    }
    if (isDrawn(node)) {
      return true;
    }
  }
  return false;
}

/**
 * Replaces a wrapper `<li>` that sits in an item's `<li>` with its content, so
 * the nested list sits directly in the numbered `<li>` (#8313).
 */
function unwrapInPlace(wrapper: HTMLElement, parent: Node): void {
  while (wrapper.firstChild !== null) {
    parent.insertBefore(wrapper.firstChild, wrapper);
  }
  wrapper.remove();
}

/**
 * The `after` of a nested-list wrapper. When the list placed the wrapper in an
 * item's `<li>` (see ListChildPlacement), the wrapper gives way to its content
 * and returns its `<li>`, now out of the tree, like any `after` that removes
 * its element (BlockIdHTMLExtension then marks the nested list with the
 * wrapper's id). On its own after another `<li>`, a wrapper that the
 * selection left empty is removed, so it adds no empty line.
 */
function $finishWrapper(
  generated: HTMLElement | DocumentFragment | Text | null | undefined,
): HTMLElement | DocumentFragment | Text | null | undefined {
  if (isHTMLElement(generated)) {
    const parent = generated.parentNode;
    const prev = generated.previousElementSibling;
    if (isHTMLElement(parent) && parent.nodeName === 'LI') {
      unwrapInPlace(generated, parent);
    } else if (!isHTMLElement(prev) || prev.nodeName !== 'LI') {
      return generated;
    } else if (generated.firstChild === null) {
      generated.remove();
    }
  }
  return generated;
}

function isManagedLineBreak(node: Node | null): boolean {
  return (
    isHTMLElement(node) &&
    node.nodeName === 'BR' &&
    node.hasAttribute('data-lexical-managed-linebreak')
  );
}

/**
 * How a ListNode's export places its items' DOM (#7207, #8313): the
 * nested-list wrappers right after an item with content go into that item's
 * `<li>`, so the nested lists sit in the numbered `<li>` and no wrapper shows a
 * number of its own. Everything else goes where the export puts it. The export
 * decides what each item exports (once, as for any node); this only decides
 * where it goes. One per ListNode export.
 */
class ListChildPlacement implements INTERNAL_DOMExportChildPlacement {
  /** The `<li>` of the item the next wrappers go into, if any. */
  host: HTMLElement | null = null;
  /** Whether `host` draws content of its own; null until a wrapper asks. */
  hostDrawn: boolean | null = null;
  /**
   * Whether `host` is a wrapper's `<li>` that the export left empty (a
   * selection or an override left out its nested list): the next wrapper with
   * content goes into it, so the two make one line.
   */
  hostIsEmptyWrapper = false;
  /** Whether the current child went with `host` (into it, or none of it). */
  joined = false;
  /** Whether `host` takes no more wrappers once the current child is done. */
  closesHost = false;

  $append(
    child: LexicalNode,
    dom: HTMLElement | DocumentFragment | Text,
    exported: boolean,
    append: (node: Node) => void,
  ): void {
    const host = this.host;
    if (host !== null && $isNestedListNode(child)) {
      if (!exported) {
        if (dom.firstChild === null) {
          // Left out with nothing of it exported: a wrapper after it still
          // joins the item.
          this.joined = true;
          return;
        }
      } else if (isHTMLElement(dom) && dom.nodeName === 'LI') {
        // Only a wrapper exported as an <li> joins: text or a fragment an
        // override exported in its place reads back as an item of its own.
        if (this.hostDrawn === null) {
          this.hostDrawn = hasDrawnContent(host);
        }
        if (this.hostDrawn) {
          // The export ends an <li> whose last child is a <br> with a
          // terminator, but only at its end; the wrapper's content now
          // follows the <br>.
          const last = host.lastChild;
          if (
            isHTMLElement(last) &&
            last.nodeName === 'BR' &&
            !isManagedLineBreak(last)
          ) {
            const br = host.ownerDocument.createElement('br');
            br.setAttribute('data-lexical-managed-linebreak', 'true');
            host.append(br);
          }
          host.append(dom);
          this.joined = true;
          this.closesHost = this.hostIsEmptyWrapper && dom.firstChild !== null;
          return;
        }
      }
    }
    append(dom);
  }

  $done(
    child: LexicalNode,
    result: HTMLElement | DocumentFragment | Text | null,
  ): void {
    const host = this.host;
    if (this.joined) {
      this.joined = false;
      // A wrapper <li> an override kept (it dropped or replaced the
      // wrapper's `after`).
      if (
        host !== null &&
        isHTMLElement(result) &&
        result.nodeName === 'LI' &&
        result.parentNode === host
      ) {
        if (holdsMoreThanNestedLists(result) || carriesData(result)) {
          // Content or data an override kept in the wrapper <li> (a block id,
          // for one) keeps an item of its own. It becomes the host: the
          // wrappers after it join it if it draws content, unless the host
          // was a wrapper's emptied <li> (it takes one wrapper with content).
          host.after(result);
          this.host = result;
          this.hostDrawn = null;
        } else {
          unwrapInPlace(result, host);
        }
      }
      if (this.closesHost) {
        this.host = null;
        this.hostIsEmptyWrapper = false;
      }
      this.closesHost = false;
      return;
    }
    this.hostDrawn = null;
    this.hostIsEmptyWrapper = false;
    // Only an item exported as an <li> takes wrappers: a <p> or <div> that an
    // override exported cannot hold a nested list in HTML.
    if (
      !isHTMLElement(result) ||
      result.nodeName !== 'LI' ||
      result.parentNode === null
    ) {
      this.host = null;
    } else if (!$isNestedListNode(child)) {
      this.host = result;
    } else if (result.firstChild === null) {
      // Told apart from an empty item by its node, not by its style: an
      // empty item may have `list-style-type: none` of its own.
      this.host = result;
      this.hostDrawn = true;
      this.hostIsEmptyWrapper = true;
    } else {
      this.host = null;
    }
  }
}

/** @internal The child placement of a ListNode's export. */
export function createListChildPlacement(): INTERNAL_DOMExportChildPlacement {
  return new ListChildPlacement();
}

/**
 * Re-decides the next item's `value` after this item's number changed. Only
 * the attribute is written: the next item's node and the rest of its DOM are
 * left alone, and an item the reconciler will update itself is decided again
 * there.
 */
function $updateNextListItemValueDOM(node: ListItemNode): void {
  const next = node.getNextSibling();
  if ($isListItemNode(next)) {
    const dom = $getEditor().getElementByKey(next.getKey());
    if (dom !== null) {
      $updateListItemValueDOM(dom as HTMLLIElement, next);
    }
  }
}
