/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The test-only node classes of list items that hold blocks (see
// listItemBlocks.ts), and the replacements that register them. No harness
// import: browser tests import these through the catalog.
import {BlockListItemNode, ListItemNode, ListNode} from '@lexical/list';
import {
  $create,
  $getDocument,
  ElementNode,
  type LexicalNode,
  type LexicalNodeReplacement,
} from 'lexical';

export class TestListItemBodyNode extends ElementNode {
  /** @internal */
  $config() {
    return this.config('listitem-body', {
      children: 'block',
      extends: ElementNode,
    });
  }

  isShadowRoot(): true {
    return true;
  }

  createDOM(): HTMLElement {
    return $getDocument().createElement('div');
  }

  updateDOM(): false {
    return false;
  }

  canBeEmpty(): false {
    return false;
  }
}

export function $createTestListItemBodyNode(): TestListItemBodyNode {
  return $create(TestListItemBodyNode);
}

export function $isTestListItemBodyNode(
  node: LexicalNode | null | undefined,
): node is TestListItemBodyNode {
  return node instanceof TestListItemBodyNode;
}

/**
 * meta/lexical#10141's list item: its text inline, then its nested list or
 * a body (`children: ['inline', ListNode, ListItemBodyNode]`).
 */
export class TestBodyListItemNode extends ListItemNode {
  /** @internal */
  $config() {
    return this.config('listitem', {
      children: ['inline', ListNode, TestListItemBodyNode],
      extends: ListItemNode,
    });
  }
}

/** The replacement that makes an editor's list items A (#10141's) items. */
export const A_ITEM_REPLACEMENT: LexicalNodeReplacement = {
  replace: ListItemNode,
  with: (node: ListItemNode) =>
    new TestBodyListItemNode(node.__value, node.__checked),
  withKlass: TestBodyListItemNode,
};

/**
 * The replacement that makes an editor's list items A′ items
 * (`BlockListItemNode`), as ListItemBlocksExtension registers it.
 */
export const BLOCK_ITEM_REPLACEMENT: LexicalNodeReplacement = {
  replace: ListItemNode,
  with: (node: ListItemNode) =>
    new BlockListItemNode(node.__value, node.__checked),
  withKlass: BlockListItemNode,
};
