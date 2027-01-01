/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from 'lexical';
import {act, type JSX} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

// These tests pin down the placeholder contract that the ContentEditable
// docs and the React FAQ describe (see #4113), so the docs cannot drift from
// what is rendered.
describe('ContentEditable placeholder', () => {
  let container: HTMLDivElement;
  let reactRoot: Root;
  let editor: LexicalEditor;

  function GrabEditor() {
    [editor] = useLexicalComposerContext();
    return null;
  }

  async function render(contentEditable: JSX.Element) {
    await act(async () => {
      reactRoot.render(
        <LexicalComposer
          initialConfig={{
            namespace: 'ContentEditablePlaceholder',
            onError: error => {
              throw error;
            },
          }}>
          <GrabEditor />
          {contentEditable}
        </LexicalComposer>,
      );
    });
  }

  function getEditable(): HTMLElement {
    return container.querySelector('[contenteditable]')!;
  }

  function getPlaceholder(): HTMLElement | null {
    return container.querySelector('.placeholder');
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    reactRoot = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      reactRoot.unmount();
    });
    document.body.removeChild(container);
  });

  it('renders the placeholder in an aria-hidden element after the editable element', async () => {
    await render(
      <ContentEditable
        aria-placeholder="Enter some text..."
        placeholder={<div className="placeholder">Enter some text...</div>}
      />,
    );

    const editable = getEditable();
    const placeholder = getPlaceholder()!;
    expect(placeholder.textContent).toBe('Enter some text...');

    // It is a separate element, not the HTML `placeholder` attribute.
    expect(editable.hasAttribute('placeholder')).toBe(false);
    expect(editable.contains(placeholder)).toBe(false);
    const wrapper = placeholder.parentElement!;
    expect(wrapper.getAttribute('aria-hidden')).toBe('true');
    expect(editable.nextElementSibling).toBe(wrapper);

    // Assistive technology reads the text from the editable element.
    expect(editable.getAttribute('role')).toBe('textbox');
    expect(editable.getAttribute('aria-placeholder')).toBe(
      'Enter some text...',
    );
  });

  it('hides the placeholder while the editor has content', async () => {
    await render(
      <ContentEditable
        aria-placeholder="Enter some text..."
        placeholder={<div className="placeholder">Enter some text...</div>}
      />,
    );
    expect(getPlaceholder()).not.toBe(null);

    await act(async () => {
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Hello')));
        },
        {discrete: true},
      );
    });
    expect(getPlaceholder()).toBe(null);
    // aria-placeholder stays; assistive technology only uses it while empty.
    expect(getEditable().getAttribute('aria-placeholder')).toBe(
      'Enter some text...',
    );

    await act(async () => {
      editor.update(
        () => {
          $getRoot().clear().append($createParagraphNode());
        },
        {discrete: true},
      );
    });
    expect(getPlaceholder()!.textContent).toBe('Enter some text...');
  });

  it('passes isEditable to a placeholder function', async () => {
    await render(
      <ContentEditable
        aria-placeholder="Enter some text..."
        placeholder={isEditable => (
          <div className="placeholder">
            {isEditable ? 'Enter some text...' : 'Nothing here yet'}
          </div>
        )}
      />,
    );
    expect(getPlaceholder()!.textContent).toBe('Enter some text...');

    await act(async () => {
      editor.setEditable(false);
    });
    expect(getPlaceholder()!.textContent).toBe('Nothing here yet');
  });
});
