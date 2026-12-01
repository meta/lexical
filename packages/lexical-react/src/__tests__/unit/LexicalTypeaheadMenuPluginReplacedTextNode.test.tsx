/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {EditorRefPlugin} from '@lexical/react/LexicalEditorRefPlugin';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
  type MenuRenderFn,
  useBasicTypeaheadTriggerMatch,
} from '@lexical/react/LexicalTypeaheadMenuPlugin';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  KEY_ENTER_COMMAND,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
  type LexicalNodeReplacement,
  TextNode,
} from 'lexical';
import * as React from 'react';
import {act} from 'react';
import ReactDOM from 'react-dom';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, assert, beforeEach, describe, expect, it, vi} from 'vitest';

// #6269: an editor that replaces TextNode (a documented node replacement, for
// example to import extra styles) creates the replacement for all of its text,
// so the typeahead must treat it like TextNode or it never opens.

class ExtendedTextNode extends TextNode {
  $config() {
    return this.config('extended-text', {extends: TextNode});
  }
}

// Like CodeHighlightNode: a TextNode subclass that is not the replacement, in
// which the typeahead has never opened.
class OtherTextNode extends TextNode {
  $config() {
    return this.config('other-text', {extends: TextNode});
  }
}

const TEXT_NODE_REPLACEMENT: LexicalNodeReplacement = {
  replace: TextNode,
  with: (node: TextNode) => new ExtendedTextNode(node.__text),
  withKlass: ExtendedTextNode,
};

class TestMenuOption extends MenuOption {}

const OPTIONS = [new TestMenuOption('alpha')];

const menuRenderFn: MenuRenderFn<TestMenuOption> = (
  anchorElementRef,
  itemProps,
) =>
  anchorElementRef.current && itemProps.options.length
    ? ReactDOM.createPortal(
        <div data-testid="typeahead-menu" />,
        anchorElementRef.current,
      )
    : null;

describe('LexicalTypeaheadMenuPlugin with a replaced TextNode', () => {
  let container: HTMLDivElement;
  let reactRoot: Root;

  beforeEach(() => {
    class ResizeObserverMock {
      constructor(_callback: unknown) {}
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    container = document.createElement('div');
    document.body.appendChild(container);
    reactRoot = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      reactRoot.unmount();
    });
    document.body.removeChild(container);
    vi.unstubAllGlobals();
  });

  async function render(
    nodes: readonly (Klass<LexicalNode> | LexicalNodeReplacement)[],
  ) {
    const editorRef = React.createRef<LexicalEditor>();
    const onQueryChange = vi.fn();
    const removedTexts: string[] = [];
    const onSelectOption = vi.fn(
      (
        _option: TestMenuOption,
        nodeToRemove: TextNode | null,
        closeMenu: () => void,
      ) => {
        if (nodeToRemove) {
          removedTexts.push(nodeToRemove.getTextContent());
          nodeToRemove.remove();
        }
        closeMenu();
      },
    );

    function Typeahead() {
      const triggerFn = useBasicTypeaheadTriggerMatch('/', {minLength: 0});
      return (
        <LexicalTypeaheadMenuPlugin<TestMenuOption>
          onQueryChange={onQueryChange}
          onSelectOption={onSelectOption}
          triggerFn={triggerFn}
          options={OPTIONS}
          menuRenderFn={menuRenderFn}
        />
      );
    }

    await act(async () => {
      reactRoot.render(
        <LexicalComposer
          initialConfig={{
            namespace: 'test-typeahead-replaced-text-node',
            nodes,
            onError: error => {
              throw error;
            },
          }}>
          <RichTextPlugin
            contentEditable={<ContentEditable />}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <EditorRefPlugin editorRef={editorRef} />
          <Typeahead />
        </LexicalComposer>,
      );
    });
    const editor = editorRef.current;
    assert(editor !== null);
    return {editor, onQueryChange, onSelectOption, removedTexts};
  }

  async function typeIntoNewParagraph(
    editor: LexicalEditor,
    $createText: () => TextNode = () => $createTextNode(),
    typed = '/al',
  ) {
    await act(async () => {
      editor.update(() => {
        const text = $createText();
        $getRoot().clear().append($createParagraphNode().append(text));
        text.select(0, 0);
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.insertText(typed);
      });
    });
  }

  function readText(editor: LexicalEditor) {
    return editor.read(() => {
      const texts = $getRoot().getAllTextNodes();
      return texts.map(node => [node.getType(), node.getTextContent()]);
    });
  }

  it('reports the query typed in the replacement of TextNode', async () => {
    const {editor, onQueryChange} = await render([
      ExtendedTextNode,
      TEXT_NODE_REPLACEMENT,
    ]);
    await typeIntoNewParagraph(editor);

    // The fixture types into the replacement, not into a TextNode.
    expect(readText(editor)).toEqual([['extended-text', '/al']]);
    expect(onQueryChange).toHaveBeenLastCalledWith('al');
    expect(document.querySelector('[data-testid="typeahead-menu"]')).not.toBe(
      null,
    );
  });

  it('removes the query from the replacement of TextNode when an option is selected', async () => {
    const {editor, onSelectOption} = await render([
      ExtendedTextNode,
      TEXT_NODE_REPLACEMENT,
    ]);
    await typeIntoNewParagraph(editor);

    await act(async () => {
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent('keydown', {key: 'Enter'}),
      );
    });

    expect(onSelectOption).toHaveBeenCalledTimes(1);
    const nodeToRemove = onSelectOption.mock.calls[0][1];
    expect(nodeToRemove).not.toBe(null);
    expect(readText(editor)).toEqual([]);
  });

  it('reads and removes a query typed after other text in the replacement of TextNode', async () => {
    const {editor, onQueryChange, onSelectOption, removedTexts} = await render([
      ExtendedTextNode,
      TEXT_NODE_REPLACEMENT,
    ]);
    // The query does not start the node, so choosing an option splits the
    // text before it off instead of taking the whole node.
    await typeIntoNewParagraph(editor, undefined, 'hi /al');
    expect(readText(editor)).toEqual([['extended-text', 'hi /al']]);
    expect(onQueryChange).toHaveBeenLastCalledWith('al');

    await act(async () => {
      editor.dispatchCommand(
        KEY_ENTER_COMMAND,
        new KeyboardEvent('keydown', {key: 'Enter'}),
      );
    });

    expect(onSelectOption).toHaveBeenCalledTimes(1);
    expect(removedTexts).toEqual(['/al']);
    expect(readText(editor)).toEqual([['extended-text', 'hi ']]);
  });

  it('does not report a query typed in another TextNode subclass', async () => {
    const {editor, onQueryChange} = await render([
      ExtendedTextNode,
      TEXT_NODE_REPLACEMENT,
      OtherTextNode,
    ]);
    await typeIntoNewParagraph(editor, () => $create(OtherTextNode));

    expect(readText(editor)).toEqual([['other-text', '/al']]);
    expect(onQueryChange).not.toHaveBeenCalledWith('al');
  });

  it('does not report a query typed in a token-mode replacement node', async () => {
    const {editor, onQueryChange} = await render([
      ExtendedTextNode,
      TEXT_NODE_REPLACEMENT,
    ]);
    await act(async () => {
      editor.update(() => {
        const token = $createTextNode('/al').setMode('token');
        $getRoot().clear().append($createParagraphNode().append(token));
        token.select(3, 3);
      });
    });

    expect(readText(editor)).toEqual([['extended-text', '/al']]);
    expect(onQueryChange).not.toHaveBeenCalledWith('al');
  });
});
