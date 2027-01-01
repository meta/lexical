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
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type LexicalEditor,
  type LexicalNodeReplacement,
  TextNode,
} from 'lexical';
import * as React from 'react';
import {act} from 'react';
import ReactDOM from 'react-dom';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, assert, beforeEach, describe, expect, it, vi} from 'vitest';

// The "Replacing TextNode" section of the Node Replacement docs (#6269): a
// TextNode replacement should override isSimpleText() with a type and mode
// check, so that its text is treated like TextNode's.

class DocumentedTextNode extends TextNode {
  $config() {
    return this.config('documented-text', {extends: TextNode});
  }
  isSimpleText(): boolean {
    return this.getType() === 'documented-text' && this.getMode() === 'normal';
  }
}

// A subclass of the replacement, such as a hashtag node. It inherits the
// override, so only the type check keeps it from being simple text.
class DocumentedTagNode extends DocumentedTextNode {
  $config() {
    return this.config('documented-tag', {extends: DocumentedTextNode});
  }
}

class NotSimpleTextNode extends TextNode {
  $config() {
    return this.config('not-simple-text', {extends: TextNode});
  }
}

// Keeps the type of the class it replaces, so TextNode's own check applies.
class SameTypeTextNode extends TextNode {
  $config() {
    return this.config('text', {extends: TextNode});
  }
}

type ReplacementClass =
  | typeof DocumentedTextNode
  | typeof NotSimpleTextNode
  | typeof SameTypeTextNode;

function replacing(klass: ReplacementClass): LexicalNodeReplacement {
  return {
    replace: TextNode,
    with: (node: TextNode) => new klass(node.getTextContent()),
    withKlass: klass,
  };
}

class TestMenuOption extends MenuOption {}

const menuRenderFn: MenuRenderFn<TestMenuOption> = (
  anchorElementRef,
  itemProps,
) =>
  anchorElementRef.current && itemProps.options.length
    ? ReactDOM.createPortal(<div />, anchorElementRef.current)
    : null;

describe('TextNode replacement and isSimpleText()', () => {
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
    klass: ReplacementClass,
    extraNodes: (typeof DocumentedTagNode)[] = [],
  ) {
    const editorRef = React.createRef<LexicalEditor>();
    const onQueryChange = vi.fn();

    function Typeahead() {
      const triggerFn = useBasicTypeaheadTriggerMatch('@', {minLength: 0});
      return (
        <LexicalTypeaheadMenuPlugin<TestMenuOption>
          onQueryChange={onQueryChange}
          onSelectOption={(_option, _nodeToRemove, closeMenu) => closeMenu()}
          triggerFn={triggerFn}
          options={[new TestMenuOption('alpha')]}
          menuRenderFn={menuRenderFn}
        />
      );
    }

    await act(async () => {
      reactRoot.render(
        <LexicalComposer
          initialConfig={{
            namespace: 'text-node-replacement',
            nodes: [klass, replacing(klass), ...extraNodes],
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
    return {editor, onQueryChange};
  }

  async function update(editor: LexicalEditor, $fn: () => void) {
    await act(async () => {
      editor.update($fn, {discrete: true});
    });
  }

  function readTextNodes(editor: LexicalEditor) {
    return editor.read(() =>
      $getRoot()
        .getAllTextNodes()
        .map(node => [node.getType(), node.getMode(), node.getTextContent()]),
    );
  }

  async function typeQuery(editor: LexicalEditor) {
    await update(editor, () => {
      const text = $createTextNode();
      $getRoot().clear().append($createParagraphNode().append(text));
      text.select(0, 0);
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      selection.insertText('hi @al');
    });
  }

  async function appendAdjacentText(editor: LexicalEditor) {
    await update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append(
            $createTextNode('ab'),
            $createTextNode(''),
            $createTextNode('cd'),
          ),
          $createParagraphNode().append(
            $createTextNode('@luke').setMode('token'),
            $createTextNode('@leia').setMode('token'),
          ),
        );
    });
  }

  it('with the documented override, normal text is treated like TextNode', async () => {
    const {editor, onQueryChange} = await render(DocumentedTextNode);

    await typeQuery(editor);
    expect(onQueryChange).toHaveBeenLastCalledWith('al');

    await appendAdjacentText(editor);
    expect(readTextNodes(editor)).toEqual([
      ['documented-text', 'normal', 'abcd'],
      ['documented-text', 'token', '@luke'],
      ['documented-text', 'token', '@leia'],
    ]);
  });

  it('with the documented override, no query is read inside a token', async () => {
    const {editor, onQueryChange} = await render(DocumentedTextNode);

    await update(editor, () => {
      const mention = $createTextNode('@luke').setMode('token');
      $getRoot().clear().append($createParagraphNode().append(mention));
      mention.select(5, 5);
    });
    expect(onQueryChange).not.toHaveBeenCalledWith('luke');
  });

  it('without an override, the replacement is not simple text', async () => {
    const {editor, onQueryChange} = await render(NotSimpleTextNode);

    await typeQuery(editor);
    expect(onQueryChange).not.toHaveBeenCalledWith('al');

    await appendAdjacentText(editor);
    expect(readTextNodes(editor)).toEqual([
      ['not-simple-text', 'normal', 'ab'],
      ['not-simple-text', 'normal', ''],
      ['not-simple-text', 'normal', 'cd'],
      ['not-simple-text', 'token', '@luke'],
      ['not-simple-text', 'token', '@leia'],
    ]);
  });

  it('without an override, a replacement that keeps the text type is simple text', async () => {
    const {editor, onQueryChange} = await render(SameTypeTextNode);

    await typeQuery(editor);
    expect(onQueryChange).toHaveBeenLastCalledWith('al');

    await appendAdjacentText(editor);
    expect(readTextNodes(editor)).toEqual([
      ['text', 'normal', 'abcd'],
      ['text', 'token', '@luke'],
      ['text', 'token', '@leia'],
    ]);
    editor.read(() => {
      for (const node of $getRoot().getAllTextNodes()) {
        expect(node).toBeInstanceOf(SameTypeTextNode);
      }
    });
  });

  it('with the documented override, a subclass of the replacement is not merged into its neighbors', async () => {
    const {editor} = await render(DocumentedTextNode, [DocumentedTagNode]);

    await update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append(
            $createTextNode('see '),
            new DocumentedTagNode('#tag'),
            $createTextNode(' here'),
          ),
        );
    });
    expect(readTextNodes(editor)).toEqual([
      ['documented-text', 'normal', 'see '],
      ['documented-tag', 'normal', '#tag'],
      ['documented-text', 'normal', ' here'],
    ]);
  });
});
