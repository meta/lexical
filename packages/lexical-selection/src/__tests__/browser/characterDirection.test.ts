/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$shouldOverrideDefaultCharacterSelection} from '@lexical/selection';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
} from 'lexical';
import {expect, it, onTestFinished} from 'vitest';

it('checks the forward sibling for a left arrow in vertical RTL text', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const editor = createEditor({
    onError(error) {
      throw error;
    },
  });
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.setRootElement(null);
    root.remove();
  });

  editor.update(
    () => {
      const paragraph = $createParagraphNode().setDirection('rtl');
      const first = $createTextNode('سلام').toggleUnmergeable();
      $getRoot().append(paragraph.append(first, $createTextNode('دنیا')));
    },
    {discrete: true},
  );
  root.style.writingMode = 'vertical-rl';
  editor.update(
    () => {
      // Only the forward edge has an adjacent text node.
      const selection = $getRoot().getAllTextNodes()[0].selectEnd();
      expect($shouldOverrideDefaultCharacterSelection(selection, true)).toBe(
        true,
      );
      expect($shouldOverrideDefaultCharacterSelection(selection, false)).toBe(
        false,
      );
    },
    {discrete: true},
  );
});
