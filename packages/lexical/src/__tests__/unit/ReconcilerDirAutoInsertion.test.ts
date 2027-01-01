/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {buildEditorFromExtensions} from '@lexical/extension';
import {$createParagraphNode, $createTextNode, $getRoot} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

describe('dir="auto" and child insertion', () => {
  test('a new block gets dir="auto" after its children are in place', () => {
    const editor = buildEditorFromExtensions({name: 'test'});
    onTestFinished(() => editor.dispose());
    const root = document.createElement('div');
    editor.setRootElement(root);
    // The value of `dir` on the parent at the time of each insertion.
    const dirAtInsertion: (string | null)[] = [];
    const original = Node.prototype.insertBefore;
    const spy = vi
      .spyOn(Node.prototype, 'insertBefore')
      .mockImplementation(function <T extends Node>(
        this: Node,
        node: T,
        child: Node | null,
      ): T {
        if (node.nodeName === 'SPAN') {
          dirAtInsertion.push((this as Element).getAttribute('dir'));
        }
        return original.call(this, node, child) as T;
      });
    onTestFinished(() => spy.mockRestore());

    editor.update(
      () => {
        const paragraph = $createParagraphNode();
        for (let i = 0; i < 10; i++) {
          paragraph.append($createTextNode(`${i}`).toggleUnmergeable());
        }
        $getRoot().clear().append(paragraph);
      },
      {discrete: true},
    );

    const paragraphDOM = root.firstElementChild;
    assert(paragraphDOM !== null);
    expect(paragraphDOM.getAttribute('dir')).toBe('auto');
    expect(paragraphDOM.children).toHaveLength(10);
    expect(dirAtInsertion).toEqual(new Array(10).fill(''));
  });
});
