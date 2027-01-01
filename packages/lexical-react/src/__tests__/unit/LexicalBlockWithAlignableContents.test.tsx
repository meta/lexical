/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createHorizontalRuleNode,
  HorizontalRuleExtension,
} from '@lexical/extension';
import {BlockWithAlignableContents} from '@lexical/react/LexicalBlockWithAlignableContents';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {
  $isDecoratorBlockNode,
  DecoratorBlockNode,
} from '@lexical/react/LexicalDecoratorBlockNode';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $setSelection,
  DecoratorNode,
  defineExtension,
  FORMAT_ELEMENT_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';
import {act, type JSX} from 'react';
import {createRoot} from 'react-dom/client';
import {assert, describe, expect, onTestFinished, test} from 'vitest';

class EmbedNode extends DecoratorBlockNode {
  $config() {
    return this.config('test-embed', {extends: DecoratorBlockNode});
  }
  decorate(): JSX.Element {
    return (
      <BlockWithAlignableContents
        className={{base: 'embed', focus: 'focused'}}
        format={this.getFormat()}
        nodeKey={this.getKey()}>
        embed
      </BlockWithAlignableContents>
    );
  }
}

class InlineImageNode extends DecoratorNode<null> {
  $config() {
    return this.config('test-inline-image', {extends: DecoratorNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): false {
    return false;
  }
  decorate(): null {
    return null;
  }
}

function $createTextParagraph(text: string) {
  return $createParagraphNode().append($createTextNode(text));
}

async function alignCenter(
  $createNodes: () => LexicalNode[],
  $select: () => void,
) {
  const extension = defineExtension({
    dependencies: [RichTextExtension, HorizontalRuleExtension],
    name: 'test/align-embed',
    nodes: [EmbedNode, InlineImageNode],
    onError: error => {
      throw error;
    },
  });
  let editor: LexicalEditor | undefined;
  function CaptureEditor() {
    [editor] = useLexicalComposerContext();
    return null;
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const reactRoot = createRoot(container);
  onTestFinished(async () => {
    await act(async () => reactRoot.unmount());
    container.remove();
  });
  await act(async () => {
    reactRoot.render(
      <LexicalExtensionComposer extension={extension}>
        <CaptureEditor />
      </LexicalExtensionComposer>,
    );
  });
  assert(editor !== undefined);
  const mounted = editor;
  for (const $update of [
    () => {
      $getRoot()
        .clear()
        .append(...$createNodes());
    },
    $select,
    () => {
      mounted.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center');
    },
  ]) {
    await act(async () => mounted.update($update, {discrete: true}));
  }
  return mounted.read(() =>
    $getRoot()
      .getChildren()
      .map(node => [
        node.getType(),
        $isDecoratorBlockNode(node)
          ? node.getFormat()
          : $isElementNode(node)
            ? node.getFormatType()
            : null,
      ]),
  );
}

describe('BlockWithAlignableContents', () => {
  test('aligns a range that also holds a horizontal rule', async () => {
    expect(
      await alignCenter(
        () => [
          $createTextParagraph('before'),
          $createHorizontalRuleNode(),
          $create(EmbedNode),
          $createTextParagraph('after'),
        ],
        () => {
          $getRoot().select(0, $getRoot().getChildrenSize());
        },
      ),
    ).toEqual([
      ['paragraph', 'center'],
      ['horizontalrule', null],
      ['test-embed', 'center'],
      ['paragraph', 'center'],
    ]);
  });

  test('aligns every embed in a node selection', async () => {
    expect(
      await alignCenter(
        () => [$create(EmbedNode), $create(EmbedNode), $create(EmbedNode)],
        () => {
          const selection = $createNodeSelection();
          for (const key of $getRoot().getChildrenKeys().slice(0, 2)) {
            selection.add(key);
          }
          $setSelection(selection);
        },
      ),
    ).toEqual([
      ['test-embed', 'center'],
      ['test-embed', 'center'],
      ['test-embed', ''],
    ]);
  });

  test('aligns the paragraph of an inline image in a node selection', async () => {
    let imageKey: NodeKey;
    expect(
      await alignCenter(
        () => {
          const image = $create(InlineImageNode);
          imageKey = image.getKey();
          return [$createParagraphNode().append(image), $create(EmbedNode)];
        },
        () => {
          const selection = $createNodeSelection();
          selection.add(imageKey);
          selection.add($getRoot().getLastChildOrThrow().getKey());
          $setSelection(selection);
        },
      ),
    ).toEqual([
      ['paragraph', 'center'],
      ['test-embed', 'center'],
    ]);
  });
});
