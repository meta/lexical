/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @ts-check
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as typedoc from 'typedoc';

const SRC = fileURLToPath(new URL('../../../../lexical/src', import.meta.url));

const words = (/** @type {string} */ text) => text.trim().split(/\s+/);

/**
 * The sections of the `lexical` API page, in order. An export goes where its
 * source file goes, unless it's listed by name.
 * `LexicalUtils.ts` covers every topic, so its exports are all listed.
 */
export const GROUPS = [
  {
    description: 'Create and configure an editor, its theme and listeners.',
    files: ['LexicalEditor.ts', 'LexicalEditorState.ts', 'LexicalWarning.ts'],
    names: words(`
      InitialEditorStateType isLexicalEditor
    `),
    title: 'Editor',
  },
  {
    description: 'Package nodes, behavior and configuration together.',
    files: [
      'extension-core/defineExtension.ts',
      'extension-core/safeCast.ts',
      'extension-core/shallowMergeConfig.ts',
      'extension-core/types.ts',
    ],
    names: [],
    title: 'Extensions',
  },
  {
    description: 'Read and change editor state, and tag or follow an update.',
    files: ['LexicalUpdateTags.ts', 'LexicalUpdates.ts'],
    names: words(`
      $addUpdateTag $getEditor $hasUpdateTag $onUpdate EditorReadMode
      EditorSetOptions EditorUpdateOptions
    `),
    title: 'Updates',
  },
  {
    description:
      'Built-in and custom commands, handler priorities and shortcuts.',
    files: ['LexicalCommands.ts', 'LexicalKeyboardShortcuts.ts'],
    names: words(`
      AnyLexicalCommand COMMAND_PRIORITY_BEFORE_CRITICAL
      COMMAND_PRIORITY_BEFORE_EDITOR COMMAND_PRIORITY_BEFORE_HIGH
      COMMAND_PRIORITY_BEFORE_LOW COMMAND_PRIORITY_BEFORE_NORMAL
      COMMAND_PRIORITY_CRITICAL COMMAND_PRIORITY_EDITOR
      COMMAND_PRIORITY_HIGH COMMAND_PRIORITY_LOW COMMAND_PRIORITY_NORMAL
      CommandListener CommandListenerPriority
      CommandListenerPriorityBefore CommandPayloadArgs
      CommandPayloadType isExactShortcutMatch isModifierMatch
      KeyboardEventModifierMask KeyboardEventModifiers LexicalCommand
    `),
    title: 'Commands and keyboard',
  },
  {
    description:
      'Node classes, and finding, creating, checking, copying or replacing nodes.',
    files: [
      'LexicalNode.ts',
      'LexicalStructure.ts',
      'nodes/LexicalDecoratorNode.ts',
      'nodes/LexicalElementNode.ts',
      'nodes/LexicalLineBreakNode.ts',
      'nodes/LexicalParagraphNode.ts',
      'nodes/LexicalRootNode.ts',
      'nodes/LexicalTabNode.ts',
      'nodes/LexicalTextNode.ts',
    ],
    names: words(`
      $applyNodeReplacement $cloneWithProperties
      $cloneWithPropertiesEphemeral $copyNode $create
      $createChildrenArray $deepCopy $findMatchingParent
      $generateNodesFromRawText $getAdjacentNode $getCommonAncestor
      $getCommonAncestorResultBranchOrder $getNearestRootOrShadowRoot
      $getNodeByKey $getNodeByKeyOrThrow $getRoot $hasAncestor
      $isBlockElementNode $isInlineElementOrDecoratorNode $isLeafNode
      $isRootOrShadowRoot $isShadowRootNode $isTokenOrSegmented
      $isTokenOrTab $nodesOfType $splitNode CommonAncestorResult
      CommonAncestorResultAncestor CommonAncestorResultBranch
      CommonAncestorResultDescendant CommonAncestorResultSame
      getRegisteredSubtypeMap Klass KlassConstructor LexicalNodeConfig
      LexicalNodeReplacement OwnStaticNodeConfig removeFromParent
      resetRandomKey ShadowRootNode Transform
    `),
    title: 'Nodes',
  },
  {
    description:
      'Move through the document and split, insert or remove at a position.',
    files: ['caret/LexicalCaret.ts', 'caret/LexicalCaretUtils.ts'],
    names: [],
    title: 'Carets',
  },
  {
    description: 'Read or set the selection, and insert content at it.',
    files: ['LexicalNormalization.ts', 'LexicalSelection.ts'],
    names: words(`
      $isBlockFullySelected $isSelectionCapturedInDecoratorInput
      $needsBlockCursorBeside $selectAll $setCompositionKey
      $setSelection DOMSelectionBoundaryPoints getDOMSelection
      getDOMSelectionFromTarget getDOMSelectionPoints
      getDOMSelectionRange getDOMSelectionRangeAndPoints
      isSelectionCapturedInDecoratorInput isSelectionWithinEditor
    `),
    title: 'Selection',
  },
  {
    description: 'Bold, italic and other formats, and text modes.',
    files: ['LexicalConstants.ts'],
    names: words(`
      $formatText $getEffectiveTextFormat $isInlineFormattable
      $setTextFormat InlineFormattableNode TextFormatType TextModeType
      toggleTextFormatType
    `),
    title: 'Text formatting',
  },
  {
    description: 'Named regions of editable content inside a node.',
    files: ['LexicalSlot.ts'],
    names: words(`
      $markSlotEditable mountSlotContainer SlotChildNode SlotHostNode
      unmountSlotContainer
    `),
    title: 'Slots',
  },
  {
    description:
      'Save and load documents, declare how a node is saved, and store data on nodes.',
    files: [
      'LexicalNodeState.ts',
      'LexicalSchema.ts',
      'LexicalSerializedExport.ts',
    ],
    names: words(`
      $parseSerializedNode CompactSerializedEditorState
      EditorStateToJSONOptions LexicalExportJSON LexicalParseJSON
      LexicalUpdateJSON NODE_STATE_KEY ParsableSerializedEditorState
      ParsableSerializedNode SerializedEditor SerializedEditorState
      SerializedElementNode SerializedLexicalNode
      SerializedLineBreakNode SerializedParagraphNode SerializedPartial
      SerializedPartialNode SerializedRootNode SerializedTabNode
      SerializedTextNode Spread
    `),
    title: 'JSON and node state',
  },
  {
    description:
      'Rendered elements, HTML import and export, shadow roots and iframes.',
    files: ['LexicalDOMSlot.ts', 'LexicalEvents.ts'],
    names: words(`
      $getDocument $getDOMSlot $getDOMTextNode $getEditorDOMRenderConfig
      $getNearestNodeFromDOMNode $getNodeFromDOMNode $isElementDOMSlot
      $isEventFromEmbeddedInput $setDirectionFromDOM $setFormatFromDOM
      buildImportMap DOMChildConversion DOMConversion DOMConversionFn
      DOMConversionMap DOMConversionOutput DOMConversionProp
      DOMConversionPropByTagName DOMConversionTagNameMap DOMExportOutput
      DOMExportOutputMap DOMSlotForNode getActiveElement
      getActiveElementDeep getComposedEventTarget getComposedStaticRange
      getDOMOwnerDocument getDOMShadowRoots getDOMTextNode
      getNearestEditorFromDOMNode getParentElement HTMLConfig
      isBlockDomNode isDocumentFragment isDOMCapturingSelection
      isDOMDocumentNode isDOMNode isDOMShadowRoot isDOMTextNode
      isDOMUnmanaged isHTMLAnchorElement isHTMLElement
      isHTMLTableCellElement isHTMLTableRowElement isInlineDomNode
      isLastChildInBlockNode isOnlyChildInBlockNode setDOMUnmanaged
      SetDOMUnmanagedOptions setNodeIndentFromDOM
    `),
    title: 'DOM and HTML',
  },
  {
    description: 'Platform detection, cleanup, styles and other helpers.',
    files: [
      'LexicalRefCountedRegistry.ts',
      'environment.ts',
      'utils/classNames.ts',
      'utils/mergeRegister.ts',
      'utils/registerEventListener.ts',
      'utils/registerEventListeners.ts',
      'utils/setDOMStyle.ts',
    ],
    names: ['getTextDirection'],
    title: 'Utilities',
  },
];

