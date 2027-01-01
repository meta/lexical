/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {COMMAND_PRIORITY_CRITICAL, type LexicalEditor} from 'lexical';
import * as React from 'react';
import {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

import {
  FIND_NEXT_COMMAND,
  ReactFindReplaceExtension,
  TOGGLE_FIND_REPLACE_COMMAND,
} from '../../src/plugins/FindReplaceExtension';

describe('FindReplacePanel keyboard handling during IME composition', () => {
  let container: HTMLDivElement;
  let reactRoot: Root;
  let editor: LexicalEditor;
  let findNextCount: number;

  function CaptureEditor() {
    const [contextEditor] = useLexicalComposerContext();
    editor = contextEditor;
    return null;
  }

  function getSearchInput(): HTMLInputElement | null {
    return document.body.querySelector<HTMLInputElement>(
      '.find-replace-panel .find-replace-input',
    );
  }

  async function keyDown(key: string, isComposing: boolean, keyCode?: number) {
    const input = getSearchInput();
    expect(input).not.toBeNull();
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      isComposing,
      key,
    });
    if (keyCode !== undefined) {
      Object.defineProperty(event, 'keyCode', {value: keyCode});
    }
    await act(async () => {
      input!.dispatchEvent(event);
    });
  }

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    reactRoot = createRoot(container);
    await act(async () => {
      reactRoot.render(
        <LexicalExtensionComposer extension={ReactFindReplaceExtension}>
          <CaptureEditor />
        </LexicalExtensionComposer>,
      );
    });
    findNextCount = 0;
    editor.registerCommand(
      FIND_NEXT_COMMAND,
      () => {
        findNextCount++;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    await act(async () => {
      editor.dispatchCommand(TOGGLE_FIND_REPLACE_COMMAND, undefined);
    });
    expect(getSearchInput()).not.toBeNull();
  });

  afterEach(async () => {
    await act(async () => {
      reactRoot.unmount();
    });
    container.remove();
  });

  test('Escape that cancels a composition keeps the panel open', async () => {
    await keyDown('Escape', true);
    expect(getSearchInput()).not.toBeNull();

    await keyDown('Escape', false);
    expect(getSearchInput()).toBeNull();
  });

  test('Enter that confirms a composition does not move to the next match', async () => {
    await keyDown('Enter', true);
    expect(findNextCount).toBe(0);

    // Safari ends the composition first and sends Enter with keyCode 229.
    await keyDown('Enter', false, 229);
    expect(findNextCount).toBe(0);

    await keyDown('Enter', false);
    expect(findNextCount).toBe(1);
  });
});
