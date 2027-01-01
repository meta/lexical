/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

/* eslint-disable no-console -- the guide's example logs */

import {buildEditorFromExtensions} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createTextNode,
  $getRoot,
  defineExtension,
  nodeSchema,
  ParagraphNode,
  stringValue,
  withField,
} from 'lexical';
import {readFileSync} from 'node:fs';
import {assert, expect, onTestFinished, test, vi} from 'vitest';

// The examples of packages/lexical/docs/agent-guide.md, copied verbatim, so
// that the type check and these tests cover them. The first test fails when
// the guide and a copy differ.

// #region card
const cardSchema = nodeSchema<CardNode>()({
  label: withField(stringValue(), {field: '__label'}),
});

export class CardNode extends ParagraphNode {
  __label: string = '';
  $config() {
    return this.config('card', {extends: ParagraphNode, json: cardSchema});
  }
  getLabel(): string {
    return this.getLatest().__label;
  }
  setLabel(label: string): this {
    const self = this.getWritable();
    self.__label = label;
    return self;
  }
}

export function $createCardNode(label = ''): CardNode {
  return $create(CardNode).setLabel(label);
}
// #endregion card

// #region log
export const LogExtension = defineExtension({
  name: '@my-app/log',
  register: editor =>
    editor.registerUpdateListener(({editorState}) => {
      console.log(
        editorState.read(() => $getRoot().getTextContent(), {editor}),
      );
    }),
});
// #endregion log

test('these are the examples of the guide', () => {
  const read = (file: string) =>
    readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const examples = Array.from(
    read('../../../docs/agent-guide.md').matchAll(
      /```ts\nimport \{([^}]*)\} from 'lexical';\n\n([^]*?)\n```/g,
    ),
    ([, names, code]) => ({code, names: names.split(',').map(s => s.trim())}),
  );
  const copies = Array.from(
    read('./AgentGuideExamples.test.ts').matchAll(
      /^\/\/ #region \w+\n([^]*?)\n\/\/ #endregion/gm,
    ),
    ([, code]) => code,
  );
  expect(copies).toHaveLength(2);
  expect(copies).toEqual(examples.map(({code}) => code));
  // The copies compile against the imports of this file, so the guide's own
  // are checked by name.
  expect(examples.map(({names}) => names)).toEqual([
    ['$create', 'nodeSchema', 'ParagraphNode', 'stringValue', 'withField'],
    ['$getRoot', 'defineExtension'],
  ]);
});

test("a card keeps its label, and the listener reads the editor's text", () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [RichTextExtension, LogExtension],
      name: 'test',
      nodes: () => [CardNode],
    }),
  );
  onTestFinished(() => editor.dispose());
  const $card = () => {
    const card = $getRoot().getFirstChild();
    assert(card instanceof CardNode);
    return card;
  };
  const update = (fn: () => void) => editor.update(fn, {discrete: true});

  update(() => {
    $getRoot().clear().append($createCardNode('A'));
  });
  update(() => {
    $card().append($createTextNode('text'));
  });
  expect(editor.read(() => $card().getLabel())).toBe('A');
  expect(log).toHaveBeenLastCalledWith('text');

  update(() => {
    $card().setLabel('B');
  });
  update(() => {
    $card().setIndent(1);
  });
  const saved = JSON.stringify(
    editor.read('latest', () => editor.getEditorState().toJSON()),
  );
  editor.setEditorState(editor.parseEditorState(saved));
  expect(editor.read(() => $card().getLabel())).toBe('B');
});
