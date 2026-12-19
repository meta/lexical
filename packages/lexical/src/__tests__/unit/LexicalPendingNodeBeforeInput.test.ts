/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {registerPlainText} from '@lexical/plain-text';
import {
  $createRangeSelection,
  $getRoot,
  $setCompositionKey,
  $setSelection,
  type LexicalEditor,
} from 'lexical';
import {createTestEditor} from 'lexical/src/__tests__/utils';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

vi.mock('lexical/src/environment', () => ({
  CAN_USE_BEFORE_INPUT: true,
  CAN_USE_DOM: true,
  IS_ANDROID: false,
  IS_ANDROID_CHROME: false,
  IS_APPLE: true,
  IS_APPLE_WEBKIT: true,
  IS_CHROME: false,
  IS_FIREFOX: false,
  IS_IOS: false,
  IS_SAFARI: true,
}));

function createInsertTextBeforeInput(data: string): InputEvent {
  const event = new InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    data,
    inputType: 'insertText',
  });
  Object.defineProperty(event, 'getTargetRanges', {
    value: () => [],
  });
  return event;
}

describe('Single-char beforeinput when selection anchor has no backing DOM element', () => {
  let container: HTMLDivElement;
  let editor: LexicalEditor;

  beforeEach(() => {
    container = document.createElement('div');
    container.setAttribute('data-lexical-editor', 'true');
    container.contentEditable = 'true';
    document.body.appendChild(container);
    editor = createTestEditor();
    registerPlainText(editor);
    editor.setRootElement(container);
    editor.update(
      () => {
        const root = $getRoot();
        const sel = $createRangeSelection();
        sel.anchor.set(root.getKey(), 0, 'element');
        sel.focus.set(root.getKey(), 0, 'element');
        $setSelection(sel);
      },
      {discrete: true},
    );
  });

  afterEach(() => {
    editor.setRootElement(null);
    document.body.removeChild(container);
  });

  test('prevents default and retains a single character inserted right after an uncommitted multi-char insertion in the same task', async () => {
    // Place DOM selection on the root before dispatching events in the same task.
    const domSel = window.getSelection()!;
    domSel.collapse(container, 0);

    // First multi-character insertion creates a new TextNode in pending state
    // before DOM reconciliation commits.
    const firstEvent = createInsertTextBeforeInput('int total = 1');
    container.dispatchEvent(firstEvent);
    expect(firstEvent.defaultPrevented).toBe(true);

    // Second single-character insertion in the same task targets the new
    // TextNode that has no backing DOM element yet.
    const secondEvent = createInsertTextBeforeInput(' ');
    container.dispatchEvent(secondEvent);
    expect(secondEvent.defaultPrevented).toBe(true);

    await Promise.resolve();

    editor.read(() => {
      expect($getRoot().getTextContent()).toBe('int total = 1 ');
    });
  });

  test('does not prevent default for single-char insertion when anchor is composing even without backing DOM element', () => {
    let textKey = '';
    editor.update(() => {
      const root = $getRoot();
      const sel = $createRangeSelection();
      sel.anchor.set(root.getKey(), 0, 'element');
      sel.focus.set(root.getKey(), 0, 'element');
      $setSelection(sel);
      sel.insertText('abc');
      textKey = sel.anchor.key;
      $setCompositionKey(textKey);
    });

    const event = createInsertTextBeforeInput('d');
    container.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  test('does not prevent default for single-char insertion on an already reconciled text node when DOM selection matches', () => {
    const firstEvent = createInsertTextBeforeInput('abc');
    container.dispatchEvent(firstEvent);

    // Flush pending updates so the TextNode has a backing DOM node.
    editor.update(() => {}, {discrete: true});

    const textDOMNode = container.querySelector('span');
    expect(textDOMNode).not.toBeNull();
    const domSel = window.getSelection()!;
    domSel.collapse(textDOMNode!.firstChild!, 3);

    const secondEvent = createInsertTextBeforeInput(' ');
    container.dispatchEvent(secondEvent);
    expect(secondEvent.defaultPrevented).toBe(false);
  });
});
