/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  COMMAND_PRIORITY_EDITOR,
  createCommand,
  createEditor,
  DecoratorNode,
  type EditorConfig,
  type EditorState,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
  type SerializedTextNode,
  TextNode,
  type UpdateListener,
} from 'lexical';
import {describe, expect, onTestFinished, test, vi} from 'vitest';

const NO_EDITOR = 'Unable to find an active editor';

function createTestEditor(
  nodes: Klass<LexicalNode>[] = [],
  editorState?: EditorState,
  onError: (error: Error) => void = error => {
    throw error;
  },
) {
  const editor = createEditor({
    editorState,
    nodes,
    onError,
  });
  const root = document.createElement('div');
  document.body.append(root);
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.setRootElement(null);
    root.remove();
  });
  return editor;
}

const write = (editor: LexicalEditor, text: string) =>
  editor.update(
    () =>
      $getRoot()
        .clear()
        .append($createParagraphNode().append($createTextNode(text))),
    {discrete: true},
  );

/** Until the test ends, since removing the root element is a commit too. */
function onUpdate(editor: LexicalEditor, listener: UpdateListener) {
  onTestFinished(editor.registerUpdateListener(listener));
}

const editorOf = (state: EditorState) => state.read(() => $getEditor());

describe('a read of an editor state without an editor', () => {
  test('has the editor in its update listener, for both states', () => {
    const editor = createTestEditor();
    write(editor, 'before');
    const listener = vi.fn(({editorState, prevEditorState}) => {
      expect(editorOf(editorState)).toBe(editor);
      expect(editorOf(prevEditorState)).toBe(editor);
    });
    onUpdate(editor, listener);
    write(editor, 'after');
    expect(listener).toHaveBeenCalledOnce();
  });

  test('has the editor in its other commit listeners', () => {
    class ChipNode extends DecoratorNode<string> {
      $config() {
        return this.config('chip', {extends: DecoratorNode});
      }
      createDOM() {
        return document.createElement('span');
      }
      updateDOM() {
        return false;
      }
      decorate() {
        return 'chip';
      }
    }
    const editor = createTestEditor([ChipNode]);
    const seen: string[] = [];
    const see = (name: string) => () => {
      expect(editorOf(editor.getEditorState())).toBe(editor);
      seen.push(name);
    };
    for (const unregister of [
      editor.registerMutationListener(ParagraphNode, see('mutation')),
      editor.registerDecoratorListener(see('decorator')),
      editor.registerTextContentListener(see('text')),
    ]) {
      onTestFinished(unregister);
    }
    editor.update(
      () =>
        $getRoot().append(
          $createParagraphNode().append($createTextNode('a'), new ChipNode()),
        ),
      {discrete: true},
    );
    expect(seen).toEqual(['mutation', 'decorator', 'text']);
  });

  test('has the editor when the commit recovers from an error', () => {
    let fails = false;
    class BrittleNode extends TextNode {
      $config() {
        return this.config('brittle', {extends: TextNode});
      }
      updateDOM(prevNode: this, dom: HTMLElement, config: EditorConfig) {
        if (fails) {
          fails = false;
          throw new Error('in updateDOM');
        }
        return super.updateDOM(prevNode, dom, config);
      }
    }
    const onError = vi.fn();
    const editor = createTestEditor([BrittleNode], undefined, onError);
    editor.update(
      () =>
        $getRoot().append(
          $createParagraphNode().append(new BrittleNode('before')),
        ),
      {discrete: true},
    );
    const before = editor.getEditorState();
    const listener = vi.fn<UpdateListener>(({editorState, prevEditorState}) => {
      expect(prevEditorState).toBe(before);
      expect(editorOf(prevEditorState)).toBe(editor);
      expect(editorOf(editorState)).toBe(editor);
    });
    onUpdate(editor, listener);
    fails = true;
    editor.update(() => $getRoot().getAllTextNodes()[0].setTextContent('x'), {
      discrete: true,
    });
    expect(onError).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
  });

  test('has none when it is told so', () => {
    const editor = createTestEditor();
    const listener = vi.fn<UpdateListener>(({editorState}) => {
      editorState.read(
        () => {
          expect(() => $getEditor()).toThrow(NO_EDITOR);
          expect(editorOf(editorState)).toBe(editor);
          expect(() => $getEditor()).toThrow(NO_EDITOR);
        },
        {editor: null},
      );
      expect(editorOf(editorState)).toBe(editor);
    });
    onUpdate(editor, listener);
    write(editor, 'text');
    expect(listener).toHaveBeenCalledOnce();
  });

  test('exports a node whose exportJSON uses the editor', () => {
    class EditorTextNode extends TextNode {
      $config() {
        return this.config('editor-text', {extends: TextNode});
      }
      exportJSON(): SerializedTextNode {
        return {...super.exportJSON(), text: $getEditor()._config.namespace};
      }
    }
    const editor = createTestEditor([EditorTextNode]);
    let json = '';
    onUpdate(editor, ({editorState}) => {
      json = JSON.stringify(editorState);
    });
    editor.update(
      () =>
        $getRoot().append(
          $createParagraphNode().append(new EditorTextNode('text')),
        ),
      {discrete: true},
    );
    expect(json).toContain(editor._config.namespace);
  });

  test('throws outside a listener, and for another state', () => {
    const editor = createTestEditor();
    const other = createTestEditor();
    write(editor, 'first');
    write(other, 'other');
    const first = editor.getEditorState();
    write(editor, 'second');
    const listener = vi.fn(() => {
      expect(() => editorOf(first)).toThrow(NO_EDITOR);
      expect(() => editorOf(other.getEditorState())).toThrow(NO_EDITOR);
    });
    onUpdate(editor, listener);
    write(editor, 'third');
    expect(listener).toHaveBeenCalledOnce();
    expect(() => editorOf(editor.getEditorState())).toThrow(NO_EDITOR);
  });

  test('throws again when a listener has thrown', () => {
    const editor = createTestEditor();
    onUpdate(editor, () => {
      throw new Error('in the listener');
    });
    expect(() => write(editor, 'text')).toThrow('in the listener');
    expect(() => editorOf(editor.getEditorState())).toThrow(NO_EDITOR);
  });

  test('has the right editor when a listener makes one commit', () => {
    const editor = createTestEditor();
    const other = createTestEditor();
    const otherListener = vi.fn(({editorState}) => {
      expect(editorOf(editorState)).toBe(other);
      expect(editorOf(editor.getEditorState())).toBe(editor);
    });
    onUpdate(other, otherListener);
    let nested = false;
    const listener = vi.fn(({editorState}) => {
      if (!nested) {
        nested = true;
        write(other, 'other');
        write(editor, 'nested');
      }
      expect(editorOf(editorState)).toBe(editor);
    });
    onUpdate(editor, listener);
    write(editor, 'text');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(otherListener).toHaveBeenCalledOnce();
  });

  test('has the right editor for a state that two editors start from', () => {
    const editor = createTestEditor();
    write(editor, 'shared');
    const shared = editor.getEditorState();
    const other = createTestEditor([], shared);
    const seen: string[] = [];
    const see = (where: string, state: EditorState) => {
      seen.push(`${where}: ${editorOf(state) === editor ? 'editor' : 'other'}`);
    };
    onUpdate(other, ({prevEditorState}) => {
      expect(prevEditorState).toBe(shared);
      see('in other', shared);
      // Commits at once, in a mutation listener of the editor.
      write(editor, 'nested');
      see('in other again', shared);
    });
    let nested = false;
    onUpdate(editor, ({prevEditorState}) => {
      see('in editor', prevEditorState);
    });
    onTestFinished(
      editor.registerMutationListener(
        ParagraphNode,
        () => {
          if (!nested) {
            nested = true;
            see('in mutation', shared);
            write(other, 'other');
            see('in mutation again', shared);
          }
        },
        {skipInitialization: true},
      ),
    );
    write(editor, 'text');
    expect(seen).toEqual([
      'in mutation: editor',
      'in other: other',
      'in editor: editor',
      'in other again: other',
      'in mutation again: editor',
      'in editor: editor',
    ]);
  });

  test("doesn't change what a command in the read does", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const editor = createTestEditor();
    const command = createCommand('in-read');
    const handler = vi.fn(() => true);
    onTestFinished(
      editor.registerCommand(command, handler, COMMAND_PRIORITY_EDITOR),
    );
    onUpdate(editor, ({editorState, tags}) => {
      if (tags.has('dispatch')) {
        editorState.read(() => editor.dispatchCommand(command, undefined));
      }
    });
    editor.update(() => $getRoot().append($createParagraphNode()), {
      discrete: true,
      tag: 'dispatch',
    });
    expect(handler).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalled();
  });
});
