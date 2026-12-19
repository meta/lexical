/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setSlot,
  mountSlotContainer,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test} from 'vitest';

function setupEditor(mountNote = true) {
  const root = document.createElement('div');
  document.body.append(root);
  const keys = {body: '', note: ''};
  const editor = buildEditorFromExtensions({
    $initialEditorState: () => {
      const body = $createTextNode('Body');
      const note = $createTextNode('Note');
      keys.body = body.getKey();
      keys.note = note.getKey();
      $getRoot().clear().append($createParagraphNode().append(body));
      $setSlot($getRoot(), 'note', $createParagraphNode().append(note));
    },
    dependencies: [RichTextExtension],
    name: '[read-only-slot-copy]',
  });
  editor.setEditable(false);
  editor.setRootElement(root);
  onTestFinished(() => {
    window.getSelection()?.removeAllRanges();
    editor.dispose();
    root.remove();
  });
  const container = mountNote
    ? mountSlotContainer(editor, 'root', 'note', root)
    : null;
  const selection = window.getSelection();
  const body = editor.getElementByKey(keys.body)?.firstChild;
  const note = editor.getElementByKey(keys.note)?.firstChild;
  assert(selection && body && note);

  function copy() {
    document.dispatchEvent(new Event('selectionchange'));
    const event = new ClipboardEvent('copy', {
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    root.dispatchEvent(event);
    const data = event.clipboardData;
    assert(data);
    return {data, event};
  }

  return {body, container, copy, note, root, selection};
}

describe('copy in a read-only editor with a root slot', () => {
  test('leaves a whole-root selection including a mounted slot to the browser', () => {
    const {copy, root, selection} = setupEditor();
    selection.selectAllChildren(root);
    expect(selection.toString().replace(/\s/g, '')).toBe('NoteBody');
    expect(copy().event.defaultPrevented).toBe(false);
  });

  test('keeps Lexical data when the slot is hidden', () => {
    const {copy, root, selection} = setupEditor(false);
    selection.selectAllChildren(root);
    const {data, event} = copy();
    expect(event.defaultPrevented).toBe(true);
    expect(data.getData('text/plain')).toBe('Body');
    expect(data.types).toContain('application/x-lexical-editor');
  });

  test('keeps Lexical data when a range ends on the root but excludes the slot', () => {
    const {body, copy, root, selection} = setupEditor();
    selection.setBaseAndExtent(body, 2, root, root.childNodes.length);
    const {data, event} = copy();
    expect(event.defaultPrevented).toBe(true);
    expect(data.getData('text/plain')).toBe('dy');
    expect(data.types).toContain('application/x-lexical-editor');
  });

  test.each(['body', 'note'] as const)(
    'leaves a selection from the %s across the slot boundary to the browser',
    start => {
      const editor = setupEditor();
      const end = start === 'body' ? 'note' : 'body';
      editor.selection.setBaseAndExtent(editor[start], 2, editor[end], 2);
      expect(editor.selection.toString().replace(/\s/g, '')).toBe('teBo');
      const {data, event} = editor.copy();
      expect(event.defaultPrevented).toBe(false);
      expect(data.types).toHaveLength(0);
    },
  );

  test.each([
    [0, 'No'],
    [1, 'te'],
  ] as const)(
    'keeps Lexical data up to offset %i of the note container',
    (offset, expected) => {
      const {container, copy, note, selection} = setupEditor();
      assert(container);
      selection.setBaseAndExtent(note, 2, container, offset);
      const {data, event} = copy();
      expect(event.defaultPrevented).toBe(true);
      expect(data.getData('text/plain')).toBe(expected);
      expect(data.types).toContain('application/x-lexical-editor');
    },
  );

  test.each(['body', 'container'] as const)(
    'keeps Lexical data when a drag from the %s only touches a trailing slot',
    start => {
      const {body, container, copy, root, selection} = setupEditor();
      assert(container);
      root.append(container);
      if (start === 'body') {
        selection.setBaseAndExtent(body, 2, container, 0);
      } else {
        selection.setBaseAndExtent(container, 0, body, 2);
      }
      const {data, event} = copy();
      expect(event.defaultPrevented).toBe(true);
      expect(data.getData('text/plain')).toBe('dy');
      expect(data.types).toContain('application/x-lexical-editor');
    },
  );

  test('keeps Lexical data from the last note to the end of the root', () => {
    const {container, copy, note, root, selection} = setupEditor();
    assert(container);
    root.append(container);
    selection.setBaseAndExtent(note, 2, root, root.childNodes.length);
    const {data, event} = copy();
    expect(event.defaultPrevented).toBe(true);
    expect(data.getData('text/plain')).toBe('te');
    expect(data.types).toContain('application/x-lexical-editor');
  });

  test('leaves the copy to the browser when the root anchor selects the body in Lexical', () => {
    const {copy, note, root, selection} = setupEditor();
    selection.setBaseAndExtent(root, 0, note, 2);
    expect(selection.toString().trim()).toBe('No');
    expect(copy().event.defaultPrevented).toBe(false);
  });

  test('leaves a copy from a leading note through the body to the browser', () => {
    const {copy, note, root, selection} = setupEditor();
    selection.setBaseAndExtent(note, 2, root, root.childNodes.length);
    expect(selection.toString().replace(/\s/g, '')).toBe('teBody');
    expect(copy().event.defaultPrevented).toBe(false);
  });

  test('leaves a body range including the whole trailing slot to the browser', () => {
    const {body, container, copy, root, selection} = setupEditor();
    assert(container);
    root.append(container);
    selection.setBaseAndExtent(body, 2, container, 1);
    expect(selection.toString().replace(/\s/g, '')).toBe('dyNote');
    expect(copy().event.defaultPrevented).toBe(false);
  });

  test.each(['body', 'note'] as const)(
    'still writes Lexical data for a selection inside the %s',
    target => {
      const editor = setupEditor();
      const text = editor[target];
      editor.selection.setBaseAndExtent(text, 0, text, 2);
      const {data, event} = editor.copy();
      expect(event.defaultPrevented).toBe(true);
      expect(data.getData('text/plain')).toBe(target === 'body' ? 'Bo' : 'No');
      expect(data.types).toContain('application/x-lexical-editor');
    },
  );
});
