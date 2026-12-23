/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/**
 * The mutation observer leaves text that the DOM gained within 100 ms of a
 * text entry (`textInput`) to the input handling, which reads it. That time
 * belongs to the root element the text was entered in, and the observer of
 * an editor only looks at its own root element's time: text entered in one
 * editor, or in the editor nested in it, no longer makes another editor skip
 * a change to its DOM text, such as an autocorrection. Text entered where no
 * root element is on the path (a plain input, a closed shadow root) still
 * counts for every editor. While an editor flushes its mutations, only it
 * reads its stored selection instead of the DOM selection.
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  DecoratorNode,
  defineExtension,
  isDOMTextNode,
  isHTMLElement,
  type LexicalEditor,
  type LexicalEditorWithDispose,
  TextNode,
} from 'lexical';
import {afterEach, assert, beforeEach, expect, test, vi} from 'vitest';

class HostNode extends DecoratorNode<null> {
  $config() {
    return this.config('test_text_entry_host', {extends: DecoratorNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
  decorate(): null {
    return null;
  }
}

let now = 0;
beforeEach(() => {
  // Every test starts long after the text entries of the ones before it.
  now += 100_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function mount(
  text: string,
  options: {disableEvents?: boolean; parent?: Node} = {},
): LexicalEditorWithDispose {
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode(text)),
          $create(HostNode),
        );
      },
      disableEvents: options.disableEvents,
      name: '@lexical/test/text-entry',
      nodes: [HostNode],
    }),
  );
  const root = document.createElement('div');
  root.contentEditable = 'true';
  (options.parent || document.body).appendChild(root);
  editor.setRootElement(root);
  return editor;
}

function textDOM(editor: LexicalEditor): Text {
  const key = editor.read(() => {
    const node = $getRoot().getFirstDescendant();
    assert($isTextNode(node));
    return node.getKey();
  });
  const text = editor.getElementByKey(key)!.firstChild;
  assert(isDOMTextNode(text));
  return text;
}

function enterText(target: Node): void {
  target.dispatchEvent(
    new Event('textInput', {bubbles: true, cancelable: true, composed: true}),
  );
}

function hostOf(editor: LexicalEditor): HTMLElement {
  const host = editor.getRootElement()!.lastElementChild;
  assert(isHTMLElement(host));
  return host;
}

/** Changes the DOM text as an autocorrection would; returns the first paragraph's text. */
async function autocorrect(editor: LexicalEditor): Promise<string> {
  textDOM(editor).data = 'the';
  await new Promise(resolve => setTimeout(resolve, 0));
  return editor.read(() => $getRoot().getFirstChildOrThrow().getTextContent());
}

test('text entered in another editor leaves the autocorrection to be read', async () => {
  using a = mount('teh');
  using b = mount('hello');
  enterText(textDOM(b));
  expect(await autocorrect(a)).toBe('the');
});

test.for([
  {action: 'skips', elapsed: 50, expected: 'teh'},
  {action: 'skips', elapsed: 100, expected: 'teh'},
  {action: 'reads', elapsed: 101, expected: 'the'},
])(
  'the same editor $action its DOM text $elapsed ms after the text entry',
  async ({elapsed, expected}) => {
    using a = mount('teh');
    enterText(textDOM(a));
    now += elapsed;
    expect(await autocorrect(a)).toBe(expected);
  },
);

test.for([
  {innerDisableEvents: false, outerDisableEvents: false},
  {innerDisableEvents: true, outerDisableEvents: false},
  {innerDisableEvents: false, outerDisableEvents: true},
])(
  'text entered in a nested editor counts for it only (inner disableEvents: $innerDisableEvents, outer: $outerDisableEvents)',
  async ({innerDisableEvents, outerDisableEvents}) => {
    using outer = mount('teh', {disableEvents: outerDisableEvents});
    using inner = mount('teh', {
      disableEvents: innerDisableEvents,
      parent: hostOf(outer),
    });
    enterText(textDOM(inner));
    expect(await autocorrect(outer)).toBe('the');
    expect(await autocorrect(inner)).toBe('teh');
  },
);

test('text entered outside every editor still counts for every editor', async () => {
  using a = mount('teh');
  const input = document.createElement('textarea');
  document.body.appendChild(input);
  enterText(input);
  expect(await autocorrect(a)).toBe('teh');
});

