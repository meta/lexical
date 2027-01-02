/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type ElementNode,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

function $appendTexts(element: ElementNode, count: number): void {
  for (let i = 0; i < count; i++) {
    element.append($createTextNode('x').toggleUnmergeable());
  }
}

describe('dir="auto" while many children are added', () => {
  test.for([
    {added: 2, dirDuringInsert: 'auto'},
    {added: 100, dirDuringInsert: ''},
  ])(
    'adding $added children to an existing block',
    ({added, dirDuringInsert}) => {
      const editor = buildEditorFromExtensions({name: 'test'});
      onTestFinished(() => editor.dispose());
      const root = document.createElement('div');
      editor.setRootElement(root);
      editor.update(
        () => {
          const paragraph = $createParagraphNode();
          $appendTexts(paragraph, 1);
          $getRoot().clear().append(paragraph);
        },
        {discrete: true},
      );
      const paragraphDOM = root.firstElementChild;
      assert(paragraphDOM !== null);

      // The value of `dir` on the paragraph at the time of each insertion.
      const dirAtInsertion: (string | null)[] = [];
      const originals = {
        appendChild: Node.prototype.appendChild,
        insertBefore: Node.prototype.insertBefore,
      };
      for (const method of ['appendChild', 'insertBefore'] as const) {
        const spy = vi
          .spyOn(Node.prototype, method)
          .mockImplementation(function (this: Node, ...args: unknown[]) {
            if (this === paragraphDOM) {
              dirAtInsertion.push(paragraphDOM.getAttribute('dir'));
            }
            return Reflect.apply(originals[method], this, args);
          });
        onTestFinished(() => spy.mockRestore());
      }

      editor.update(
        () => {
          const paragraph = $getRoot().getFirstChild();
          assert($isElementNode(paragraph));
          $appendTexts(paragraph, added);
        },
        {discrete: true},
      );

      expect(dirAtInsertion).toEqual(new Array(added).fill(dirDuringInsert));
      expect(paragraphDOM.getAttribute('dir')).toBe('auto');
      expect(paragraphDOM.children).toHaveLength(1 + added);
    },
  );
});
