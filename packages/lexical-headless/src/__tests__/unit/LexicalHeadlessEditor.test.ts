/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {createHeadlessEditor} from '@lexical/headless';
import {withDOM} from '@lexical/headless/dom';
import {$generateHtmlFromNodes} from '@lexical/html';
import {JSDOM} from 'jsdom';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  COMMAND_PRIORITY_NORMAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  type EditorState,
  type LexicalEditor,
  ParagraphNode,
  type RangeSelection,
} from 'lexical';
import * as vm from 'node:vm';
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';

import {isEmptyNavigator} from '../utils';

describe('LexicalHeadlessEditor', () => {
  let editor: LexicalEditor;

  async function update(updateFn: () => void) {
    editor.update(updateFn);
    await Promise.resolve();
  }

  function assertEditorState(
    editorState: EditorState,
    nodes: Record<string, unknown>[],
  ) {
    const nodesFromState = Array.from(editorState._nodeMap.values());
    expect(nodesFromState).toEqual(
      nodes.map(node => expect.objectContaining(node)),
    );
  }

  beforeEach(() => {
    editor = createHeadlessEditor({
      namespace: '',
      onError: error => {
        throw error;
      },
    });
  });

  it('should be headless environment', async () => {
    expect(typeof window === 'undefined').toBe(true);
    expect(typeof document === 'undefined').toBe(true);
    expect(typeof navigator === 'undefined' || isEmptyNavigator()).toBe(true);
  });

  it('throws from DOM-only methods', () => {
    expect(() => editor.getRootElement()).toThrow(
      'getRootElement is not supported in headless mode',
    );
    expect(() => editor.registerRootListener(() => {})).toThrow(
      'registerRootListener is not supported in headless mode',
    );
  });

  it('can update editor', async () => {
    await update(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('Hello').toggleFormat('bold'),
          $createTextNode('world'),
        ),
      );
    });

    assertEditorState(editor.getEditorState(), [
      {
        __key: 'root',
      },
      {
        __type: 'paragraph',
      },
      {
        __format: 1,
        __text: 'Hello',
        __type: 'text',
      },
      {
        __format: 0,
        __text: 'world',
        __type: 'text',
      },
    ]);
  });

  it('can set editor state from json', async () => {
    editor.setEditorState(
      editor.parseEditorState(
        '{"root":{"children":[{"children":[{"detail":0,"format":1,"mode":"normal","style":"","text":"Hello","type":"text","version":1},{"detail":0,"format":0,"mode":"normal","style":"","text":"world","type":"text","version":1}],"direction":"ltr","format":"","indent":0,"type":"paragraph","version":1}],"direction":"ltr","format":"","indent":0,"type":"root","version":1}}',
      ),
    );

    assertEditorState(editor.getEditorState(), [
      {
        __key: 'root',
      },
      {
        __type: 'paragraph',
      },
      {
        __format: 1,
        __text: 'Hello',
        __type: 'text',
      },
      {
        __format: 0,
        __text: 'world',
        __type: 'text',
      },
    ]);
  });

  it('can register listeners', async () => {
    const onUpdate = vi.fn();
    const onCommand = vi.fn();
    const onTransform = vi.fn();
    const onTextContent = vi.fn();

    editor.registerUpdateListener(onUpdate);
    editor.registerCommand(
      CONTROLLED_TEXT_INSERTION_COMMAND,
      onCommand,
      COMMAND_PRIORITY_NORMAL,
    );
    editor.registerNodeTransform(ParagraphNode, onTransform);
    editor.registerTextContentListener(onTextContent);

    await update(() => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('Hello').toggleFormat('bold'),
          $createTextNode('world'),
        ),
      );
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'foo');
    });

    expect(onUpdate).toHaveBeenCalled();
    expect(onCommand).toHaveBeenCalledWith('foo', expect.anything());
    expect(onTransform).toHaveBeenCalledWith(
      expect.objectContaining({__type: 'paragraph'}),
    );
    expect(onTextContent).toHaveBeenCalledWith('Helloworld');
  });

  it('can preserve selection for pending editor state (within update loop)', async () => {
    await update(() => {
      const textNode = $createTextNode('Hello world');
      $getRoot().append($createParagraphNode().append(textNode));
      textNode.select(1, 2);
    });

    await update(() => {
      const selection = $getSelection() as RangeSelection;
      expect(selection.anchor).toEqual(
        expect.objectContaining({offset: 1, type: 'text'}),
      );
      expect(selection.focus).toEqual(
        expect.objectContaining({offset: 2, type: 'text'}),
      );
    });
  });

  function setupDom() {
    const jsdom = new JSDOM();

    const _window = global.window;
    const _document = global.document;

    // @ts-expect-error
    global.window = jsdom.window;
    global.document = jsdom.window.document;

    return () => {
      global.window = _window;
      global.document = _document;
    };
  }

  it('can generate html from the nodes when dom is set', async () => {
    editor.setEditorState(
      // "hello world"
      editor.parseEditorState(
        `{"root":{"children":[{"children":[{"detail":0,"format":0,"mode":"normal","style":"","text":"hello world","type":"text","version":1}],"direction":"ltr","format":"","indent":0,"type":"paragraph","version":1}],"direction":"ltr","format":"","indent":0,"type":"root","version":1}}`,
      ),
    );

    const cleanup = setupDom();

    const html = editor.read('latest', () =>
      $generateHtmlFromNodes(editor, null),
    );

    cleanup();

    expect(html).toBe(
      '<p dir="ltr"><span style="white-space: pre-wrap;">hello world</span></p>',
    );
  });

  describe('withDOM', () => {
    it('uses happy-dom from node', () => {
      expect(typeof window).toBe('undefined');
      const names = [
        'window',
        'document',
        'MutationObserver',
        'DOMParser',
        'getComputedStyle',
      ];
      const descriptors = () =>
        names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
      const before = descriptors();
      withDOM(() => {
        expect(typeof window).toBe('object');
        expect('happyDOM' in window && typeof window.happyDOM).toBe('object');
      });
      expect(descriptors()).toEqual(before);
    });
    it('restores globals that existed before', () => {
      const sentinel = {};
      Object.assign(globalThis, {DOMParser: sentinel});
      onTestFinished(() => {
        delete (globalThis as Record<string, unknown>).DOMParser;
      });
      withDOM(win => {
        expect(globalThis.DOMParser).toBe(win.DOMParser);
      });
      expect(globalThis.DOMParser).toBe(sentinel);
    });
    it('uses a window without a node:vm context (for workerd)', () => {
      withDOM(win => {
        expect(vm.isContext(win)).toBe(false);
        // A happy-dom Window contextified with node:vm has its own built-ins
        expect(win.Array).toBe(Array);
        for (const name of ['eval', 'escape', 'unescape'] as const) {
          expect(typeof win[name]).toBe('function');
        }
        const doc = new win.DOMParser().parseFromString(
          '<iframe srcdoc="<p>x</p>"></iframe>',
          'text/html',
        );
        const frameWindow = doc.querySelector('iframe')!.contentWindow!;
        expect(vm.isContext(frameWindow)).toBe(false);
        expect(frameWindow.document.body.innerHTML).toBe('<p>x</p>');
      });
    });
    it('can generate html withDOM', () => {
      editor.setEditorState(
        // "hello world"
        editor.parseEditorState(
          `{"root":{"children":[{"children":[{"detail":0,"format":0,"mode":"normal","style":"","text":"hello world","type":"text","version":1}],"direction":"ltr","format":"","indent":0,"type":"paragraph","version":1}],"direction":"ltr","format":"","indent":0,"type":"root","version":1}}`,
        ),
      );
      const html = withDOM(() =>
        editor.read('latest', () => $generateHtmlFromNodes(editor, null)),
      );

      expect(html).toBe(
        '<p dir="ltr"><span style="white-space: pre-wrap;">hello world</span></p>',
      );
    });
  });
});
