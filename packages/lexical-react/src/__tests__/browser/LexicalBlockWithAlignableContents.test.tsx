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
import {DecoratorBlockNode} from '@lexical/react/LexicalDecoratorBlockNode';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
  FORMAT_ELEMENT_COMMAND,
} from 'lexical';
import {act, type JSX} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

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

function AlignButton() {
  const [editor] = useLexicalComposerContext();
  return (
    <button
      onMouseDown={event => event.preventDefault()}
      onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center')}>
      Center
    </button>
  );
}

async function mount() {
  const errors: Error[] = [];
  const extension = defineExtension({
    $initialEditorState: () => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('before')),
        $createHorizontalRuleNode(),
        $create(EmbedNode),
        $create(EmbedNode),
        $createParagraphNode().append($createTextNode('after')),
      );
    },
    dependencies: [RichTextExtension, HorizontalRuleExtension],
    name: 'test/align-embed',
    nodes: [EmbedNode],
    onError: error => {
      errors.push(error);
    },
  });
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
        <AlignButton />
      </LexicalExtensionComposer>,
    );
  });
  await expect.poll(() => container.querySelectorAll('.embed').length).toBe(2);
  const textAlign = () =>
    Array.from(
      container.querySelectorAll('p, .embed'),
      element => getComputedStyle(element).textAlign,
    );
  return {container, errors, textAlign};
}

test('centers everything after select all with a horizontal rule', async () => {
  const {container, errors, textAlign} = await mount();
  await act(() => userEvent.click(container.querySelector('p')!));
  await act(() => userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}'));
  await expect
    .poll(() => container.querySelectorAll('.focused').length)
    .toBe(2);
  await act(() => userEvent.click(container.querySelector('button')!));
  await expect
    .poll(textAlign)
    .toEqual(['center', 'center', 'center', 'center']);
  expect(errors).toEqual([]);
});

test('centers both embeds selected with Shift+click', async () => {
  const {container, textAlign} = await mount();
  const [first, second] = container.querySelectorAll('.embed');
  await act(() => userEvent.click(first));
  await act(() => userEvent.click(second, {modifiers: ['Shift']}));
  await expect
    .poll(() => container.querySelectorAll('.focused').length)
    .toBe(2);
  await act(() => userEvent.click(container.querySelector('button')!));
  await expect.poll(textAlign).toEqual(['start', 'center', 'center', 'start']);
});
