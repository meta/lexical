/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {CodeHighlightNode, CodeNode} from '@lexical/code';
import {registerCodeHighlighting} from '@lexical/code-prism';
import {$convertFromMarkdownString, TRANSFORMERS} from '@lexical/markdown';
import {AutoFocusPlugin} from '@lexical/react/LexicalAutoFocusPlugin';
import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {OnChangePlugin} from '@lexical/react/LexicalOnChangePlugin';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {HeadingNode, QuoteNode} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  type EditorState,
  type LexicalEditor,
} from 'lexical';
import * as React from 'react';
import {act, useEffect} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

const NODES = [HeadingNode, QuoteNode, CodeNode, CodeHighlightNode];

/** A saved document that is already highlighted, as if reopened from storage. */
function makeSavedDocument(): string {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
  });
  registerCodeHighlighting(editor);
  editor.update(
    () =>
      $convertFromMarkdownString(
        'Hello\n\n```js\nconst a = 1;\n```',
        TRANSFORMERS,
      ),
    {discrete: true},
  );
  return JSON.stringify(editor.getEditorState().toJSON());
}

function CodeHighlightPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => registerCodeHighlighting(editor), [editor]);
  return null;
}

function CaptureEditor({onEditor}: {onEditor: (e: LexicalEditor) => void}) {
  const [editor] = useLexicalComposerContext();
  onEditor(editor);
  return null;
}

// https://github.com/meta/lexical/issues/4493
describe('OnChangePlugin with AutoFocusPlugin and code highlighting', () => {
  let container: HTMLDivElement;
  let reactRoot: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    reactRoot = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => reactRoot.unmount());
    container.remove();
  });

  async function mount(autoFocus: boolean) {
    const savedDocument = makeSavedDocument();
    const changes: EditorState[] = [];
    let editor: LexicalEditor | null = null;
    await act(async () => {
      reactRoot.render(
        <LexicalComposer
          initialConfig={{
            editorState: savedDocument,
            namespace: '',
            nodes: NODES,
            onError: e => {
              throw e;
            },
          }}>
          <RichTextPlugin
            contentEditable={<ContentEditable />}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <OnChangePlugin
            ignoreSelectionChange={true}
            onChange={editorState => changes.push(editorState)}
          />
          {autoFocus && <AutoFocusPlugin />}
          <CodeHighlightPlugin />
          <CaptureEditor onEditor={e => (editor = e)} />
        </LexicalComposer>,
      );
    });
    // Let the pending focus update and any follow-up updates commit
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    return {changes, editor: editor!, savedDocument};
  }

  test.each([true, false])(
    'does not call onChange when a document is opened (autoFocus=%s)',
    async autoFocus => {
      const {changes, editor, savedDocument} = await mount(autoFocus);
      expect(changes).toEqual([]);
      expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(
        savedDocument,
      );
    },
  );

  test('still calls onChange for a real edit after opening', async () => {
    const {changes, editor} = await mount(true);
    await act(async () => {
      editor.update(() => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode(' world')),
        );
      });
    });
    expect(changes).toHaveLength(1);
  });
});
