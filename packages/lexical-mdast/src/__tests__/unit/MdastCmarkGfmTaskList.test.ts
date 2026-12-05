/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isTextNode,
  configExtension,
  defineExtension,
  TextNode,
} from 'lexical';
import {expect, it, onTestFinished, vi} from 'vitest';

import {parseEvents} from '../../cjkFriendly';
import {$convertToMarkdownString} from '../../MdastExportExtension';
import {
  MdastCommonMarkExtension,
  MdastExtension,
  MdastTaskListExtension,
} from '../../MdastExtension';

// Counts the parses of the export, which the cmark-gfm pass alone makes in
// a strict export.
vi.mock('../../cjkFriendly', async importOriginal => {
  const original = await importOriginal<typeof import('../../cjkFriendly')>();
  return {...original, parseEvents: vi.fn(original.parseEvents)};
});

// This file imports neither the package's index nor MdastTableExtension,
// whose escapes include the task list item's, so that the task list
// extension records its escapes itself, as it must in a bundle without
// tables.
it('searches the blocks one by one with task lists and no tables', () => {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        MdastCommonMarkExtension,
        MdastTaskListExtension,
        configExtension(MdastExtension, {
          exportRules: [
            {
              $export: (node: TextNode) =>
                $isTextNode(node)
                  ? {type: 'html' as const, value: node.getTextContent()}
                  : null,
              type: TextNode,
            },
          ],
        }),
      ],
      name: '[root]',
    }),
  );
  onTestFinished(() => editor.dispose());
  editor.update(
    () =>
      $getRoot()
        .clear()
        .append(
          ...[
            ...Array.from({length: 40}, (_, i) => `fill ${i}.`),
            'x ©_a_',
          ].map(text => $createParagraphNode().append($createTextNode(text))),
        ),
    {discrete: true},
  );
  vi.mocked(parseEvents).mockClear();
  const out = editor.read('latest', () => $convertToMarkdownString());
  expect(out.endsWith('\n\nx &#xA9;_a_')).toBe(true);
  const lengths = vi
    .mocked(parseEvents)
    .mock.calls.map(([text]) => text.length);
  expect(lengths.length).toBeGreaterThan(0);
  expect(Math.max(...lengths) * 2).toBeLessThan(out.length);
});
