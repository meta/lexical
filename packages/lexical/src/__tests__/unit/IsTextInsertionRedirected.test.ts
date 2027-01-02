/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {$createLinkNode, LinkExtension} from '@lexical/link';
import {$createMarkNode, MarkNode} from '@lexical/mark';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  TextNode,
} from 'lexical';
import {$isTextInsertionRedirected} from 'lexical/src/LexicalSelection';
import {assert, describe, expect, test} from 'vitest';

class ClosedTextNode extends TextNode {
  $config() {
    return this.config('closed-text', {extends: TextNode});
  }
  canInsertTextBefore(): boolean {
    return false;
  }
  canInsertTextAfter(): boolean {
    return false;
  }
}

describe('$isTextInsertionRedirected', () => {
  test.for([
    // [description, node index, offset, checkParent, expected]
    ['plain text, inside', 0, 1, true, false],
    ['plain text, end with a next sibling', 0, 2, true, false],
    ['token text, inside', 1, 1, true, true],
    ['segmented text, inside', 2, 1, true, true],
    ['text refusing text before, start', 3, 0, true, true],
    ['text refusing text before, start, checkParent false', 3, 0, false, true],
    ['text refusing text after, end', 3, 2, true, true],
    ['text refusing text after, inside', 3, 1, true, false],
    ['first child of a link, start', 4, 0, true, true],
    ['first child of a link, start, checkParent false', 4, 0, false, false],
    ['first child of a link, end', 4, 2, true, false],
    ['last child of a link, end', 5, 2, true, true],
    ['last child of a link, end, checkParent false', 5, 2, false, false],
    ['last child of a link, start', 5, 0, true, false],
  ] as const)('%s', ([, index, offset, checkParent, expected]) => {
    using editor = buildEditorFromExtensions({
      $initialEditorState: () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createTextNode('ab'),
            $createTextNode('cd').setMode('token'),
            $createTextNode('ef').setMode('segmented'),
            new ClosedTextNode('gh'),
            $createLinkNode('https://lexical.dev').append(
              $createTextNode('ij'),
              $createTextNode('kl').toggleFormat('bold'),
            ),
          ),
        );
      },
      dependencies: [LinkExtension],
      name: 'is-text-insertion-redirected-test',
      nodes: [ClosedTextNode],
    });
    editor.read(() => {
      const node = $getRoot().getAllTextNodes()[index];
      assert($isTextNode(node));
      expect($isTextInsertionRedirected(node, offset, checkParent)).toBe(
        expected,
      );
    });
  });
});

describe('typing at the end of a link inside a MarkNode', () => {
  test.for([
    ['before more text', true, 'qy'],
    ['at the end of the paragraph', false, 'q'],
  ] as const)('goes after the mark, %s', ([, withText, after]) => {
    using editor = buildEditorFromExtensions({
      dependencies: [LinkExtension],
      name: 'link-in-mark',
      nodes: [MarkNode],
    });
    editor.update(
      () => {
        const text = $createTextNode('ab');
        const paragraph = $createParagraphNode().append(
          $createMarkNode(['id']).append(
            $createLinkNode('https://lexical.dev').append(text),
          ),
        );
        if (withText) {
          paragraph.append($createTextNode('y'));
        }
        $getRoot().clear().append(paragraph);
        text.select(2, 2);
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.insertText('q');
      },
      {discrete: true},
    );
    // Before, an empty text node right after the link was read as the start
    // of the mark, and the text went before the mark.
    editor.read(() => {
      const paragraph = $getRoot().getFirstChild();
      assert($isElementNode(paragraph));
      const [mark, ...rest] = paragraph.getChildren();
      expect(mark.getTextContent()).toBe('ab');
      expect(rest.map(node => node.getTextContent()).join('')).toBe(after);
    });
  });
});

describe('typing at the end of a MarkNode inside a link', () => {
  test.for([
    ['before more text', true, 'qy'],
    ['at the end of the paragraph', false, 'q'],
  ] as const)('goes after the link, %s', ([, withText, after]) => {
    using editor = buildEditorFromExtensions({
      dependencies: [LinkExtension],
      name: 'mark-in-link',
      nodes: [MarkNode],
    });
    editor.update(
      () => {
        const text = $createTextNode('ab');
        const paragraph = $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append(
            $createMarkNode(['id']).append(text),
          ),
        );
        if (withText) {
          paragraph.append($createTextNode('y'));
        }
        $getRoot().clear().append(paragraph);
        text.select(2, 2);
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.insertText('q');
      },
      {discrete: true},
    );
    // Before, the text went before the link.
    editor.read(() => {
      const paragraph = $getRoot().getFirstChild();
      assert($isElementNode(paragraph));
      const [link, ...rest] = paragraph.getChildren();
      expect(link.getTextContent()).toBe('ab');
      expect(rest.map(node => node.getTextContent()).join('')).toBe(after);
    });
  });
});

describe('typing into an empty text node whose start redirects', () => {
  test.for([
    // [description, build the empty node, first child text after typing]
    ['the first child of a link, before more link text', 'link', 'q'],
    ['a token between two texts', 'token', 'xq'],
    ['a node that takes no text, between two texts', 'closed', 'xq'],
  ] as const)('goes before it: %s', ([, kind, first]) => {
    using editor = buildEditorFromExtensions({
      dependencies: [LinkExtension],
      name: 'empty-start',
      nodes: [ClosedTextNode],
    });
    editor.update(
      () => {
        const empty =
          kind === 'closed'
            ? new ClosedTextNode('')
            : kind === 'token'
              ? $createTextNode('').setMode('token')
              : $createTextNode('');
        const paragraph =
          kind === 'link'
            ? $createParagraphNode().append(
                $createLinkNode('https://lexical.dev').append(
                  empty,
                  $createTextNode('cd'),
                ),
              )
            : $createParagraphNode().append(
                $createTextNode('x'),
                empty,
                $createTextNode('z'),
              );
        $getRoot().clear().append(paragraph);
        empty.select(0, 0);
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.insertText('q');
      },
      {discrete: true},
    );
    editor.read(() => {
      const paragraph = $getRoot().getFirstChild();
      assert($isElementNode(paragraph));
      expect(paragraph.getFirstChildOrThrow().getTextContent()).toBe(first);
    });
  });
});
