/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {copyToClipboard} from '@lexical/clipboard';
import {
  buildEditorFromExtensions,
  configExtension,
  defineExtension,
} from '@lexical/extension';
import {domOverride, DOMRenderExtension} from '@lexical/html';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setSlot,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test} from 'vitest';

async function copyRange(from: 'body' | 'note', to: 'body' | 'note') {
  const root = document.createElement('div');
  document.body.append(root);
  const keys = {body: '', note: ''};
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        const body = $createTextNode('Body');
        const note = $createTextNode('Note');
        keys.body = body.getKey();
        keys.note = note.getKey();
        $getRoot().clear().append($createParagraphNode().append(body));
        $setSlot($getRoot(), 'note', $createParagraphNode().append(note));
      },
      dependencies: [
        configExtension(DOMRenderExtension, {
          overrides: [
            domOverride('*', {
              $getSlotTargetElement: (_node, _name, hostDOM) => hostDOM,
            }),
          ],
        }),
      ],
      name: '[read-only-slot-copy]',
    }),
  );
  editor.setEditable(false);
  editor.setRootElement(root);
  onTestFinished(() => {
    window.getSelection()?.removeAllRanges();
    editor.dispose();
    root.remove();
  });
  const anchor = editor.getElementByKey(keys[from])?.firstChild;
  const focus = editor.getElementByKey(keys[to])?.firstChild;
  const selection = window.getSelection();
  assert(anchor && focus && selection);
  selection.setBaseAndExtent(anchor, from === to ? 0 : 2, focus, 2);
  document.dispatchEvent(new Event('selectionchange'));

  const event = new ClipboardEvent('copy', {
    cancelable: true,
    clipboardData: new DataTransfer(),
  });
  await copyToClipboard(editor, event);
  const data = event.clipboardData;
  assert(data);
  return {data, event, selection};
}

describe('copy in a read-only editor with a root slot', () => {
  test.each(['body', 'note'] as const)(
    'leaves a selection from the %s across the slot boundary to the browser',
    async start => {
      const {data, event, selection} = await copyRange(
        start,
        start === 'body' ? 'note' : 'body',
      );
      expect(selection.toString().replace(/\s/g, '')).toBe('teBo');
      expect(event.defaultPrevented).toBe(false);
      expect(data.types).toHaveLength(0);
    },
  );

  test.each(['body', 'note'] as const)(
    'still writes Lexical data for a selection inside the %s',
    async target => {
      const {data, event} = await copyRange(target, target);
      expect(event.defaultPrevented).toBe(true);
      expect(data.getData('text/plain')).toBe(target === 'body' ? 'Bo' : 'No');
      expect(data.types).toContain('application/x-lexical-editor');
    },
  );
});
