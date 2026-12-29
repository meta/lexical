/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $getClipboardDataFromSelection,
  $writeDragSourceToDataTransfer,
  ClipboardDOMImportExtension,
  ClipboardImportExtension,
  setLexicalClipboardDataTransfer,
} from '@lexical/clipboard';
import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {PlainTextExtension} from '@lexical/plain-text';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type AnyLexicalExtensionArgument,
  COMMAND_PRIORITY_HIGH,
  configExtension,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  CUT_COMMAND,
  defineExtension,
  DROP_COMMAND,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  PASTE_COMMAND,
  REDO_COMMAND,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';

const HTML = {'text/html': '<b>new</b>'};
const LEXICAL = {
  'application/x-lexical-editor': JSON.stringify({
    namespace: 'paste',
    nodes: [{text: 'new', type: 'text', version: 1}],
  }),
};
const UNREADABLE = {'application/x-lexical-editor': '{'};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function mount(
  name: string,
  text: string,
  options: {
    dependencies?: AnyLexicalExtensionArgument[];
    editorExtension?: AnyLexicalExtensionArgument;
    host?: Element;
    parentEditor?: LexicalEditor;
    rethrow?: boolean;
  } = {},
) {
  const {
    dependencies = [],
    editorExtension = RichTextExtension,
    host = document.body,
    parentEditor,
    rethrow,
  } = options;
  const errors: string[] = [];
  const root = document.createElement('div');
  root.contentEditable = 'true';
  host.append(root);
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode(text)));
      },
      dependencies: [editorExtension, ...dependencies],
      name,
      namespace: 'paste',
      onError: error => {
        errors.push(error.message);
        if (rethrow) {
          throw error;
        }
      },
      parentEditor,
    }),
  );
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  return {
    editor,
    errors,
    root,
    select: (start: number, end = start) =>
      editor.update(
        () => {
          $getRoot().getAllTextNodes()[0].select(start, end);
        },
        {discrete: true},
      ),
    selected: () =>
      editor.read(() => {
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'a range');
        return selection.getTextContent();
      }),
    text: () => editor.read(() => $getRoot().getTextContent()),
  };
}
type Mounted = ReturnType<typeof mount>;

/** Every insert of nodes deletes the selection, inserts half, then throws. */
function failInserts({editor}: Mounted) {
  return editor.registerCommand(
    SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
    ({selection}) => {
      assert($isRangeSelection(selection), 'a range');
      selection.insertText('half');
      throw new Error('insert failed');
    },
    COMMAND_PRIORITY_HIGH,
  );
}

function transfer(data: Record<string, string>): DataTransfer {
  const dataTransfer = new DataTransfer();
  for (const [type, value] of Object.entries(data)) {
    dataTransfer.setData(type, value);
  }
  return dataTransfer;
}

function paste({editor}: Mounted, data: Record<string, string>): boolean {
  return editor.dispatchCommand(
    PASTE_COMMAND,
    new ClipboardEvent('paste', {
      cancelable: true,
      clipboardData: transfer(data),
    }),
  );
}

