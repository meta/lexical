/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {createEmptyHistoryState, registerHistory} from '@lexical/history';
import {$createLinkNode, $isLinkNode, LinkNode} from '@lexical/link';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $fullReconcile,
  $getRoot,
  $isElementNode,
  $isTextNode,
  COLLABORATION_TAG,
  defineExtension,
  HISTORIC_TAG,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  REDO_COMMAND,
  type SerializedEditorState,
  UNDO_COMMAND,
} from 'lexical';
import {$assertNodeType} from 'lexical/src/__tests__/utils';
import {afterEach, describe, expect, onTestFinished, test, vi} from 'vitest';

// A paragraph whose stored textFormat (0) is not the format of its first
// text (bold), as a client that never rendered it writes it, and a second
// paragraph
const STATE = {
  root: {
    children: [
      {
        children: [
          {
            detail: 0,
            format: 1,
            mode: 'normal',
            style: 'color: red',
            text: 'bold',
            type: 'text',
            version: 1,
          },
        ],
        direction: null,
        format: '',
        indent: 0,
        textFormat: 0,
        textStyle: '',
        type: 'paragraph',
        version: 1,
      },
      {
        children: [
          {
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: 'plain',
            type: 'text',
            version: 1,
          },
        ],
        direction: null,
        format: '',
        indent: 0,
        textFormat: 0,
        textStyle: '',
        type: 'paragraph',
        version: 1,
      },
    ],
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
} as unknown as SerializedEditorState;

function $firstParagraph() {
  return $assertNodeType($getRoot().getFirstChild(), $isElementNode);
}

function $firstText() {
  return $assertNodeType($getRoot().getFirstDescendant(), $isTextNode);
}

function $firstParagraphTextFields(): [number, string] {
  const paragraph = $firstParagraph();
  return [paragraph.getTextFormat(), paragraph.getTextStyle()];
}

describe('derived textFormat and textStyle of an element', () => {
  let root: HTMLElement;
  afterEach(() => {
    root.remove();
  });

  /**
   * An editor showing STATE, set before the root element: its first render
   * creates the DOM and derives nothing.
   */
  function setup(): LexicalEditor {
    const editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        dependencies: [RichTextExtension],
        name: 'derived-text-fields',
        nodes: () => [LinkNode],
        onError: e => {
          throw e;
        },
      }),
    );
    onTestFinished(() => editor.dispose());
    root = document.createElement('div');
    root.contentEditable = 'true';
    document.body.appendChild(root);
    editor.setEditorState(editor.parseEditorState(STATE));
    editor.setRootElement(root);
    return editor;
  }

  test.each([
    {paragraph: [0, ''], tag: COLLABORATION_TAG},
    {paragraph: [2, 'color: blue'], tag: HISTORIC_TAG},
  ])(
    '$tag updates the link fields but only collaboration preserves the paragraph fields',
    ({paragraph, tag}) => {
      const editor = setup();
      editor.update(
        () => {
          const link = $createLinkNode('https://lexical.dev');
          $firstParagraph()
            .clear()
            .append(link.append($createTextNode('link')));
        },
        {discrete: true},
      );
      editor.update(
        () => {
          $firstText().setFormat('italic').setStyle('color: blue');
        },
        {discrete: true, tag},
      );
      expect(editor.read($firstParagraphTextFields)).toEqual(paragraph);
      const linkFields = editor.read('latest', () => {
        const link = $assertNodeType(
          $firstParagraph().getFirstChild(),
          $isLinkNode,
        );
        return [link.getTextFormat(), link.getTextStyle()];
      });
      expect(linkFields).toEqual([2, 'color: blue']);

      editor.update(() => $firstText().setTextContent('edited'), {
        discrete: true,
      });
      expect(editor.read($firstParagraphTextFields)).toEqual([
        2,
        'color: blue',
      ]);
    },
  );

  test('emptying a paragraph after a remote edit keeps its earlier fields', () => {
    const editor = setup();
    editor.update(() => $firstText().setTextContent('edited'), {
      discrete: true,
    });
    expect(editor.read($firstParagraphTextFields)).toEqual([1, 'color: red']);
    editor.update(
      () => {
        $firstText().setFormat(0).setStyle('');
      },
      {discrete: true, tag: COLLABORATION_TAG},
    );
    editor.update(() => $firstParagraph().clear(), {discrete: true});
    expect(editor.read($firstParagraphTextFields)).toEqual([1, 'color: red']);
  });

  test('plain editor undo and redo derive the fields from the restored text', () => {
    const editor = setup();
    onTestFinished(registerHistory(editor, createEmptyHistoryState(), 0));
    editor.update(
      () => {
        const text = $createTextNode('bold')
          .setFormat('bold')
          .setStyle('color: red');
        $getRoot().clear().append($createParagraphNode().append(text));
      },
      {discrete: true},
    );
    expect(editor.read($firstParagraphTextFields)).toEqual([0, '']);
    editor.update(
      () => {
        $firstText().setFormat('italic').setStyle('color: blue');
      },
      {discrete: true, tag: HISTORY_PUSH_TAG},
    );
    expect(editor.read($firstParagraphTextFields)).toEqual([2, 'color: blue']);
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(editor.read($firstParagraphTextFields)).toEqual([1, 'color: red']);
    editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(editor.read($firstParagraphTextFields)).toEqual([2, 'color: blue']);
  });

  test('a full reconcile changes no element that the update did not change', () => {
    const editor = setup();
    expect(editor.read($firstParagraphTextFields)).toEqual([0, '']);
    const listener = vi.fn();
    editor.registerUpdateListener(({dirtyElements, dirtyLeaves}) =>
      listener([...dirtyElements.keys()], [...dirtyLeaves]),
    );
    editor.update($fullReconcile, {discrete: true});
    expect(editor.read($firstParagraphTextFields)).toEqual([0, '']);
    expect(listener).toHaveBeenCalledTimes(1);
    // Only the root, which a full reconcile marks
    expect(listener).toHaveBeenLastCalledWith(['root'], []);
  });

  test('a full reconcile with an edit derives them for the element it changes only', () => {
    const editor = setup();
    editor.update(
      () => {
        $fullReconcile();
        const paragraph = $getRoot().getLastChild();
        const text = $isElementNode(paragraph)
          ? paragraph.getFirstChild()
          : null;
        if ($isTextNode(text)) {
          text.toggleFormat('italic');
          text.setStyle('color: blue');
        }
      },
      {discrete: true},
    );
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(paragraph =>
            $isElementNode(paragraph)
              ? [paragraph.getTextFormat(), paragraph.getTextStyle()]
              : null,
          ),
      ),
    ).toEqual([
      [0, ''],
      [2, 'color: blue'],
    ]);
  });

  test('an element whose first text changes takes its format and style', () => {
    const editor = setup();
    editor.update(
      () => {
        const paragraph = $getRoot().getLastChild();
        const text = $isElementNode(paragraph)
          ? paragraph.getFirstChild()
          : null;
        if ($isTextNode(text)) {
          text.toggleFormat('italic');
          text.setStyle('color: blue');
        }
      },
      {discrete: true},
    );
    expect(
      editor.read(() => {
        const paragraph = $getRoot().getLastChild();
        return $isElementNode(paragraph)
          ? [paragraph.getTextFormat(), paragraph.getTextStyle()]
          : null;
      }),
    ).toEqual([2, 'color: blue']);
  });
});
