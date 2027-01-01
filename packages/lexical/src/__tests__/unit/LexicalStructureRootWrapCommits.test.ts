/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The root wrap checks the root's children whole only after a state not known
// to be normalized. These are commits whose state is not, although the
// update listener of the normalization sees nothing it did not collect (or
// sees them late): each leaves an inline child at the root, and an update
// that writes elsewhere afterwards must still wrap it. On a DOM editor: a
// mutation listener runs only where the editor reconciles to the DOM.

import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  createEditor,
  ElementNode,
  INTERNAL_registerNodeStructure,
  type LexicalEditor,
  type NodeKey,
  type TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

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

function setup(mounted: boolean): {editor: LexicalEditor; last: NodeKey} {
  const editor = createEditor({
    nodes: [InlineHolderNode],
    onError: e => {
      throw e;
    },
  });
  if (mounted) {
    editor.setRootElement(document.createElement('div'));
  }
  INTERNAL_registerNodeStructure(editor);
  let last = '';
  editor.update(
    () => {
      const root = $getRoot();
      for (let i = 0; i < 4; i++) {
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

/** Two updates that write elsewhere, then the root's children. */
const afterTwoKeys = (editor: LexicalEditor, last: NodeKey) => {
  editor.update(() => $type(last), {discrete: true});
  editor.update(() => $type(last), {discrete: true});
  return types(editor);
};

describe('the root wrap, after a commit the normalization did not see as normalized', () => {
  test('a discrete update a mutation listener makes, after an update without transforms', () => {
    const {editor, last} = setup(true);
    let armed = false;
    editor.registerMutationListener(
      InlineHolderNode,
      () => {
        if (armed) {
          armed = false;
          // Runs before the update listeners of the commit that created
          // the node, and commits before them.
          editor.update(() => $type(last), {discrete: true});
        }
      },
      {skipInitialization: true},
    );
    armed = true;
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      discrete: true,
      skipTransforms: true,
    });
    expect(armed).toBe(false);
    expect(afterTwoKeys(editor, last)).toEqual(Array(5).fill('paragraph'));
  });

  test('an update without transforms that a reset commits (setRootElement)', () => {
    const {editor, last} = setup(false);
    editor.update(() => $getRoot().getChildAtIndex(1)!.insertAfter($inline()), {
      skipTransforms: true,
    });
    // Commits the pending state after clearing what it marked dirty.
    editor.setRootElement(document.createElement('div'));
    expect(types(editor)[2]).toBe('test_inline_holder');
    expect(afterTwoKeys(editor, last)).toEqual(Array(5).fill('paragraph'));
  });

  test('an update queued from a transform, which runs after the last pass', () => {
    const {editor, last} = setup(false);
    let moved = false;
    editor.registerNodeTransform(InlineHolderNode, node => {
      if (!moved) {
        moved = true;
        editor.update(() => $getRoot().append(node.getLatest()));
      }
    });
    editor.update(
      () => {
        $getRoot().append($createParagraphNode().append($inline()));
      },
      {discrete: true},
    );
    expect(moved).toBe(true);
    expect(afterTwoKeys(editor, last).every(t => t === 'paragraph')).toBe(true);
  });
});
