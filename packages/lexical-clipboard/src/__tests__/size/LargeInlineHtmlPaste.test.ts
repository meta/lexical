/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment jsdom

// An inline-only fragment with enough top-level nodes to exceed a call's
// argument limit, pasted over selected heading text through
// `ClipboardDOMImportExtension`. The fragment holds a TextNode per line and a
// LineBreakNode between lines, so about twice as many nodes as lines. The
// `unit-size` project runs this file on a child process's main thread, whose
// argument limit (roughly 100,000 to 125,000 on Node) is the one production
// code runs under; spreading such a list into `append(...)` throws `RangeError:
// Maximum call stack size exceeded` there.

import {
  $insertDataTransferForRichText,
  ClipboardDOMImportExtension,
} from '@lexical/clipboard';
import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {
  $createHeadingNode,
  $isHeadingNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isLineBreakNode,
  $isRangeSelection,
} from 'lexical';
import {assert, expect, test} from 'vitest';

import {LINES} from '../utils/sizeLimit';

function $initialHeadingState(): void {
  const text = $createTextNode('Heading text');
  $getRoot().clear().append($createHeadingNode('h1').append(text));
  text.select(0, text.getTextContentSize());
}

function dataTransferWithHtml(html: string): DataTransfer {
  return {
    getData: (type: string) => (type === 'text/html' ? html : ''),
  } as unknown as DataTransfer;
}

test(`pasting ${LINES} inline lines over selected heading text keeps the heading`, () => {
  const lines = Array.from({length: LINES}, (_, i) => `line ${i}`);
  const html = lines.map(line => `<span>${line}</span>`).join('<br>');
  using editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: $initialHeadingState,
      dependencies: [RichTextExtension, ClipboardDOMImportExtension],
      name: 'host',
    }),
  );
  editor.update(
    () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected RangeSelection');
      $insertDataTransferForRichText(
        dataTransferWithHtml(html),
        selection,
        editor,
      );
    },
    {discrete: true},
  );
  editor.read(() => {
    const root = $getRoot();
    expect(root.getChildrenSize()).toBe(1);
    const heading = root.getFirstChild();
    assert($isHeadingNode(heading), 'expected HeadingNode');
    expect(heading.getTag()).toBe('h1');
    expect(heading.getChildrenSize()).toBe(LINES * 2 - 1);
    expect($isLineBreakNode(heading.getChildAtIndex(1))).toBe(true);
    expect(heading.getTextContent()).toBe(lines.join('\n'));
  });
});
