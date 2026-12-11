/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import invariant from '@lexical/internal/invariant';
import {$sliceSelectedTextNodeContent} from '@lexical/selection';
import {
  $appendAll,
  $assumeActiveEditor,
  $createLineBreakNode,
  $createParagraphNode,
  $getDocument,
  $getEditor,
  $getEditorDOMRenderConfig,
  $getRoot,
  $getSelectionSlotFrame,
  $isBlockElementNode,
  $isElementNode,
  $isLineBreakNode,
  $isNodeSelection,
  $isRootOrShadowRoot,
  $isTextNode,
  ArtificialNode__DO_NOT_USE,
  type BaseSelection,
  type DOMChildConversion,
  type DOMConversion,
  type DOMConversionFn,
  type EditorDOMRenderConfig,
  type ElementFormatType,
  type ElementNode,
  isBlockDomNode,
  isDocumentFragment,
  isDOMDocumentNode,
  isHTMLElement,
  isInlineDomNode,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

import {$inlineStylesFromStyleSheetsDOM} from './import/inlineStylesFromStyleSheets';
import {contextValue} from './internal/ContextRecord';
import {
  $getSessionDOMRenderConfig,
  $withRenderContext,
  RenderContextExport,
  RenderContextRoot,
} from './internal/RenderContext';

export type {
  AnyDOMImportRule,
  AttrMatchOptions,
  CapturesOfSelector,
  ChildSchema,
  CompiledOverlayRules,
  CompiledSelector,
  DOMImportContext,
  DOMImportExtensionOutput,
  DOMImportFn,
  DOMImportRule,
  DOMImportRuleEntry,
  DOMPreprocessContext,
  DOMPreprocessFn,
  ElementSelectorBuilder,
  GenerateNodesFromDOMOptions,
  ImportChildrenOpts,
  ImportContextPairOrUpdater,
  ImportNodeOpts,
  ImportSession,
  ImportStateConfig,
  NodeOfSelector,
  StyleMatchOptions,
} from './import';
export {
  $distributeInlineWrapper,
  $generateNodesFromDOMViaExtension,
  $getImportContextValue,
  $inlineStylesFromStyleSheets,
  $isBlockLevel,
  $propagateTextAlignToBlockChildren,
  $withImportContext,
  BlockSchema,
  CoreImportExtension,
  CoreImportRules,
  createImportState,
  defaultIsInline,
  defaultPreservesWhitespace,
  defineImportRule,
  defineOverlayRules,
  type DOMImportConfig,
  DOMImportExtension,
  HorizontalRuleImportRules,
  ImportOverlays,
  ImportSource,
  ImportSourceDataTransfer,
  type ImportSourceKind,
  ImportTextFormat,
  ImportTextStyle,
  ImportWhitespaceConfig,
  InlineSchema,
  isElementOfTag,
  type IsInlineForWhitespace,
  type IsPreserveWhitespaceDom,
  NestedBlockSchema,
  parseSelector,
  RootSchema,
  sel,
  type WhitespaceImportConfig,
} from './import';
export {contextUpdater, contextValue} from './internal/ContextRecord';
export {domOverride} from './internal/domOverride';
export {DOMRenderExtension} from './internal/DOMRenderExtension';
export {
  $getRenderContextValue,
  $getSessionDOMRenderConfig,
  $setRenderContextValue,
  $updateRenderContextValue,
  $withRenderContext,
  createRenderState,
  RenderContextExport,
  RenderContextRoot,
} from './internal/RenderContext';
export type {
  AnyDOMRenderMatch,
  AnyRenderStateConfig,
  AnyRenderStateConfigPairOrUpdater,
  ContextPairOrUpdater,
  DOMOverrideOptions,
  DOMRenderConfig,
  DOMRenderExtensionOutput,
  DOMRenderMatch,
  DOMRenderMatchConfig,
  NodeMatch,
  RenderContextReader,
  RenderStateConfig,
} from './internal/types';

const IGNORE_TAGS = new Set(['STYLE', 'SCRIPT']);

/**
 * How you parse your html string to get a document is left up to you. In the browser you can use the native
 * DOMParser API to generate a document (see clipboard.ts), but to use in a headless environment you can use JSDom
 * or an equivalent library and pass in the document here.
 */
export function $generateNodesFromDOM(
  editor: LexicalEditor,
  dom: Document | ParentNode,
): LexicalNode[] {
  $inlineStylesFromStyleSheetsDOM(dom);

  const elements = isDOMDocumentNode(dom)
    ? dom.body.childNodes
    : dom.childNodes;
  const lexicalNodes: LexicalNode[] = [];
  const allArtificialNodes: ArtificialNode__DO_NOT_USE[] = [];
  for (const element of elements) {
    if (!IGNORE_TAGS.has(element.nodeName)) {
      const lexicalNode = $createNodesFromDOM(
        element,
        editor,
        allArtificialNodes,
        false,
      );
      if (lexicalNode !== null) {
        for (const node of lexicalNode) {
          lexicalNodes.push(node);
        }
      }
    }
  }
  $unwrapArtificialNodes(allArtificialNodes);

  return lexicalNodes;
}

/**
 * Generate DOM nodes from the editor state into the given container element,
 * using the editor's {@link EditorDOMRenderConfig}.
 */
export function $generateDOMFromNodes<T extends HTMLElement | DocumentFragment>(
  container: T,
  selection: null | BaseSelection = null,
  editor: LexicalEditor = $getEditor(),
): T {
  return $withRenderContext(
    [contextValue(RenderContextExport, true)],
    editor,
  )(() => {
    const root = $getRoot();
    const domConfig = $getSessionDOMRenderConfig(editor);

    // A selection wholly inside a slot subtree never includes its host
    // (slots are shadow-root isolated), so a root-children walk would miss
    // the selected nodes entirely and export an empty payload. Walk the
    // selection's slot frame instead; outside slots this is the root.
    // $generateJSONFromSelectedNodes in @lexical/clipboard redirects the
    // JSON channel through the same frame, so the two clipboard payloads
    // stay in agreement.
    const slotFrame = $getSelectionSlotFrame(selection);
    const parentElementAppend = container.append.bind(container);
    for (const topLevelNode of ($isElementNode(slotFrame)
      ? slotFrame
      : root
    ).getChildren()) {
      $appendNodesToHTML(
        editor,
        topLevelNode,
        parentElementAppend,
        selection,
        domConfig,
      );
    }
    return container;
  });
}

/**
 * Generate DOM nodes from a root node into the given container element,
 * including the root node itself. Uses the editor's {@link EditorDOMRenderConfig}.
 */
export function $generateDOMFromRoot<T extends HTMLElement | DocumentFragment>(
  container: T,
  root: LexicalNode = $getRoot(),
): T {
  const editor = $getEditor();
  return $withRenderContext(
    [
      contextValue(RenderContextExport, true),
      contextValue(RenderContextRoot, true),
    ],
    editor,
  )(() => {
    const selection = null;
    const domConfig = $getSessionDOMRenderConfig(editor);
    const parentElementAppend = container.append.bind(container);
    $appendNodesToHTML(editor, root, parentElementAppend, selection, domConfig);
    return container;
  });
}

/**
 * Generate an HTML string from the editor's current state (or `selection`
 * if provided).
 *
 * Must be called inside an active editor scope — i.e. `editor.update(...)`,
 * `editor.read(...)`, or `editor.getEditorState().read(callback, {editor})`.
 * The legacy `editor.getEditorState().read(callback)` call (without the
 * `{editor}` option) does not set an active editor and is not supported;
 * `editor.read(...)` is the drop-in replacement.
 */
export function $generateHtmlFromNodes(
  editor: LexicalEditor,
  selection: BaseSelection | null = null,
): string {
  if (
    typeof document === 'undefined' ||
    (typeof window === 'undefined' && typeof global.window === 'undefined')
  ) {
    invariant(
      false,
      'To use $generateHtmlFromNodes in headless mode please initialize a headless browser implementation such as JSDom or use withDOM from @lexical/headless/dom before calling this function.',
    );
  }
  // BC: $setTextContent now requires an active-editor scope (added in #8519).
  // If the caller is in a legacy `editorState.read(cb)` scope (no active editor),
  // establish one via internal API.
  $assumeActiveEditor(editor);
  return $generateDOMFromNodes(
    $getDocument().createElement('div'),
    selection,
    editor,
  ).innerHTML;
}

/**
 * A `<br>` that is the last (or only) child of a block element is not rendered
 * by browsers, so both HTML importers drop it — see `isLastChildInBlockNode`
 * and `isOnlyChildInBlockNode`. The reconciler works around that in the live
 * DOM by appending a managed terminator `<br>` after a trailing LineBreakNode
 * (`ElementDOMSlot.insertManagedLineBreak`); exported HTML had no equivalent,
 * so `<p>a<br></p>` rendered as a single line and re-imported without the
 * LineBreakNode at all.
 *
 * Emit the same terminator here, marked with the same
 * `data-lexical-managed-linebreak` attribute the reconciler uses, so exported
 * HTML and a scrape of the live DOM describe a trailing break identically and
 * a consumer can tell the terminator apart from authored content. The
 * importers drop it and keep the authored break, which makes the export/import
 * round trip lossless without relaxing the rendering-faithful import rules —
 * they match on position, so the marker is metadata rather than load-bearing
 * and a sanitizer that strips it changes nothing.
 */
function $appendTerminatingLineBreak(
  element: HTMLElement | DocumentFragment,
  lastIncludedChild: null | LexicalNode,
): void {
  const lastChild = element.lastChild;
  if (
    $isLineBreakNode(lastIncludedChild) &&
    isHTMLElement(element) &&
    isBlockDomNode(element) &&
    lastChild !== null &&
    lastChild.nodeName === 'BR'
  ) {
    const br = $getDocument().createElement('br');
    // Same marker as ElementDOMSlot.insertManagedLineBreak writes in the live DOM.
    br.setAttribute('data-lexical-managed-linebreak', 'true');
    element.append(br);
  }
}

/**
 * @internal For Lexical's own nodes; not public API.
 *
 * Places the DOM each child of a node exports, instead of the export
 * appending it to the node's children in order. A node creates one for each
 * of its exports (see {@link INTERNAL_NodeWithChildPlacement}); @lexical/list
 * uses it to put a nested-list wrapper's output in the `<li>` of the item
 * before it. The export still walks, includes and exports every child exactly
 * as without it (each child's `$shouldInclude`, `$shouldExclude`, `$exportDOM`
 * and `after` run once, in order); only where the result goes changes.
 */
export interface INTERNAL_DOMExportChildPlacement {
  /**
   * Called in place of appending `child`'s DOM to the node's children, at the
   * point the export would append it: `dom` is the child's element when the
   * export includes it (`exported`; before its `after` runs when it is an
   * HTMLElement, after when it is a DocumentFragment), else the fragment of
   * what its children exported. `append` appends where the export would
   * have. Not called for a child that exports no element.
   */
  $append(
    child: LexicalNode,
    dom: HTMLElement | DocumentFragment | Text,
    exported: boolean,
    append: (node: Node) => void,
  ): void;
  /**
   * Called once at the end of each child's export, whether it appended DOM
   * or not: `result` is what the export put in place of the child's element
   * (its element, or what its `after` replaced it with) when it includes the
   * child, else null.
   */
  $done(
    child: LexicalNode,
    result: HTMLElement | DocumentFragment | Text | null,
  ): void;
}

/**
 * @internal A node that places its children's DOM itself. The export asks the
 * node rather than its `exportDOM` output, so an export override or a
 * subclass that builds its own output keeps the placement.
 */
export interface INTERNAL_NodeWithChildPlacement {
  INTERNAL_createChildPlacement(): INTERNAL_DOMExportChildPlacement;
}

function createChildPlacement(
  node: LexicalNode,
): INTERNAL_DOMExportChildPlacement | undefined {
  const withPlacement = node as Partial<INTERNAL_NodeWithChildPlacement>;
  return typeof withPlacement.INTERNAL_createChildPlacement === 'function'
    ? withPlacement.INTERNAL_createChildPlacement()
    : undefined;
}

function $appendNodesToHTML(
  editor: LexicalEditor,
  currentNode: LexicalNode,
  parentElementAppend: (element: Node) => void,
  selection: BaseSelection | null = null,
  domConfig: EditorDOMRenderConfig = $getEditorDOMRenderConfig(editor),
  placement?: INTERNAL_DOMExportChildPlacement,
): boolean {
  let shouldInclude = domConfig.$shouldInclude(currentNode, selection, editor);
  const shouldExclude = domConfig.$shouldExclude(
    currentNode,
    selection,
    editor,
  );
  let target = currentNode;

  if (selection !== null && $isTextNode(currentNode)) {
    target = $sliceSelectedTextNodeContent(selection, currentNode, 'clone');
  }
  const exportProps = domConfig.$exportDOM(target, editor);
  const {element, after, append, $getChildNodes} = exportProps;

  if (!element) {
    if (placement !== undefined) {
      placement.$done(currentNode, null);
    }
    return false;
  }

  const fragment = $getDocument().createDocumentFragment();
  const children = $getChildNodes
    ? $getChildNodes()
    : $isElementNode(target)
      ? target.getChildren()
      : [];

  // Mirrors the clipboard JSON path: an element host in a NodeSelection
  // (e.g. a Card promoted whole-host from a chrome click) recurses into its
  // children with a null selection so the whole subtree serializes even when
  // none of the children are in the outer selection themselves — the old
  // shell-only output made cut silently lossy. Only a whole-host
  // NodeSelection promotes: a partial RangeSelection that happens to contain
  // the host must keep slicing/excluding per child, or a drag into the
  // host's interior would over-export unselected content.
  const childSelection =
    shouldInclude && $isNodeSelection(selection) && $isElementNode(currentNode)
      ? null
      : selection;
  const fragmentAppend = fragment.append.bind(fragment);
  let lastIncludedChild: null | LexicalNode = null;
  const childPlacement = createChildPlacement(currentNode);
  for (const childNode of children) {
    const shouldIncludeChild = $appendNodesToHTML(
      editor,
      childNode,
      fragmentAppend,
      childSelection,
      domConfig,
      childPlacement,
    );

    if (shouldIncludeChild) {
      lastIncludedChild = childNode;
    }

    if (
      !shouldInclude &&
      shouldIncludeChild &&
      domConfig.$extractWithChild(
        currentNode,
        childNode,
        selection,
        'html',
        editor,
      )
    ) {
      shouldInclude = true;
    }
  }

  let result: null | HTMLElement | DocumentFragment | Text = null;
  if (shouldInclude && !shouldExclude) {
    result = element;
    if (isHTMLElement(element) || isDocumentFragment(element)) {
      if (append) {
        append(fragment);
      } else {
        element.append(fragment);
      }
      $appendTerminatingLineBreak(element, lastIncludedChild);
    }
    if (isDocumentFragment(element)) {
      // Resolve `after` before handing the fragment to the parent: appending a
      // DocumentFragment moves its children out and leaves it empty, so a
      // replacement written into it afterwards would land in a detached,
      // already-drained fragment and never reach the output.
      if (after) {
        const newElement = after.call(target, element);
        if (newElement) {
          element.replaceChildren(newElement);
        }
      }
      if (placement !== undefined) {
        placement.$append(currentNode, element, true, parentElementAppend);
      } else {
        parentElementAppend(element);
      }
    } else {
      // An HTMLElement has to be in the tree first so replaceWith() can swap
      // it in place.
      if (placement !== undefined) {
        placement.$append(currentNode, element, true, parentElementAppend);
      } else {
        parentElementAppend(element);
      }
      if (after) {
        const newElement = after.call(target, element);
        if (newElement) {
          element.replaceWith(newElement);
          result = newElement;
        }
      }
    }
  } else if (placement !== undefined) {
    placement.$append(currentNode, fragment, false, parentElementAppend);
  } else {
    parentElementAppend(fragment);
  }
  if (placement !== undefined) {
    placement.$done(currentNode, result);
  }

  return shouldInclude;
}

/**
 * Serialize a single node (and its subtree) into `parentElement`, the same way
 * the top-level HTML exporter serializes the nodes it walks. Slots are not part
 * of any node's child list and — like {@link LexicalNode.exportJSON} vs
 * `exportDOM` for NodeState — are intentionally NOT auto-serialized to HTML;
 * a host node opts in by calling this from its own `exportDOM`, e.g. to render
 * each slot value into a `data-lexical-slot` wrapper.
 */
export function $appendNodeToHTML(
  editor: LexicalEditor,
  node: LexicalNode,
  parentElement: HTMLElement | DocumentFragment,
  selection: BaseSelection | null = null,
): boolean {
  return $appendNodesToHTML(
    editor,
    node,
    parentElement.append.bind(parentElement),
    selection,
    // Resolve through the session so disabledForSession / export-only
    // overrides apply to slot subtrees the same way they apply to the
    // sibling content the outer exporter walks.
    $getSessionDOMRenderConfig(editor),
  );
}

function getConversionFunction(
  domNode: Node,
  editor: LexicalEditor,
): DOMConversionFn | null {
  const {nodeName} = domNode;

  const cachedConversions = editor._htmlConversions.get(nodeName.toLowerCase());

  let currentConversion: DOMConversion | null = null;

  if (cachedConversions !== undefined) {
    for (const cachedConversion of cachedConversions) {
      const domConversion = cachedConversion(domNode);
      if (
        domConversion !== null &&
        (currentConversion === null ||
          // Given equal priority, prefer the last registered importer
          // which is typically an application custom node or HTMLConfig['import']
          (currentConversion.priority || 0) <= (domConversion.priority || 0))
      ) {
        currentConversion = domConversion;
      }
    }
  }

  return currentConversion !== null ? currentConversion.conversion : null;
}

function $createNodesFromDOM(
  node: Node,
  editor: LexicalEditor,
  allArtificialNodes: ArtificialNode__DO_NOT_USE[],
  hasBlockAncestorLexicalNode: boolean,
  forChildMap: Map<string, DOMChildConversion> = new Map(),
  parentLexicalNode?: LexicalNode | null | undefined,
): LexicalNode[] {
  const lexicalNodes: LexicalNode[] = [];

  if (IGNORE_TAGS.has(node.nodeName)) {
    return lexicalNodes;
  }

  let currentLexicalNode = null;
  const transformFunction = getConversionFunction(node, editor);
  const transformOutput = transformFunction
    ? transformFunction(node as HTMLElement)
    : null;
  let postTransform = null;

  if (transformOutput !== null) {
    postTransform = transformOutput.after;
    const transformNodes = transformOutput.node;
    currentLexicalNode = Array.isArray(transformNodes)
      ? transformNodes[transformNodes.length - 1]
      : transformNodes;

    if (currentLexicalNode !== null) {
      for (const [, forChildFunction] of forChildMap) {
        currentLexicalNode = forChildFunction(
          currentLexicalNode,
          parentLexicalNode,
        );

        if (!currentLexicalNode) {
          break;
        }
      }

      if (currentLexicalNode) {
        // A converter's nodes can be as many as the text it converts has
        // lines, past the number of arguments a call can take.
        if (Array.isArray(transformNodes)) {
          for (const transformNode of transformNodes) {
            lexicalNodes.push(transformNode);
          }
        } else {
          lexicalNodes.push(currentLexicalNode);
        }
      }
    }

    if (transformOutput.forChild != null) {
      // Keep the conversions of every enclosing element. Keyed by tag name,
      // a <span> inside a <span> would otherwise replace its parent's, and
      // the text would lose the formats the outer span set.
      const forChild = transformOutput.forChild;
      const enclosingForChild = forChildMap.get(node.nodeName);
      forChildMap.set(
        node.nodeName,
        enclosingForChild
          ? (lexicalNode, parentNode) => {
              const result = enclosingForChild(lexicalNode, parentNode);
              return result ? forChild(result, parentNode) : result;
            }
          : forChild,
      );
    }
  }

  // If the DOM node doesn't have a transformer, we don't know what
  // to do with it but we still need to process any childNodes.
  const children = node.childNodes;
  let childLexicalNodes = [];

  const hasBlockAncestorLexicalNodeForChildren =
    currentLexicalNode != null && $isRootOrShadowRoot(currentLexicalNode)
      ? false
      : (currentLexicalNode != null &&
          $isBlockElementNode(currentLexicalNode)) ||
        hasBlockAncestorLexicalNode;

  for (let i = 0; i < children.length; i++) {
    for (const childLexicalNode of $createNodesFromDOM(
      children[i],
      editor,
      allArtificialNodes,
      hasBlockAncestorLexicalNodeForChildren,
      new Map(forChildMap),
      currentLexicalNode,
    )) {
      childLexicalNodes.push(childLexicalNode);
    }
  }

  if (postTransform != null) {
    childLexicalNodes = postTransform(childLexicalNodes);
  }

  if (isBlockDomNode(node)) {
    if (!hasBlockAncestorLexicalNodeForChildren) {
      childLexicalNodes = $wrapContinuousInlines(
        node,
        childLexicalNodes,
        $createParagraphNode,
      );
    } else {
      childLexicalNodes = $wrapContinuousInlines(
        node,
        childLexicalNodes,
        () => {
          const artificialNode = new ArtificialNode__DO_NOT_USE();
          allArtificialNodes.push(artificialNode);
          return artificialNode;
        },
      );
    }
  }

  if (currentLexicalNode == null) {
    if (childLexicalNodes.length > 0) {
      // If it hasn't been converted to a LexicalNode, we hoist its children
      // up to the same level as it.
      for (const childNode of childLexicalNodes) {
        lexicalNodes.push(childNode);
      }
    } else {
      if (isBlockDomNode(node) && isDomNodeBetweenTwoInlineNodes(node)) {
        // Empty block dom node that hasnt been converted, we replace it with a linebreak if its between inline nodes
        lexicalNodes.push($createLineBreakNode());
      }
    }
  } else {
    if ($isElementNode(currentLexicalNode)) {
      // If the current node is a ElementNode after conversion,
      // we can append all the children to it.
      $appendAll(currentLexicalNode, childLexicalNodes);
    }
  }

  return lexicalNodes;
}

function $wrapContinuousInlines(
  domNode: Node,
  nodes: LexicalNode[],
  createWrapperFn: () => ElementNode,
): LexicalNode[] {
  const textAlign = (domNode as HTMLElement).style
    .textAlign as ElementFormatType;
  const out: LexicalNode[] = [];
  let continuousInlines: LexicalNode[] = [];
  // wrap contiguous inline child nodes in para
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if ($isBlockElementNode(node)) {
      if (textAlign && !node.getFormat()) {
        node.setFormat(textAlign);
      }
      out.push(node);
    } else {
      continuousInlines.push(node);
      if (
        i === nodes.length - 1 ||
        (i < nodes.length - 1 && $isBlockElementNode(nodes[i + 1]))
      ) {
        const wrapper = createWrapperFn();
        wrapper.setFormat(textAlign);
        $appendAll(wrapper, continuousInlines);
        out.push(wrapper);
        continuousInlines = [];
      }
    }
  }
  return out;
}

function $unwrapArtificialNodes(
  allArtificialNodes: ArtificialNode__DO_NOT_USE[],
) {
  // Replace artificial node with its children, inserting a linebreak
  // between adjacent artificial nodes
  for (const node of allArtificialNodes) {
    if (
      node.getParent() &&
      node.getNextSibling() instanceof ArtificialNode__DO_NOT_USE
    ) {
      node.insertAfter($createLineBreakNode());
    }
  }
  for (const node of allArtificialNodes) {
    const parent = node.getParent();
    if (parent) {
      parent.splice(node.getIndexWithinParent(), 1, node.getChildren());
    }
  }
}

function isDomNodeBetweenTwoInlineNodes(node: Node): boolean {
  if (node.nextSibling == null || node.previousSibling == null) {
    return false;
  }
  return (
    isInlineDomNode(node.nextSibling) && isInlineDomNode(node.previousSibling)
  );
}
