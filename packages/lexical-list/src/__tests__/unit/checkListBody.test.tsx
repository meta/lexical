/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {
  $createListItemBodyNode,
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  CheckListExtension,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {invariant} from 'lexical/src/__tests__/utils';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

/*
 * A check item with a body has its box on its first line, beside its text:
 * a click in the strip beside its body does not toggle it.
 */
describe('a check item with a body toggles from its first line only', () => {
  const originalGetComputedStyle = window.getComputedStyle;
  beforeAll(() => {
    // jsdom has no computed style for pseudo-elements: a 16px box.
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element: Element, pseudoElement?: string | null) => {
        if (pseudoElement === '::before') {
          return {width: '16px'} as unknown as CSSStyleDeclaration;
        }
        return originalGetComputedStyle.call(window, element, pseudoElement);
      },
    );
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  let container: HTMLDivElement;
  let rootElement: HTMLDivElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    rootElement = document.createElement('div');
    rootElement.contentEditable = 'true';
    container.appendChild(rootElement);
  });
  afterEach(() => {
    document.body.removeChild(container);
  });

  function buildEditor(withBody: boolean, withText = true) {
    const editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: () => {
          const item = $createListItemNode(false);
          if (withText) {
            item.append($createTextNode('task'));
          }
          if (withBody) {
            item.append(
              $createListItemBodyNode().append(
                $createParagraphNode().append($createTextNode('details')),
              ),
            );
          }
          $getRoot().append($createListNode('check').append(item));
        },
        dependencies: [CheckListExtension, RichTextExtension],
        name: '[checklist-body-test]',
      }),
    );
    editor.setRootElement(rootElement);
    return editor;
  }

  function readChecked(editor: ReturnType<typeof buildEditor>): boolean {
    return editor.read(() => {
      const list = $getRoot().getFirstChildOrThrow();
      invariant($isListNode(list), 'Expected a ListNode at root');
      const item = list.getFirstChildOrThrow();
      invariant($isListItemNode(item), 'Expected a ListItemNode');
      return item.getChecked() === true;
    });
  }

  function click(clientY: number) {
    const li = rootElement.querySelector('li');
    invariant(li !== null, 'No <li>');
    li.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY,
      }),
    );
  }

  function placeBody(top: number) {
    const body = rootElement.querySelector('li > div');
    invariant(body !== null, 'No body element');
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue({
      bottom: top + 60,
      height: 60,
      left: 0,
      right: 200,
      toJSON: () => ({}),
      top,
      width: 200,
      x: 0,
      y: top,
    });
  }

  it('a click beside the first line toggles the item', () => {
    using editor = buildEditor(true);
    placeBody(20);
    click(5);
    expect(readChecked(editor)).toBe(true);
  });

  it('a click beside the body does not', () => {
    using editor = buildEditor(true);
    placeBody(20);
    click(40);
    expect(readChecked(editor)).toBe(false);
  });

  it('an item that holds only a body toggles from the first line of its body', () => {
    using editor = buildEditor(true, false);
    placeBody(0);
    click(12);
    expect(readChecked(editor)).toBe(true);
  });

  it('an item that holds only a body does not toggle from beside its later lines', () => {
    using editor = buildEditor(true, false);
    placeBody(0);
    click(40);
    expect(readChecked(editor)).toBe(false);
  });

  it('a tap beside the body does not toggle the item either', () => {
    using editor = buildEditor(true);
    placeBody(20);
    const li = rootElement.querySelector('li');
    invariant(li !== null, 'No <li>');
    li.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 44,
        pointerType: 'touch',
      }),
    );
    expect(readChecked(editor)).toBe(false);
  });

  it('without a body, a click anywhere in the strip toggles it, as before', () => {
    using editor = buildEditor(false);
    click(40);
    expect(readChecked(editor)).toBe(true);
  });
});
