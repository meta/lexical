/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$generateJSONFromSelectedNodes} from '@lexical/clipboard';
import {buildEditorFromExtensions} from '@lexical/extension';
import {$generateHtmlFromNodes} from '@lexical/html';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTabNode,
  $createTextNode,
  $getRoot,
  type SerializedTextNode,
} from 'lexical';
import {expect, test} from 'vitest';

test.each([0, 1])('exports a selection ending at tab offset %s', offset => {
  using editor = buildEditorFromExtensions({
    $initialEditorState: () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append(
            $createTextNode('before'),
            $createTabNode(),
            $createTextNode('after'),
          ),
        );
    },
    name: '[tab-selection-export]',
  });

  editor.read(() => {
    const [before, tab] = $getRoot().getAllTextNodes();
    const selection = $createRangeSelection();
    selection.anchor.set(before.getKey(), 0, 'text');
    selection.focus.set(tab.getKey(), offset, 'text');
    const expected = offset === 0 ? 'before' : 'before\t';

    const {nodes} = $generateJSONFromSelectedNodes<SerializedTextNode>(
      editor,
      selection,
    );
    expect.soft(nodes.map(node => node.text).join('')).toBe(expected);

    const html = $generateHtmlFromNodes(editor, selection);
    const document = new DOMParser().parseFromString(html, 'text/html');
    expect.soft(document.body.textContent).toBe(expected);
    expect($getRoot().getTextContent()).toBe('before\tafter');
  });
});