describe('a paste whose insert fails', () => {
  test.each([
    ['HTML', HTML],
    ['Lexical nodes', LEXICAL],
    ['Lexical nodes and HTML', {...LEXICAL, ...HTML}],
    ['Lexical nodes that cannot be read, and HTML', {...UNREADABLE, ...HTML}],
  ])('keeps the selected text and the selection: %s', (_name, data) => {
    const host = mount('host', 'a word b');
    failInserts(host);
    host.select(2, 6);
    paste(host, data);
    expect(host.text()).toBe('a word b');
    expect(host.selected()).toBe('word');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('inserts nothing where nothing is selected', () => {
    const host = mount('host', 'a b');
    failInserts(host);
    host.select(2);
    paste(host, HTML);
    expect(host.text()).toBe('a b');
    expect(host.errors).toEqual(['insert failed']);
  });

  test.each(['text/plain', 'text/uri-list'])(
    'still falls back to %s, as before',
    type => {
      const host = mount('host', 'a b');
      // Nothing is inserted before the failure here.
      host.editor.registerCommand(
        SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
        () => {
          throw new Error('insert failed');
        },
        COMMAND_PRIORITY_HIGH,
      );
      host.select(0, 1);
      paste(host, {...LEXICAL, ...HTML, [type]: 'plain'});
      expect(host.text()).toBe('plain b');
      expect(host.errors).toEqual([]);
      expect(console.error).toHaveBeenCalledTimes(2);
    },
  );

  test('still falls back where a handler of the app starts an import of its own', () => {
    const inner = vi.fn();
    const host = mount('host', 'a word b', {
      dependencies: [
        configExtension(ClipboardImportExtension, {
          $importMimeType: {
            'app/custom': [
              (_data, selection) => {
                const imported = getExtensionDependencyFromEditor(
                  host.editor,
                  ClipboardImportExtension,
                ).output.$insertDataTransfer(transfer(HTML), selection);
                inner(imported);
                return imported;
              },
            ],
          },
          priority: {'app/custom': 5},
        }),
      ],
    });
    failInserts(host);
    host.select(2, 6);
    paste(host, {'app/custom': 'x', 'text/plain': ' plain'});
    expect(inner).toHaveBeenCalledWith(false);
    expect(host.text()).toBe('a half plain b');
    expect(host.errors).toEqual([]);

    host.select(2, 6);
    paste(host, {'app/custom': 'x'});
    expect(host.text()).toBe('a half plain b');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('of a handler into another editor fails there, and not in this one', () => {
    const other = mount('other', 'other text');
    const host = mount('host', 'a word b', {
      dependencies: [
        configExtension(ClipboardImportExtension, {
          $importMimeType: {
            'app/custom': [
              () => {
                paste(other, HTML);
                return false;
              },
            ],
          },
          priority: {'app/custom': 5},
        }),
      ],
    });
    failInserts(other);
    other.select(0, 5);
    host.select(2, 6);
    paste(host, {'app/custom': 'x'});
    expect([host.text(), other.text()]).toEqual(['a word b', 'other text']);
    expect([host.errors, other.errors]).toEqual([[], ['insert failed']]);
  });

  test('counts as pasted where a handler of the app takes over', () => {
    const host = mount('host', 'a word b', {
      dependencies: [
        configExtension(ClipboardImportExtension, {
          $importMimeType: {
            'text/html': [
              (_data, _selection, $next) => {
                if (!$next()) {
                  const selection = $getSelection();
                  assert($isRangeSelection(selection), 'a range');
                  selection.insertText(' app');
                }
                return true;
              },
            ],
          },
        }),
      ],
    });
    failInserts(host);
    host.select(2, 6);
    paste(host, HTML);
    expect(host.text()).toBe('a half app b');
    expect(host.errors).toEqual([]);
  });

  test('discards what else the update changed, with updates not committed yet', () => {
    const host = mount('host', 'a word b');
    failInserts(host);
    host.select(2, 6);
    const $append = (text: string) => () => {
      $getRoot().append($createParagraphNode().append($createTextNode(text)));
    };
    host.editor.update($append('pending'));
    host.editor.update(() => {
      $append('same update')();
      paste(host, HTML);
    });
    expect(host.text()).toBe('a word b');
    host.editor.update($append('next'), {discrete: true});
    expect(host.text()).toBe('a word b\n\nnext');
  });

  test('after a cut leaves the cut as it is', async () => {
    const host = mount('host', 'a word b');
    failInserts(host);
    host.select(2, 6);
    const clipboardData = new DataTransfer();
    host.editor.dispatchCommand(
      CUT_COMMAND,
      new ClipboardEvent('cut', {cancelable: true, clipboardData}),
    );
    await vi.waitFor(() => expect(host.text()).toBe('a  b'));
    const data = {'text/html': clipboardData.getData('text/html')};
    expect(data['text/html']).toContain('word');
    paste(host, data);
    expect(host.text()).toBe('a  b');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('is no undo step, and keeps what can be redone', () => {
    const host = mount('host', 'a word b', {
      dependencies: [configExtension(HistoryExtension, {delay: 0})],
    });
    const {output} = getExtensionDependencyFromEditor(
      host.editor,
      HistoryExtension,
    );
    host.select(8);
    for (const text of ['1', '2']) {
      host.editor.update(
        () => {
          $getRoot().selectEnd().insertText(text);
        },
        {discrete: true, tag: HISTORY_PUSH_TAG},
      );
    }
    host.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(host.text()).toBe('a word b1');
    const {undoStack, redoStack} = output.historyState.peek();
    const steps = [undoStack.length, redoStack.length];
    failInserts(host);
    host.select(2, 6);
    paste(host, HTML);
    expect(host.errors).toEqual(['insert failed']);
    expect([undoStack.length, redoStack.length]).toEqual(steps);
    host.editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(host.text()).toBe('a word b12');
  });

  test('goes to an onError that throws, and the next paste works', () => {
    const host = mount('host', 'a word b', {rethrow: true});
    const stop = failInserts(host);
    host.select(2, 6);
    expect(() => paste(host, HTML)).toThrow('insert failed');
    expect(host.text()).toBe('a word b');
    expect(host.selected()).toBe('word');
    stop();
    expect(paste(host, HTML)).toBe(true);
    expect(host.text()).toBe('a new b');
  });

  test('in a nested editor leaves both editors as they are', () => {
    const parent = mount('parent', 'parent');
    const nested = mount('nested', 'a word b', {
      host: parent.root,
      parentEditor: parent.editor,
    });
    failInserts(nested);
    parent.select(0, 6);
    nested.select(2, 6);
    expect(paste(nested, HTML)).toBe(true);
    expect([parent.text(), nested.text()]).toEqual(['parent', 'a word b']);
    expect([parent.errors, nested.errors]).toEqual([[], ['insert failed']]);
  });
});

test('data that cannot be read is only logged, as before', () => {
  const host = mount('host', 'a word b');
  host.select(2, 6);
  paste(host, UNREADABLE);
  expect(host.text()).toBe('a word b');
  expect(host.selected()).toBe('word');
  expect(host.errors).toEqual([]);
  expect(console.error).toHaveBeenCalledTimes(1);
});

describe('a drop whose insert fails', () => {
  /** The first `length` characters of `source`, dragged without plain text. */
  function drag(source: Mounted, length: number): DataTransfer {
    const dataTransfer = new DataTransfer();
    source.select(0, length);
    source.editor.update(
      () => {
        setLexicalClipboardDataTransfer(
          dataTransfer,
          $getClipboardDataFromSelection(),
        );
        $writeDragSourceToDataTransfer(dataTransfer, source.editor);
      },
      {discrete: true},
    );
    dataTransfer.clearData('text/plain');
    return dataTransfer;
  }

  /** Drops at the end of `target`; the source's own deletions are counted. */
  function drop(target: Mounted, dataTransfer: DataTransfer, source = target) {
    const text = document.createTreeWalker(target.root, 4).nextNode();
    assert(text instanceof Text, 'a text');
    const range = document.createRange();
    range.setStart(text, text.length);
    Object.defineProperty(document, 'caretRangeFromPoint', {
      configurable: true,
      value: () => range,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'caretRangeFromPoint');
    });
    const deletions = vi.fn();
    source.root.addEventListener('beforeinput', deletions);
    const event = {
      clientX: 0,
      clientY: 0,
      dataTransfer,
      preventDefault: vi.fn(),
    };
    const handled = target.editor.dispatchCommand(
      DROP_COMMAND,
      event as unknown as DragEvent,
    );
    // Else the browser does its own drop, which deletes the dragged text.
    expect(event.preventDefault).toHaveBeenCalled();
    expect(handled).toBe(true);
    return deletions.mock.calls.length;
  }

  test('in the same editor keeps the dragged text', () => {
    const host = mount('host', 'drag me here');
    failInserts(host);
    drop(host, drag(host, 4));
    expect(host.text()).toBe('drag me here');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('through ClipboardDOMImportExtension keeps the dragged text', () => {
    const host = mount('host', 'drag me here', {
      dependencies: [ClipboardDOMImportExtension],
    });
    failInserts(host);
    const dataTransfer = drag(host, 4);
    dataTransfer.clearData('application/x-lexical-editor');
    drop(host, dataTransfer);
    expect(host.text()).toBe('drag me here');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('in a plain-text editor keeps the dragged text', () => {
    const host = mount('host', 'drag me here', {
      editorExtension: PlainTextExtension,
    });
    const dataTransfer = drag(host, 4);
    dataTransfer.setData('text/plain', 'drag');
    const failing = vi
      .spyOn(
        host.editor.read(() => Object.getPrototypeOf($createRangeSelection())),
        'insertRawText',
      )
      .mockImplementation(() => {
        throw new Error('insert failed');
      });
    drop(host, dataTransfer);
    expect(failing).toHaveBeenCalled();
    expect(host.text()).toBe('drag me here');
    expect(host.errors).toEqual(['insert failed']);
  });

  test('from another editor keeps the text there', () => {
    const source = mount('source', 'drag me');
    const target = mount('target', 'target');
    failInserts(target);
    expect(drop(target, drag(source, 4), source)).toBe(0);
    expect(target.text()).toBe('target');
    expect(target.errors).toEqual(['insert failed']);
  });

  test('in a nested editor does not go to its parent', () => {
    const source = mount('source', 'drag me');
    const parent = mount('parent', 'parent');
    const nested = mount('nested', 'caption', {
      host: parent.root,
      parentEditor: parent.editor,
    });
    failInserts(nested);
    expect(drop(nested, drag(source, 4), source)).toBe(0);
    expect([parent.text(), nested.text()]).toEqual(['parent', 'caption']);
    expect([parent.errors, nested.errors]).toEqual([[], ['insert failed']]);
  });

  test('that the browser handles inserts nothing', () => {
    const host = mount('host', 'a b');
    failInserts(host);
    host.select(2);
    host.editor.update(
      () => {
        host.editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, {
          dataTransfer: transfer(HTML),
        } as InputEvent);
      },
      {discrete: true},
    );
    expect(host.text()).toBe('a b');
    expect(host.errors).toEqual(['insert failed']);
  });
});
