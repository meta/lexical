/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  $generateNodesFromDOM,
  $generateNodesFromDOMViaExtension,
} from '@lexical/html';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
  type TextFormatType,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// A TextNode renders only one of code, highlight, subscript and superscript
// as its outer tag (in that order of precedence). These combinations used to
// export only the winning tag, so the other formats were lost on an HTML
// round trip.
const COMBINATIONS: TextFormatType[][] = [
  ['code', 'highlight'],
  ['code', 'subscript'],
  ['code', 'superscript'],
  ['highlight', 'subscript'],
  ['highlight', 'superscript'],
  ['bold', 'italic', 'code', 'highlight', 'subscript'],
];

const extension = defineExtension({
  $initialEditorState: null,
  dependencies: [RichTextExtension],
  name: '[text-format-outer-tag-round-trip]',
});

function buildEditor() {
  return buildEditorFromExtensions(extension);
}

function $seed(formats: TextFormatType[]) {
  const textNode = $createTextNode('Hello');
  for (const format of formats) {
    textNode.toggleFormat(format);
  }
  $getRoot().clear().append($createParagraphNode().append(textNode));
}

function exportHtml(editor: LexicalEditor): string {
  return editor.read(() => $generateHtmlFromNodes(editor, null));
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body>${html}</body></html>`,
    'text/html',
  );
}

function onlyTextNode(nodes: LexicalNode[]): LexicalNode {
  assert(nodes.length === 1, 'expected a single paragraph');
  const [paragraph] = nodes;
  assert($isElementNode(paragraph), 'expected an ElementNode');
  const children = paragraph.getChildren();
  assert(children.length === 1, 'expected a single TextNode');
  return children[0];
}

const name = (formats: TextFormatType[]) => formats.join(' + ');

describe('Text formats that share the outer tag survive an HTML round trip', () => {
  test.each(COMBINATIONS.map(formats => [name(formats), formats] as const))(
    '$generateNodesFromDOM restores %s',
    (_name, formats) => {
      using editor = buildEditor();
      editor.update(() => $seed(formats), {discrete: true});
      const html = exportHtml(editor);

      editor.update(
        () => {
          const textNode = onlyTextNode(
            $generateNodesFromDOM(editor, parse(html)),
          );
          assert($isTextNode(textNode), 'expected a TextNode');
          expect(formats.filter(f => !textNode.hasFormat(f))).toEqual([]);
          expect(textNode.getTextContent()).toBe('Hello');
        },
        {discrete: true},
      );
    },
  );

  test.each(COMBINATIONS.map(formats => [name(formats), formats] as const))(
    '$generateNodesFromDOMViaExtension restores %s',
    (_name, formats) => {
      using editor = buildEditor();
      editor.update(() => $seed(formats), {discrete: true});
      const html = exportHtml(editor);

      editor.update(
        () => {
          const textNode = onlyTextNode(
            $generateNodesFromDOMViaExtension(parse(html)),
          );
          assert($isTextNode(textNode), 'expected a TextNode');
          expect(formats.filter(f => !textNode.hasFormat(f))).toEqual([]);
          expect(textNode.getTextContent()).toBe('Hello');
        },
        {discrete: true},
      );
    },
  );
});
