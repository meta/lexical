/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The node structure normalization wraps the root's inline children as
// core's shadow root transform does, but checks only the root's children
// written since a normalized state: an update that changes one block does
// not walk the others. States it cannot show normalized (an update applied
// without transforms, a state set whole) are still checked whole.

import {createEmptyHistoryState, registerHistory} from '@lexical/history';
import {$restoreEditorState} from '@lexical/utils';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  createEditor,
  ElementNode,
  INTERNAL_registerNodeStructure,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type TextNode,
  UNDO_COMMAND,
} from 'lexical';
import {afterEach, describe, expect, test, vi} from 'vitest';

class InlineHolderNode extends ElementNode {
  static getType(): string {
    return 'test_inline_holder';
  }
  static clone(node: InlineHolderNode): InlineHolderNode {
    return new InlineHolderNode(node.__key);
  }
  static importJSON(): InlineHolderNode {
    return new InlineHolderNode();
  }
  isInline(): true {
    return true;
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): false {
    return false;
  }
}

const $inline = () => new InlineHolderNode().append($createTextNode('loose'));

function setup(blocks: number): {editor: LexicalEditor; last: NodeKey} {
  const editor = createEditor({
    nodes: [InlineHolderNode],
    onError: e => {
      throw e;
    },
  });
  INTERNAL_registerNodeStructure(editor);
  let last = '';
  editor.update(
    () => {
      const root = $getRoot();
      for (let i = 0; i < blocks; i++) {
        const text = $createTextNode(`line ${i}`);
        root.append($createParagraphNode().append(text));
        last = text.getKey();
      }
    },
    {discrete: true},
  );
  return {editor, last};
}

const types = (editor: LexicalEditor) =>
  editor.read(() =>
    $getRoot()
      .getChildren()
      .map(c => c.getType()),
  );

const $type = (key: NodeKey) => {
  const text = $getNodeByKey(key) as TextNode;
  text.setTextContent(text.getTextContent() + 'k');
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the root wrap', () => {
  test('an inline child put at the root by an update with transforms is wrapped', () => {
    const {editor} = setup(4);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
    });
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });

  test('one an update without transforms left is wrapped by the next update, which writes elsewhere', () => {
    const {editor, last} = setup(4);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
      skipTransforms: true,
    });
    expect(types(editor)[2]).toBe('test_inline_holder');
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });

  /**
   * A state with an inline child at the root, as an update without
   * transforms leaves it, and the editor after the next update wrapped it.
   */
  const unwrapped = () => {
    const {editor, last} = setup(4);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
      skipTransforms: true,
      tag: 'history-push',
    });
    const state = editor.getEditorState();
    expect(types(editor)[2]).toBe('test_inline_holder');
    editor.update(() => $type(last), {discrete: true, tag: 'history-push'});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
    return {editor, last, state};
  };

  test('in a state set whole, it is wrapped', () => {
    const {editor, last, state} = unwrapped();
    editor.setEditorState(state);
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });

  test('and in a state restored with $restoreEditorState, which marks nothing, it is wrapped', () => {
    const {editor, last, state} = unwrapped();
    editor.update(() => $restoreEditorState(editor, state), {discrete: true});
    expect(types(editor)[2]).toBe('test_inline_holder');
    // The next updates, which write elsewhere, wrap it, as on main.
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });

  test('and in a state an undo sets back, it is wrapped', () => {
    const {editor, last} = setup(4);
    registerHistory(editor, createEmptyHistoryState(), 0);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
      skipTransforms: true,
      tag: 'history-push',
    });
    editor.update(() => $type(last), {discrete: true, tag: 'history-push'});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });

  test('and so after a selection change in between, which writes no node', () => {
    const {editor, last} = setup(4);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
      skipTransforms: true,
    });
    editor.update(() => ($getNodeByKey(last) as TextNode).select(0, 0), {
      discrete: true,
    });
    editor.update(() => $type(last), {discrete: true});
    expect(types(editor)).toEqual(Array(5).fill('paragraph'));
  });
});

/** Each node a walk over a parent's children reaches in `update`. */
function siblingSteps(editor: LexicalEditor, update: () => void): number {
  let n = 0;
  // LexicalNode's prototype (the class is exported as a type).
  const proto = Object.getPrototypeOf(ElementNode.prototype) as Record<
    string,
    (this: LexicalNode) => unknown
  >;
  for (const name of ['getNextSibling', 'getPreviousSibling']) {
    const original = proto[name];
    vi.spyOn(proto, name).mockImplementation(function (this: LexicalNode) {
      n++;
      return original.call(this);
    });
  }
  const elementProto = ElementNode.prototype as unknown as {
    getChildren: (this: ElementNode) => LexicalNode[];
  };
  const getChildren = elementProto.getChildren;
  vi.spyOn(elementProto, 'getChildren').mockImplementation(function (
    this: ElementNode,
  ) {
    const children = getChildren.call(this);
    n += children.length;
    return children;
  });
  editor.update(update, {discrete: true});
  vi.restoreAllMocks();
  return n;
}

test('a change to one block does not walk the root: the steps do not grow with the document', () => {
  const steps = (blocks: number) => {
    const {editor, last} = setup(blocks);
    editor.update(() => $type(last), {discrete: true});
    // A selection change between two keys, as the browser reports one.
    editor.update(() => ($getNodeByKey(last) as TextNode).select(0, 0), {
      discrete: true,
    });
    return siblingSteps(editor, () => $type(last));
  };
  expect(steps(5000)).toBe(steps(200));
});
