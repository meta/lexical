/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {
  buildEditorFromExtensions,
  type LexicalEditorWithDispose,
} from '@lexical/extension';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  defineExtension,
  isHTMLElement,
} from 'lexical';
import {afterEach, assert, describe, expect, test, vi} from 'vitest';

describe('Scrolling an element point into view', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  // The editor sits in a scroller 89px down the window, 774px tall and
  // scrolled 500px down; the editor's top is above the window.
  function mountInScroller(editor: LexicalEditorWithDispose) {
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    for (const [name, value] of Object.entries({
      clientHeight: 774,
      scrollHeight: 3000,
    })) {
      Object.defineProperty(scroller, name, {configurable: true, value});
    }
    const root = document.createElement('div');
    scroller.appendChild(root);
    document.body.appendChild(scroller);
    editor.setRootElement(root);
    scroller.scrollTop = 500;
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 89, 1000, 774),
    );
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, -400, 1000, 3000),
    );
    vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    root.tabIndex = 0;
    root.focus();
    expect(document.activeElement).toBe(root);
    return {root, scroller};
  }

  function buildEditor() {
    return buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: () => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append(
                $createTextNode('line'),
                $createLineBreakNode(),
              ),
            );
        },
        name: '[scroll-target-without-box]',
      }),
    );
  }

  function $selectBeforeLineBreak() {
    const paragraph = $getRoot().getFirstChildOrThrow();
    assert($isElementNode(paragraph));
    paragraph.select(1, 1);
  }

  function getLineBreak(root: HTMLElement) {
    const br = root.querySelector('br');
    assert(isHTMLElement(br));
    return br;
  }

  test('does not scroll to an element that renders no box', () => {
    using editor = buildEditor();
    const {root, scroller} = mountInScroller(editor);
    // A stylesheet hides the <br> with `display: none`. An element with no
    // box has no client rects, and its bounding rect is empty at the
    // viewport's origin: above the scroller, but not above the editor.
    const br = getLineBreak(root);
    vi.spyOn(br, 'getClientRects').mockReturnValue([] as never);
    vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 0, 0),
    );

    editor.update($selectBeforeLineBreak, {discrete: true});

    expect(scroller.scrollTop).toBe(500);
  });

  test('still scrolls to a rendered element above the scroller', () => {
    using editor = buildEditor();
    const {root, scroller} = mountInScroller(editor);
    const br = getLineBreak(root);
    const rect = new DOMRect(0, 40, 0, 20);
    vi.spyOn(br, 'getClientRects').mockReturnValue([rect] as never);
    vi.spyOn(br, 'getBoundingClientRect').mockReturnValue(rect);

    editor.update($selectBeforeLineBreak, {discrete: true});

    expect(scroller.scrollTop).toBeLessThan(500);
  });
});