/**
 * Group the exports of `lexical` by topic instead of by kind (classes,
 * functions and so on), which needs a reader to know what they're looking for.
 *
 * This replaces the finished groups. `@group` tags would leak: a subclass in
 * another package inherits its parent's comment, tags included.
 */
export function load(/** @type {import('typedoc').Application} */ app) {
  app.converter.on(
    typedoc.Converter.EVENT_RESOLVE_END,
    (/** @type {import('typedoc').Context} */ context) => {
      const lexical = context.project
        .getReflectionsByKind(typedoc.ReflectionKind.Module)
        .find(module => /^lexical(?:\/src)?$/.test(module.name));
      if (!(lexical instanceof typedoc.DeclarationReflection)) {
        return;
      }
      const byFile = new Map();
      const byName = new Map();
      lexical.groups = GROUPS.map(({description, files, names, title}) => {
        const group = new typedoc.ReflectionGroup(title, lexical);
        group.description = [{kind: 'text', text: description}];
        files.forEach(file => byFile.set(file, group));
        names.forEach(name => byName.set(name, group));
        return group;
      });
      const problems = [];
      for (const child of lexical.children || []) {
        const [source] = child.sources || [];
        const file = source
          ? path.relative(SRC, source.fullFileName).replace(/\\/g, '/')
          : '';
        const group = byName.get(child.name) || byFile.get(file);
        byName.delete(child.name);
        if (group) {
          group.children.push(child);
        } else {
          problems.push(`${child.name} (${file}) has no group`);
        }
      }
      for (const name of byName.keys()) {
        problems.push(`${name} is listed but not exported`);
      }
      if (problems.length > 0) {
        throw new Error(
          `Update GROUPS in lexical-typedoc-plugin-api-groups:\n${problems.join('\n')}`,
        );
      }
    },
    // After TypeDoc's own grouping.
    -1000,
  );
}