test('text entered behind a closed shadow root counts for every editor', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  using hidden = mount('teh', {parent: host.attachShadow({mode: 'closed'})});
  using a = mount('teh');
  enterText(textDOM(hidden));
  expect(await autocorrect(hidden)).toBe('teh');
  expect(await autocorrect(a)).toBe('teh');
});

test('the time stays with the root element when another editor takes it', async () => {
  using a = mount('teh');
  const root = a.getRootElement()!;
  enterText(textDOM(a));
  a.setRootElement(null);
  root.textContent = '';
  using b = mount('teh', {parent: document.createElement('div')});
  b.setRootElement(root);
  expect(await autocorrect(b)).toBe('teh');
});

test("another editor's mutation flush does not make an editor ignore its DOM selection", async () => {
  using a = mount('teh');
  using b = mount('hello');
  b.update(
    () => {
      const node = $getRoot().getFirstDescendant();
      assert($isTextNode(node));
      node.select(0, 0);
    },
    {discrete: true},
  );
  const bText = textDOM(b);
  let offset: number | null = null;
  // Registering a transform marks the existing nodes dirty: commit that first,
  // so that the transform below runs in A's mutation flush only.
  let armed = false;
  a.registerNodeTransform(TextNode, () => {
    if (!armed) {
      return;
    }
    armed = false;
    window.getSelection()!.setBaseAndExtent(bText, 2, bText, 2);
    b.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        offset = selection.anchor.offset;
      },
      {discrete: true},
    );
  });
  a.read(() => {});
  armed = true;
  expect(await autocorrect(a)).toBe('the');
  expect(offset).toBe(2);
});

test('text entered in a root element an editor left counts for every editor', async () => {
  using a = mount('teh');
  using other = mount('teh');
  const root = a.getRootElement()!;
  a.setRootElement(null);
  enterText(root);
  expect(await autocorrect(other)).toBe('teh');
});

test('an editor leaving a root element another editor took keeps it the new owner', async () => {
  using a = mount('teh');
  using other = mount('teh');
  const root = a.getRootElement()!;
  using b = mount('teh', {parent: document.createElement('div')});
  b.setRootElement(root);
  // This also removes the root element events b registered, so b's disposal
  // warns "Root element not registered"; only the owner is under test here.
  a.setRootElement(null);
  enterText(root);
  expect(await autocorrect(other)).toBe('the');
});

test('an editor reverting a foreign DOM node in its mutation flush keeps its stored selection', async () => {
  using a = mount('hello');
  a.update(
    () => {
      const node = $getRoot().getFirstDescendant();
      assert($isTextNode(node));
      node.select(0, 0);
    },
    {discrete: true},
  );
  const text = textDOM(a);
  window.getSelection()!.setBaseAndExtent(text, 2, text, 2);
  const foreign = document.createElement('span');
  foreign.textContent = 'foreign';
  a.getRootElement()!.firstChild!.appendChild(foreign);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(foreign.isConnected).toBe(false);
  expect(
    a.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      return selection.anchor.offset;
    }),
  ).toBe(0);
});

test('text entered in an editor inside an open shadow root counts for it only', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  using shadowed = mount('teh', {parent: host.attachShadow({mode: 'open'})});
  using a = mount('teh');
  enterText(textDOM(shadowed));
  expect(await autocorrect(a)).toBe('the');
  expect(await autocorrect(shadowed)).toBe('teh');
});

test('an editor reads its DOM selection again once its mutation flush is over', async () => {
  using a = mount('teh');
  a.update(
    () => {
      const node = $getRoot().getFirstDescendant();
      assert($isTextNode(node));
      node.select(0, 0);
    },
    {discrete: true},
  );
  expect(await autocorrect(a)).toBe('the');
  const text = textDOM(a);
  window.getSelection()!.setBaseAndExtent(text, 2, text, 2);
  a.update(() => {}, {discrete: true});
  expect(
    a.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      return selection.anchor.offset;
    }),
  ).toBe(2);
});

test('a later text entry outside every editor counts even after an older one in the editor', async () => {
  using a = mount('teh');
  enterText(textDOM(a));
  now += 80;
  const input = document.createElement('textarea');
  document.body.appendChild(input);
  enterText(input);
  now += 80;
  expect(await autocorrect(a)).toBe('teh');
});
