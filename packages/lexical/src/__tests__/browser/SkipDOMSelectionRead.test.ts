/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  SKIP_DOM_SELECTION_TAG,
  TextNode,
} from 'lexical';
import {assert, expect, onTestFinished, test, vi} from 'vitest';

function mount(realm: 'document' | 'shadow' | 'iframe' = 'document') {
  const host = document.createElement(realm === 'iframe' ? 'iframe' : 'div');
  document.body.appendChild(host);
  const parent =
    host instanceof HTMLIFrameElement
      ? host.contentDocument!.body
      : realm === 'shadow'
        ? host.attachShadow({mode: 'open'})
        : host;
  const root = parent.ownerDocument.createElement('div');
  root.contentEditable = 'true';
  parent.appendChild(root);
  const editor = buildEditorFromExtensions();
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('Hello world')),
      );
    },
    {discrete: true},
  );
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    host.remove();
  });
  const native = root.ownerDocument.defaultView!.getSelection()!;
  native.removeAllRanges();
  const text = root.querySelector('[data-lexical-text]')!.firstChild!;
  return {editor, native, root, text};
}

test.each(['document', 'shadow', 'iframe'] as const)(
  'initial transform registration can avoid reading an empty native selection in %s',
  realm => {
    const {editor, native, root} = mount(realm);
    const spies = (
      ['anchorNode', 'focusNode', 'type', 'rangeCount'] as const
    ).map(property => vi.spyOn(native, property, 'get'));
    onTestFinished(() => spies.forEach(spy => spy.mockRestore()));
    let unregister = () => {};
    editor.update(
      () => {
        unregister = editor.registerNodeTransform(TextNode, node => {
          node.setTextContent('Initialized');
        });
      },
      {
        discrete: true,
        skipDOMSelectionRead: true,
        tag: SKIP_DOM_SELECTION_TAG,
      },
    );
    const reads = spies.map(spy => spy.mock.calls.length);
    spies.forEach(spy => spy.mockRestore());
    unregister();
    expect(root.textContent).toBe('Initialized');
    expect(editor.read('latest', $getSelection)).toBe(null);
    expect(root.ownerDocument.activeElement).not.toBe(root);
    expect(reads).toEqual([0, 0, 0, 0]);
  },
);

test.each([false, true])(
  'an ordinary update still imports a native selection after opt-out: %s',
  initialize => {
    const {editor, native, text} = mount();
    if (initialize) {
      editor.update(() => {}, {
        discrete: true,
        skipDOMSelectionRead: true,
        tag: SKIP_DOM_SELECTION_TAG,
      });
    }
    native.setBaseAndExtent(text, 1, text, 4);
    editor.update(() => {}, {discrete: true});
    editor.read('latest', () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect([selection.anchor.offset, selection.focus.offset]).toEqual([1, 4]);
    });
  },
);

test('opt-out leaves an unreported native selection out of the model', () => {
  const {editor, native, text} = mount();
  native.setBaseAndExtent(text, 1, text, 4);
  editor.update(() => {}, {
    discrete: true,
    skipDOMSelectionRead: true,
    tag: SKIP_DOM_SELECTION_TAG,
  });
  expect(editor.read('latest', $getSelection)).toBe(null);
  expect(native.toString()).toBe('ell');
});

test.each([
  [1, 4],
  [4, 1],
])('opt-out clones the existing model selection (%i, %i)', (start, end) => {
  const {editor, native, text} = mount();
  editor.update(
    () => {
      $getRoot().getAllTextNodes()[0].select(start, end);
    },
    {discrete: true},
  );
  const previous = editor.read('latest', $getSelection);
  native.setBaseAndExtent(text, 0, text, 0);
  editor.update(
    () => {
      $getRoot().getAllTextNodes()[0].toggleFormat('bold');
    },
    {
      discrete: true,
      skipDOMSelectionRead: true,
      tag: SKIP_DOM_SELECTION_TAG,
    },
  );
  editor.read('latest', () => {
    const selection = $getSelection();
    assert($isRangeSelection(selection));
    expect(selection).not.toBe(previous);
    expect([selection.anchor.offset, selection.focus.offset]).toEqual([
      start,
      end,
    ]);
  });
});
