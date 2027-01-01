/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Selection when a binding reads the whole document. See CollaborationSelectionChange in
// @lexical/react for the changes of a collaborator.

import {
  createBindingV2__EXPERIMENTAL,
  createYjsBinding,
  type Provider,
  syncYjsStateToLexical,
  syncYjsStateToLexicalV2__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $setSelection,
  COMMAND_PRIORITY_LOW,
  createEditor,
  SELECTION_CHANGE_COMMAND,
  TextNode,
} from 'lexical';
import {expect, onTestFinished, test} from 'vitest';
import {Doc, XmlElement, XmlText} from 'yjs';

const provider = {
  awareness: {
    getLocalState: () => null,
    getStates: () => new Map(),
    off: () => {},
    on: () => {},
    setLocalState: () => {},
    setLocalStateField: () => {},
  },
  connect: () => {},
  disconnect: () => {},
  off: () => {},
  on: () => {},
} as unknown as Provider;

test('reading an empty v1 document preserves the local content and selection', () => {
  const editor = createEditor();
  const doc = new Doc();
  onTestFinished(() => doc.destroy());
  editor.update(
    () => {
      const text = $createTextNode('Local draft');
      $getRoot().append($createParagraphNode().append(text));
      text.select(2, 5);
    },
    {discrete: true},
  );
  const binding = createYjsBinding({
    doc,
    docMap: new Map([['main', doc]]),
    editor,
    id: 'main',
  });
  onTestFinished(() => binding.root.destroy(binding));
  syncYjsStateToLexical(binding, provider);
  editor.getEditorState().read(() => {
    expect($getRoot().getTextContent()).toBe('Local draft');
    expect($getSelection()?.getTextContent()).toBe('cal');
  });
});

test.each([
  ['a caret in it is announced once', 'text', true, 1],
  ['no selection is not', null, true, 0],
  ['nor a caret in an editor that is not in the page', 'text', false, 0],
] as const)(
  'reading the document again runs no transform: %s',
  (_name, caret, inPage, calls) => {
    const element = document.createElement('div');
    element.contentEditable = 'true';
    if (inPage) {
      document.body.append(element);
      onTestFinished(() => element.remove());
    }
    const editor = createEditor({
      onError: error => {
        throw error;
      },
    });
    editor.setRootElement(element);
    onTestFinished(() => editor.setRootElement(null));
    const doc = new Doc();
    const binding = createBindingV2__EXPERIMENTAL(
      editor,
      'main',
      doc,
      new Map([['main', doc]]),
    );
    const paragraph = new XmlElement('paragraph');
    paragraph.insert(0, [new XmlText('hello')]);
    binding.root.insert(0, [paragraph]);
    syncYjsStateToLexicalV2__EXPERIMENTAL(binding, provider);
    editor.update(
      () => {
        if (caret === null) {
          $setSelection(null);
        } else {
          $getRoot().selectEnd();
        }
      },
      {discrete: true},
    );
    const seen: string[] = [];
    editor.registerNodeTransform(TextNode, node => {
      seen.push(node.getTextContent());
    });
    editor.update(() => {}, {discrete: true});
    seen.length = 0;
    let announced = 0;
    editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        announced++;
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    syncYjsStateToLexicalV2__EXPERIMENTAL(binding, provider);
    expect(editor.read(() => $getRoot().getTextContent())).toBe('hello');
    expect(announced).toBe(calls);
    expect(seen).toEqual([]);
  },
);
