/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $applyNodeReplacement,
  $getDocument,
  defineExtension,
  type EditorConfig,
  ElementNode,
  type LexicalNode,
  type RangeSelection,
  type SerializedElementNode,
} from 'lexical';

/**
 * The serialized form of an {@link OverflowNode}.
 */
export type SerializedOverflowNode = SerializedElementNode;

/**
 * The node `CharacterLimitPlugin` wraps around the content past its
 * `maxLength`. It renders a `<span>` with the `characterLimit` theme class,
 * removes itself when it becomes empty, and is left out of copies, where its
 * content takes its place.
 *
 * @noInheritDoc
 */
export class OverflowNode extends ElementNode {
  /** @internal */
  $config() {
    return this.config('overflow', {
      $transform(node: OverflowNode) {
        if (node.isEmpty()) {
          node.remove();
        }
      },
      extends: ElementNode,
    });
  }

  createDOM(config: EditorConfig): HTMLElement {
    const div = $getDocument().createElement('span');
    const className = config.theme.characterLimit;
    if (typeof className === 'string') {
      div.className = className;
    }
    return div;
  }

  updateDOM(prevNode: this, dom: HTMLElement): boolean {
    return false;
  }

  insertNewAfter(
    selection: RangeSelection,
    restoreSelection = true,
  ): null | LexicalNode {
    const parent = this.getParentOrThrow();
    return parent.insertNewAfter(selection, restoreSelection);
  }

  excludeFromCopy(): boolean {
    return true;
  }
}

/**
 * Generates an OverflowNode, which wraps the content past the character limit
 * so it can be styled.
 * @returns The OverflowNode.
 */
export function $createOverflowNode(): OverflowNode {
  return $applyNodeReplacement(new OverflowNode());
}

/**
 * Determines if node is an OverflowNode.
 * @param node - The node to be checked.
 * @returns true if node is an OverflowNode, false otherwise.
 */
export function $isOverflowNode(
  node: LexicalNode | null | undefined,
): node is OverflowNode {
  return node instanceof OverflowNode;
}

/**
 * Configures {@link OverflowNode}
 */
export const OverflowExtension = defineExtension({
  name: '@lexical/overflow',
  nodes: () => [OverflowNode],
});
