/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  $generateNodesFromDOM,
  DOMImportExtension,
} from '@lexical/html';
import {
  $isListItemNode,
  $isListNode,
  ListExtension,
  ListItemBlocksExtension,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {$getEditor, $getRoot, defineExtension, type LexicalNode} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// Content after a nested list in the same `<li>` goes in an item of its own
// after the nested list, which keeps the item's checked state.

const IMPORTERS: [string, (dom: Document) => LexicalNode[]][] = [
  [
    'DOMImportExtension',
    dom =>
      getExtensionDependencyFromEditor(
        $getEditor(),
        DOMImportExtension,
      ).output.$generateNodesFromDOM(dom),
  ],
  ['$generateNodesFromDOM', dom => $generateNodesFromDOM($getEditor(), dom)],
];
const checkbox = (checked: boolean) =>
  `<input type="checkbox"${checked ? ' checked' : ''}>`;
const FORMS: [string, (checked: boolean, content: string) => string][] = [
  [
    'a checkbox input',
    (checked, content) =>
      `<li class="task-list-item">${checkbox(checked)}${content}</li>`,
  ],
  [
    'aria-checked',
    (checked, content) =>
      `<li role="checkbox" aria-checked="${checked}">${content}</li>`,
  ],
];
const CASES = IMPORTERS.flatMap(([importer, $import]) =>
  FORMS.flatMap(([form, li]) =>
    [false, true].flatMap(blocks =>
      [false, true].map(checked => ({
        $import,
        blocks,
        checked,
        form,
        importer,
        li,
      })),
    ),
  ),
);

describe('HTML import of a checklist item with content after a nested list', () => {
  test.each(CASES)(
    '$importer, $form, blocks in items $blocks: both parts are checked $checked',
    ({$import, blocks, checked, li}) => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: blocks ? [ListItemBlocksExtension] : [ListExtension],
          name: 'host',
        }),
      );
      const html = `<ul class="contains-task-list" __lexicallisttype="check">${li(
        checked,
        'a<ul><li>b</li></ul>c',
      )}${li(!checked, 'd')}</ul>`;
      editor.update(
        () => {
          const dom = new DOMParser().parseFromString(html, 'text/html');
          $getRoot()
            .clear()
            .append(...$import(dom));
        },
        {discrete: true},
      );
      const items = editor.read(() => {
        const list = $getRoot().getFirstChild();
        assert($isListNode(list), 'a list');
        expect(list.getListType()).toBe('check');
        return list
          .getChildren()
          .filter($isListItemNode)
          .filter(item => !$isListNode(item.getFirstChild()))
          .map(item => [item.getTextContent(), item.getChecked()]);
      });
      expect(items).toEqual([
        ['a', checked],
        ['c', checked],
        ['d', !checked],
      ]);
    },
  );

  test.each(
    IMPORTERS.flatMap(([importer, $import]) =>
      [true, false].map(checked => ({$import, checked, importer})),
    ),
  )(
    '$importer: a block after the nested list of an item checked $checked is exported back into that item',
    ({$import, checked}) => {
      using editor = buildEditorFromExtensions(
        defineExtension({
          dependencies: [ListItemBlocksExtension, RichTextExtension],
          name: 'host',
        }),
      );
      const [, li] = FORMS[0];
      const read = (html: string) => {
        editor.update(
          () => {
            const dom = new DOMParser().parseFromString(html, 'text/html');
            $getRoot()
              .clear()
              .append(...$import(dom));
          },
          {discrete: true},
        );
        return editor.read(() => {
          const list = $getRoot().getFirstChild();
          assert($isListNode(list), 'a list');
          return list
            .getChildren()
            .filter($isListItemNode)
            .map(item => [item.getTextContent().trim(), item.getChecked()]);
        });
      };
      const items = read(
        `<ul class="contains-task-list" __lexicallisttype="check">${li(
          checked,
          'a<ul><li>b</li></ul><h2>c</h2>',
        )}${li(!checked, 'd')}</ul>`,
      );
      expect(items.filter(([text]) => text !== 'b')).toEqual([
        ['a', checked],
        ['c', checked],
        ['d', !checked],
      ]);
      const html = editor.read(() => $generateHtmlFromNodes(editor));
      const dom = new DOMParser().parseFromString(html, 'text/html');
      const top = [...dom.querySelectorAll('body > ul > li')];
      expect(top.map(item => item.textContent!.trim())).toEqual(['abc', 'd']);
      expect(read(html)).toEqual(items);
    },
  );
});
