/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * A drop whose insert fails keeps the dragged text. It must not be left to the
 * browser, which deletes the dragged text before it inserts, or to the editor
 * around a nested one (an image's caption). jsdom has neither drop.
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  DecoratorNode,
  type LexicalEditor,
  type LexicalNode,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
} from 'lexical';
import {assert, beforeEach, expect, onTestFinished, test, vi} from 'vitest';
import {commands} from 'vitest/browser';

class CaptionedImageNode extends DecoratorNode<null> {
  $config() {
    return this.config('test_captioned_image', {extends: DecoratorNode});
  }
  createDOM(): HTMLElement {
    const dom = document.createElement('div');
    dom.contentEditable = 'false';
    dom.className = 'image';
    return dom;
  }
  updateDOM(): false {
    return false;
  }
  isInline(): false {
    return false;
  }
  decorate(): null {
    return null;
  }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function mount(
  host: HTMLElement,
  $children: () => LexicalNode[],
  parentEditor?: LexicalEditor,
) {
  const errors: string[] = [];
  const root = document.createElement('div');
  root.contentEditable = 'true';
  host.append(root);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot()
          .clear()
          .append(...$children());
      },
      dependencies: [RichTextExtension],
      name: parentEditor ? 'nested' : 'host',
      namespace: 'drop',
      nodes: [CaptionedImageNode],
      onError: error => {
        errors.push(error.message);
      },
      parentEditor,
    }),
  );
  editor.setRootElement(root);
  onTestFinished(() => editor.dispose());
  return {
    editor,
    errors,
    root,
    text: () => editor.read(() => $getRoot().getTextContent()),
  };
}

const $paragraph = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

function failInserts(editor: LexicalEditor) {
  editor.registerCommand(
    SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
    ({selection}) => {
      assert($isRangeSelection(selection), 'a range');
      selection.removeText();
      throw new Error('insert failed');
    },
    COMMAND_PRIORITY_HIGH,
  );
}

/** Drags `dragme`, without a plain-text version, into the text of `target`. */
async function drag(
  source: ReturnType<typeof mount>,
  frame: HTMLElement,
  target: HTMLElement,
) {
  source.editor.update(
    () => {
      $getRoot().getAllTextNodes()[0].select(0, 6);
    },
    {discrete: true},
  );
  source.root.focus();
  // After the editor's own listener, which writes the data.
  source.root.addEventListener('dragstart', event => {
    assert(event.dataTransfer !== null, 'a DataTransfer');
    event.dataTransfer.clearData('text/plain');
  });
  const dropped = vi.fn();
  frame.addEventListener('drop', dropped);
  const box = frame.getBoundingClientRect();
  const center = (element: Element): [number, number] => {
    const rect = element.getBoundingClientRect();
    return [
      Math.min(rect.width / 2, 25) + rect.x - box.x,
      rect.height / 2 + rect.y - box.y,
    ];
  };
  const from = source.root.querySelector('span');
  const to = target.querySelector('span');
  assert(from !== null && to !== null, 'the text');
  const [x, y] = center(from);
  await commands.mouseDrag(
    '#frame',
    [[x, y], [x + 10, y + 5], center(to), center(to)],
    {hold: 200},
  );
  await vi.waitFor(() => expect(dropped).toHaveBeenCalled());
}

function createFrame() {
  const frame = document.createElement('div');
  frame.id = 'frame';
  frame.style.cssText = 'font: 20px monospace; padding: 20px; width: 500px';
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  return frame;
}

test('a drop that fails in the same editor keeps the dragged text', async () => {
  const frame = createFrame();
  const host = mount(frame, () => [
    $paragraph('dragme stays'),
    $paragraph('target'),
  ]);
  failInserts(host.editor);
  await drag(host, frame, host.root.querySelectorAll('p')[1]);
  expect(host.errors).toEqual(['insert failed']);
  expect(host.text()).toBe('dragme stays\n\ntarget');
});

test("a drop that fails in an image's caption keeps the dragged text", async () => {
  const frame = createFrame();
  const host = mount(frame, () => [
    $paragraph('dragme stays'),
    $create(CaptionedImageNode),
  ]);
  const image = host.root.querySelector<HTMLElement>('.image');
  assert(image !== null, 'an image');
  const caption = mount(image, () => [$paragraph('caption')], host.editor);
  failInserts(caption.editor);
  await drag(host, frame, caption.root);
  expect(host.text()).toBe('dragme stays\n\n');
  expect(caption.text()).toBe('caption');
  expect([host.errors, caption.errors]).toEqual([[], ['insert failed']]);
});
