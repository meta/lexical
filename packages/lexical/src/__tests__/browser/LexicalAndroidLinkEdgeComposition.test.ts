/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {$createLinkNode, $isLinkNode, LinkExtension} from '@lexical/link';
import {$createMarkNode, MarkNode} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createLineBreakNode,
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  $setCompositionKey,
  $setSelection,
  ElementNode,
  FORMAT_TEXT_COMMAND,
  isDOMTextNode,
  type Klass,
  type LexicalNode,
  ParagraphNode,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

// Replays the events Android Chrome keyboards (Samsung Keyboard, HeliBoard,
// Yandex) send when typing right after a link, recorded on a Galaxy device:
// the keyboard recomposes the word before the caret, so the composition
// starts with the link's own text (`ab`) and grows from there (`abh`, ...).
// These are synthetic event replays, not a substitute for a device test.
vi.mock('lexical/src/environment', async importOriginal => ({
  ...(await importOriginal<typeof import('lexical/src/environment')>()),
  IS_ANDROID: true,
  IS_ANDROID_CHROME: true,
  IS_APPLE: false,
  IS_APPLE_WEBKIT: false,
  IS_CHROME: true,
  IS_FIREFOX: false,
  IS_IOS: false,
  IS_SAFARI: false,
}));

const HELLO = ['abh', 'abhe', 'abhel', 'abhell', 'abhello'];

function $shape(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return (
      JSON.stringify(node.getTextContent()) +
      (node.hasFormat('bold') ? '/b' : '') +
      (node.getStyle() !== '' ? `{${node.getStyle()}}` : '')
    );
  }
  if ($isLineBreakNode(node)) {
    return 'br';
  }
  assert($isElementNode(node));
  return `${node.getType()}(${node.getChildren().map($shape).join(',')})`;
}

// An inline element that takes text after it, unlike a LinkNode.
class OpenInlineNode extends ElementNode {
  $config() {
    return this.config('open-inline', {extends: ElementNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): boolean {
    return false;
  }
  isInline(): true {
    return true;
  }
}

// A block element that takes no text after it.
class ClosedBlockNode extends ParagraphNode {
  $config() {
    return this.config('closed-block', {extends: ParagraphNode});
  }
  canInsertTextAfter(): boolean {
    return false;
  }
}

function mount(initialize: () => void, nodes: Klass<LexicalNode>[] = []) {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  const editor = buildEditorFromExtensions({
    dependencies: [RichTextExtension, LinkExtension],
    name: 'android-link-edge-composition-test',
    nodes: [MarkNode, ...nodes],
  });
  editor.setRootElement(root);
  onTestFinished(() => {
    editor.dispose();
    root.remove();
  });
  root.focus();
  editor.update(
    () => {
      $getRoot().clear();
      initialize();
    },
    {discrete: true},
  );
  const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const composition = (type: string, data = '') =>
    root.dispatchEvent(new CompositionEvent(type, {bubbles: true, data}));
  const dispatchInput = (type: 'input' | 'beforeinput', data: string) =>
    root.dispatchEvent(
      new InputEvent(type, {
        bubbles: true,
        cancelable: type === 'beforeinput',
        data,
        inputType: 'insertCompositionText',
        isComposing: true,
      }),
    );
  // The keyboard rewrites the whole composing word: the DOM text of the
  // composition node becomes the composition data, caret at its end.
  const compose = async (
    word: string,
    steps: string[],
    options: {beforeEnd?: () => void | Promise<void>; end?: string} = {},
  ) => {
    composition('compositionstart');
    await flush();
    composition('compositionupdate', word);
    for (const data of steps) {
      composition('compositionupdate', data);
      dispatchInput('beforeinput', data);
      const domSelection = document.getSelection();
      assert(domSelection);
      const textDOM = domSelection.anchorNode;
      assert(isDOMTextNode(textDOM) && root.contains(textDOM));
      textDOM.data = data;
      domSelection.setBaseAndExtent(textDOM, data.length, textDOM, data.length);
      dispatchInput('input', data);
      await flush();
    }
    if (options.beforeEnd) {
      await options.beforeEnd();
      await flush();
    }
    composition('compositionend', options.end ?? steps[steps.length - 1]);
    await flush();
  };
  const shape = () =>
    editor.read(() => $getRoot().getChildren().map($shape).join(','));
  const selection = () =>
    editor.read(() => {
      const s = $getSelection();
      if (s === null || $isNodeSelection(s)) {
        return s && 'node';
      }
      assert($isRangeSelection(s));
      const point = (p: typeof s.anchor) =>
        `${JSON.stringify(p.getNode().getTextContent())}@${p.offset}`;
      return `${point(s.anchor)}-${point(s.focus)}`;
    });
  // The caret format and style that the next typed text gets.
  const caretFormat = () =>
    editor.read(() => {
      const s = $getSelection();
      assert($isRangeSelection(s));
      return `${s.format}{${s.style}}`;
    });
  const linkTextDOM = () => {
    const text = root.querySelector('a, mark')?.firstChild?.firstChild;
    assert(isDOMTextNode(text));
    return text;
  };
  return {
    caretFormat,
    compose,
    composition,
    dispatchInput,
    editor,
    flush,
    linkTextDOM,
    root,
    selection,
    shape,
  };
}

function $linkEnd() {
  const text = $createTextNode('ab');
  $getRoot().append(
    $createParagraphNode().append(
      $createLinkNode('https://lexical.dev').append(text),
    ),
    $createParagraphNode().append($createTextNode('zzzz')),
  );
  text.select(2, 2);
}

describe('Android Chrome composition after a link', () => {
  test('a recomposed word at the end of a link leaves the link', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', HELLO);
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    expect(t.selection()).toBe('"hello"@5-"hello"@5');
    expect(t.editor.isComposing()).toBe(false);
    expect(t.editor._inputState.compositionEdge).toBe(null);
  });

  test('a recomposed word at the end of a MarkNode leaves the mark', async () => {
    const t = mount(() => {
      const text = $createTextNode('ab');
      $getRoot().append(
        $createParagraphNode().append($createMarkNode(['id']).append(text)),
      );
      text.select(2, 2);
    });
    await t.compose('ab', HELLO);
    expect(t.shape()).toBe('paragraph(mark("ab"),"hello")');
    expect(t.selection()).toBe('"hello"@5-"hello"@5');
  });

  test.each([false, true])(
    'an element caret after the link composes at its end and the word leaves it (Bold %s)',
    async bold => {
      // After the moved word is deleted again, the caret is an element point
      // in the paragraph right after the link; the keyboard recomposes the
      // link text from there.
      const t = mount(() => {
        const paragraph = $createParagraphNode();
        $getRoot().append(
          paragraph.append(
            $createLinkNode('https://lexical.dev').append(
              $createTextNode('ab'),
            ),
          ),
        );
        paragraph.select(1, 1);
      });
      if (bold) {
        t.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
      }
      t.composition('compositionstart');
      await t.flush();
      expect(t.selection()).toBe('"ab"@2-"ab"@2');
      expect(t.editor._inputState.compositionEdge).toMatchObject({
        format: bold ? 1 : 0,
        text: 'ab',
      });
      t.composition('compositionend', 'ab');
      await t.flush();
      expect(t.shape()).toBe('paragraph(link("ab"))');
    },
  );

  test('an element caret after the link: a recomposed word leaves the link', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode();
      $getRoot().append(
        paragraph.append(
          $createLinkNode('https://lexical.dev').append($createTextNode('ab')),
        ),
      );
      paragraph.select(1, 1);
    });
    await t.compose('ab', HELLO);
    expect(t.shape()).toBe('paragraph(link("ab"),"hello")');
    expect(t.selection()).toBe('"hello"@5-"hello"@5');
  });

  test('an element caret after a link whose text is in a mark stays outside the link', async () => {
    // At compositionstart, an element caret right after a link moves to the
    // end of the link's last text node only when that node is a direct child
    // of the link; a nested inline (a comment's MarkNode) is left to the
    // normal path.
    const t = mount(() => {
      const paragraph = $createParagraphNode().append(
        $createLinkNode('https://lexical.dev').append(
          $createMarkNode(['id']).append($createTextNode('ab')),
        ),
      );
      $getRoot().append(paragraph);
      paragraph.select(1, 1);
    });
    t.composition('compositionstart');
    await t.flush();
    expect(t.shape()).toBe('paragraph(link(mark("ab")),"\u200b")');
  });

  test('a range that starts after the link is not collapsed into it', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode().append(
        $createLinkNode('https://lexical.dev').append($createTextNode('ab')),
      );
      const next = $createTextNode('zzzz');
      $getRoot().append(paragraph, $createParagraphNode().append(next));
      paragraph.select(1, 1).focus.set(next.getKey(), 2, 'text');
    });
    t.composition('compositionstart');
    await t.flush();
    // The selected text is replaced outside the link, as on other platforms.
    expect(t.shape()).toBe('paragraph(link("ab"),"\u200bzz")');
  });

  test('a composition ended by Enter moves the word before the new paragraph', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', ['abh', 'abhi'], {end: 'abhi\n'});
    expect(t.shape()).toBe(
      'paragraph(link("ab"),"hi"),paragraph(),paragraph("zzzz")',
    );
  });

  test.each([
    ['the same length', ['the'], 'the'],
    ['a longer text', ['tehn', 'then'], 'then'],
  ])('an autocorrected link text moves nothing (%s)', async (_, steps, end) => {
    const t = mount(() => {
      const text = $createTextNode('teh');
      $getRoot().append(
        $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append(text),
        ),
      );
      text.select(3, 3);
    });
    // The keyboard replaces `teh` (`tehn`) with `the` (`then`).
    await t.compose('teh', steps);
    expect(t.shape()).toBe(`paragraph(link("${end}"))`);
    expect(t.selection()).toBe(`"${end}"@${end.length}-"${end}"@${end.length}`);
  });

  test.each([1, 2])(
    'a caret moved into the link at offset %i stays there',
    async offset => {
      const t = mount(() => $linkEnd());
      await t.compose('ab', HELLO, {
        beforeEnd: () => {
          const text = t.linkTextDOM();
          document.getSelection()?.setBaseAndExtent(text, offset, text, offset);
          document.dispatchEvent(new Event('selectionchange'));
        },
      });
      expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
      expect(t.selection()).toBe(`"ab"@${offset}-"ab"@${offset}`);
    },
  );

  test('a range inside the composed word moves with it', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', HELLO, {
      beforeEnd: () => {
        const text = t.linkTextDOM();
        document.getSelection()?.setBaseAndExtent(text, 3, text, 5);
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    expect(t.selection()).toBe('"hello"@1-"hello"@3');
  });

  test('a NodeSelection is kept', async () => {
    const t = mount(() => $linkEnd());
    let key = '';
    await t.compose('ab', HELLO, {
      beforeEnd: () =>
        t.editor.update(
          () => {
            const selection = $createNodeSelection();
            key = $getRoot().getLastChildOrThrow().getKey();
            selection.add(key);
            $setSelection(selection);
          },
          {discrete: true},
        ),
    });
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    t.editor.read(() => {
      const selection = $getSelection();
      assert($isNodeSelection(selection));
      expect(selection.getNodes().map(node => node.getKey())).toEqual([key]);
    });
  });

  test('a null selection stays null', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', HELLO, {
      beforeEnd: () =>
        t.editor.update(() => $setSelection(null), {discrete: true}),
    });
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    expect(t.selection()).toBe(null);
  });

  test('Bold toggled before the composition applies to the moved word', async () => {
    const t = mount(() => $linkEnd());
    // Place the caret the way a tap does, so the toggled format is the
    // selection's own and not reset by a later selectionchange.
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    await t.compose('ab', ['abh', 'abhi']);
    expect(t.shape()).toBe('paragraph(link("ab"),"hi"/b),paragraph("zzzz")');
    expect(t.selection()).toBe('"hi"@2-"hi"@2');
  });

  test('a style set at the link end applies to the moved word', async () => {
    const t = mount(() => $linkEnd());
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.setStyle('color: red');
      },
      {discrete: true},
    );
    await t.compose('ab', ['abh', 'abhi']);
    expect(t.shape()).toBe(
      'paragraph(link("ab"),"hi"{color: red}),paragraph("zzzz")',
    );
  });

  test('a link removed during the composition: nothing moves', async () => {
    const t = mount(() => $linkEnd());
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    await t.compose('ab', ['abh', 'abhi'], {
      // The edge no longer takes no text, so the composed word stays as the
      // keyboard wrote it instead of being split at the old edge.
      beforeEnd: () =>
        t.editor.update(
          () => {
            const paragraph = $getRoot().getFirstChild();
            assert($isElementNode(paragraph));
            const link = paragraph.getFirstChild();
            assert($isLinkNode(link));
            for (const child of link.getChildren()) {
              link.insertBefore(child);
            }
            link.remove();
          },
          {discrete: true},
        ),
    });
    expect(t.shape()).toBe('paragraph("abhi"),paragraph("zzzz")');
    expect(t.selection()).toBe('"abhi"@4-"abhi"@4');
  });

  test.each([
    [
      'the composition ends',
      'abhi',
      'paragraph(link("ab"),"hi"),paragraph("zzzz")',
    ],
    [
      'Enter ends the composition',
      'abhi\n',
      'paragraph(link("ab"),"hi"),paragraph(),paragraph("zzzz")',
    ],
  ])(
    'a caret style set during the composition is kept when %s',
    async (_, end, shape) => {
      const t = mount(() => $linkEnd());
      await t.compose('ab', ['abh', 'abhi'], {
        beforeEnd: () =>
          t.editor.update(
            () => {
              const selection = $getSelection();
              assert($isRangeSelection(selection));
              selection.setStyle('color: red');
            },
            {discrete: true},
          ),
        end,
      });
      expect(t.shape()).toBe(shape);
      t.editor.read(() => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        expect(selection.style).toBe('color: red');
      });
    },
  );

  test.each([
    ['', 'paragraph(link("ab"),"hi"{color: red}),paragraph("zzzz")'],
    [
      'color: blue',
      'paragraph(link("ab"{color: blue}),"hi"{color: red}),paragraph("zzzz")',
    ],
  ])(
    'a caret style reset by a selectionchange to the link text style %j does not replace the word style',
    async (linkStyle, shape) => {
      const t = mount(() => {
        $linkEnd();
        const text = $getRoot().getFirstDescendant();
        assert($isTextNode(text));
        text.setStyle(linkStyle);
      });
      const text = t.linkTextDOM();
      document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
      document.dispatchEvent(new Event('selectionchange'));
      await t.flush();
      t.editor.update(
        () => {
          const selection = $getSelection();
          assert($isRangeSelection(selection));
          selection.setStyle('color: red');
        },
        {discrete: true},
      );
      await t.compose('ab', ['abh', 'abhi'], {
        // A slow keyboard: a selectionchange after the 200 ms in which a
        // collapsed caret keeps its own style gives it the link text's style.
        beforeEnd: async () => {
          t.editor._inputState.collapsedSelectionFormat.timeStamp = 0;
          const composing = t.linkTextDOM();
          document.getSelection()?.setBaseAndExtent(composing, 4, composing, 4);
          document.dispatchEvent(new Event('selectionchange'));
        },
      });
      expect(t.shape()).toBe(shape);
      t.editor.read(() => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        expect(selection.style).toBe('color: red');
      });
    },
  );

  test.each([
    ['the composition ends', 'abhi', 'closed-block("abhi"),paragraph("zzzz")'],
    [
      'Enter ends the composition',
      'abhi\n',
      'closed-block("abhi"),paragraph(),paragraph("zzzz")',
    ],
  ])(
    'a word at the end of a block that takes no text after it stays in the block when %s',
    async (_, end, shape) => {
      // Only an inline parent (a link) is left: a block parent would put the
      // word in the root.
      const t = mount(() => {
        const text = $createTextNode('ab');
        $getRoot().append(
          new ClosedBlockNode().append(text),
          $createParagraphNode().append($createTextNode('zzzz')),
        );
        text.select(2, 2);
      }, [ClosedBlockNode]);
      const errors: Error[] = [];
      t.editor._onError = error => errors.push(error);
      await t.compose('ab', ['abh', 'abhi'], {end});
      expect(errors).toEqual([]);
      expect(t.shape()).toBe(shape);
    },
  );

  test.each([
    ['the composition ends', 'abhi', 'closed-block("abhi"),paragraph("zzzz")'],
    [
      'Enter ends the composition',
      'abhi\n',
      'closed-block("abhi"),paragraph(),paragraph("zzzz")',
    ],
  ])(
    'a link removed during the composition in a block that takes no text after it: nothing moves when %s',
    async (_, end, shape) => {
      const t = mount(() => {
        const text = $createTextNode('ab');
        $getRoot().append(
          new ClosedBlockNode().append(
            $createLinkNode('https://lexical.dev').append(text),
          ),
          $createParagraphNode().append($createTextNode('zzzz')),
        );
        text.select(2, 2);
      }, [ClosedBlockNode]);
      const errors: Error[] = [];
      t.editor._onError = error => errors.push(error);
      await t.compose('ab', ['abh', 'abhi'], {
        beforeEnd: () =>
          t.editor.update(
            () => {
              const link = $getRoot().getFirstDescendant()?.getParent();
              assert($isLinkNode(link));
              for (const child of link.getChildren()) {
                link.insertBefore(child);
              }
              link.remove();
            },
            {discrete: true},
          ),
        end,
      });
      expect(errors).toEqual([]);
      expect(t.shape()).toBe(shape);
    },
  );

  test.each([
    [
      'an inline element that takes text after it',
      () => new OpenInlineNode().append($createTextNode('ab')),
      'paragraph(open-inline("abhi"))',
    ],
    [
      'a link, before more link text',
      () =>
        $createLinkNode('https://lexical.dev').append(
          $createTextNode('ab'),
          $createTextNode('c').toggleFormat('bold'),
        ),
      'paragraph(link("abhi","c"/b))',
    ],
  ])(
    'a word at the end of text in %s stays where it was composed',
    async (_, $inline, shape) => {
      const t = mount(() => {
        const inline = $inline();
        $getRoot().append($createParagraphNode().append(inline));
        const text = inline.getFirstChild();
        assert($isTextNode(text));
        text.select(2, 2);
      }, [OpenInlineNode]);
      await t.compose('ab', ['abh', 'abhi']);
      expect(t.shape()).toBe(shape);
    },
  );

  test('a text added after the composing text in the link during the composition: nothing moves', async () => {
    const t = mount(() => $linkEnd());
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    await t.compose('ab', ['abh', 'abhi'], {
      // The link still takes no text after it, but its composing text is no
      // longer its last child, so the edge no longer redirects.
      beforeEnd: () =>
        t.editor.update(
          () => {
            const paragraph = $getRoot().getFirstChild();
            assert($isElementNode(paragraph));
            const link = paragraph.getFirstChild();
            assert($isLinkNode(link));
            link.append($createTextNode('zz').setFormat('italic'));
          },
          {discrete: true},
        ),
    });
    expect(t.shape()).toBe('paragraph(link("abhi","zz")),paragraph("zzzz")');
    expect(t.selection()).toBe('"abhi"@4-"abhi"@4');
  });

  test.each([
    ['before more text', true, 'paragraph(mark(link("ab")),"xyy")'],
    ['at the end of the paragraph', false, 'paragraph(mark(link("ab")),"xy")'],
  ])(
    'a recomposed word at the end of a link inside a MarkNode goes after the mark, %s',
    async (_, withText, shape) => {
      const t = mount(() => {
        const text = $createTextNode('ab');
        const paragraph = $createParagraphNode().append(
          $createMarkNode(['id']).append(
            $createLinkNode('https://lexical.dev').append(text),
          ),
        );
        if (withText) {
          paragraph.append($createTextNode('y'));
        }
        $getRoot().append(paragraph);
        text.select(2, 2);
      });
      await t.compose('ab', ['abx', 'abxy']);
      expect(t.shape()).toBe(shape);
    },
  );

  test('a composition start without keydown stays in the link it recomposes', async () => {
    const t = mount(() => $linkEnd());
    t.composition('compositionstart');
    await t.flush();
    t.editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect(selection.anchor.getNode().getTextContent()).toBe('ab');
      expect(t.editor._compositionKey).toBe(selection.anchor.key);
    });
    expect(t.shape()).toBe('paragraph(link("ab")),paragraph("zzzz")');
  });

  test('a composition start while the editor is still composing leaves the caret after the link', async () => {
    const t = mount(() => $linkEnd());
    // App code holds a composition in another node (no compositionend came).
    t.editor.update(
      () => {
        const [paragraph, next] = $getRoot().getChildren();
        assert($isElementNode(paragraph) && $isElementNode(next));
        paragraph.select(1, 1);
        $setCompositionKey(next.getFirstChildOrThrow().getKey());
      },
      {discrete: true},
    );
    t.composition('compositionstart');
    await t.flush();
    t.editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      expect(selection.anchor.type).toBe('element');
      expect(selection.anchor.offset).toBe(1);
    });
  });

  test('an element caret after a line break composes after it', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode().append(
        $createTextNode('ab'),
        $createLineBreakNode(),
      );
      $getRoot().append(paragraph);
      paragraph.select(2, 2);
    });
    t.composition('compositionstart');
    await t.flush();
    expect(t.shape()).toBe('paragraph("ab",br,"​")');
  });

  test('an element caret after a link that ends in a line break stays outside the link', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode().append(
        $createLinkNode('https://lexical.dev').append(
          $createTextNode('ab'),
          $createLineBreakNode(),
        ),
      );
      $getRoot().append(paragraph);
      paragraph.select(1, 1);
    });
    t.composition('compositionstart');
    await t.flush();
    expect(t.shape()).toBe('paragraph(link("ab",br),"​")');
  });

  test('an element caret after an inline element that takes text after it stays outside it', async () => {
    const t = mount(() => {
      const paragraph = $createParagraphNode().append(
        new OpenInlineNode().append($createTextNode('ab')),
      );
      $getRoot().append(paragraph);
      paragraph.select(1, 1);
    }, [OpenInlineNode]);
    t.composition('compositionstart');
    await t.flush();
    expect(t.shape()).toBe('paragraph(open-inline("ab"),"​")');
  });

  test('a root caret after a block that takes no text after it stays outside the block', async () => {
    const t = mount(() => {
      $getRoot().append(new ClosedBlockNode().append($createTextNode('ab')));
      $getRoot().select(1, 1);
    }, [ClosedBlockNode]);
    t.composition('compositionstart');
    await t.flush();
    expect(t.shape()).toBe('closed-block("ab"),paragraph("​")');
  });

  test('a word typed inside a link after a composition started at its start stays in the link', async () => {
    const t = mount(() => {
      const text = $createTextNode('aa');
      $getRoot().append(
        $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append(text),
        ),
      );
      text.select(0, 0);
    });
    t.composition('compositionstart');
    await t.flush();
    // The caret moves to the middle of the link text; the keyboard writes
    // `a` there (`aa` becomes `aaa`).
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 1, text, 1);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.composition('compositionupdate', 'a');
    t.dispatchInput('beforeinput', 'a');
    text.data = 'aaa';
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    t.dispatchInput('input', 'a');
    await t.flush();
    t.composition('compositionend', 'a');
    await t.flush();
    expect(t.shape()).toBe('paragraph(link("aaa"))');
  });

  test('a word wrapped in a link during the composition is not split', async () => {
    const t = mount(() => {
      const text = $createTextNode('ab');
      $getRoot().append($createParagraphNode().append(text));
      text.select(2, 2);
    });
    await t.compose('ab', ['abh', 'abhi'], {
      // App code (an autolink, for example) wraps the composed word.
      beforeEnd: () =>
        t.editor.update(
          () => {
            const paragraph = $getRoot().getFirstChild();
            assert($isElementNode(paragraph));
            const text = paragraph.getFirstChildOrThrow();
            const link = $createLinkNode('https://lexical.dev');
            text.insertBefore(link);
            link.append(text);
          },
          {discrete: true},
        ),
    });
    expect(t.shape()).toBe('paragraph(link("abhi"))');
    expect(t.selection()).toBe('"abhi"@4-"abhi"@4');
  });

  test('a caret style set during a composition that adds nothing is kept', async () => {
    const t = mount(() => $linkEnd());
    t.composition('compositionstart');
    await t.flush();
    t.editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.setStyle('color: red');
      },
      {discrete: true},
    );
    t.composition('compositionend', 'ab');
    await t.flush();
    expect(t.shape()).toBe('paragraph(link("ab")),paragraph("zzzz")');
    expect(t.caretFormat()).toBe('0{color: red}');
  });

  test('the moved word gets the format and style of the composition start after the caret moved into the link', async () => {
    const t = mount(() => $linkEnd());
    const text = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(text, 2, text, 2);
    document.dispatchEvent(new Event('selectionchange'));
    await t.flush();
    t.editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    t.editor.update(
      () => {
        const selection = $getSelection();
        assert($isRangeSelection(selection));
        selection.setStyle('color: red');
      },
      {discrete: true},
    );
    await t.compose('ab', HELLO, {
      // The caret in the plain link text takes its format and style.
      beforeEnd: () => {
        const linkText = t.linkTextDOM();
        document.getSelection()?.setBaseAndExtent(linkText, 1, linkText, 1);
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
    expect(t.shape()).toBe(
      'paragraph(link("ab"),"hello"/b{color: red}),paragraph("zzzz")',
    );
    expect(t.selection()).toBe('"ab"@1-"ab"@1');
  });

  test('a range from the link start to another paragraph keeps its focus', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', HELLO, {
      beforeEnd: () => {
        const next = t.root.querySelectorAll('p')[1].firstChild?.firstChild;
        assert(isDOMTextNode(next));
        document.getSelection()?.setBaseAndExtent(t.linkTextDOM(), 0, next, 3);
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    expect(t.selection()).toBe('"ab"@0-"zzzz"@3');
  });

  test('a backward range that ends at the end of the composed word moves with it', async () => {
    const t = mount(() => $linkEnd());
    await t.compose('ab', HELLO, {
      beforeEnd: () => {
        const text = t.linkTextDOM();
        document.getSelection()?.setBaseAndExtent(text, 7, text, 3);
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
    expect(t.shape()).toBe('paragraph(link("ab"),"hello"),paragraph("zzzz")');
    expect(t.selection()).toBe('"hello"@5-"hello"@1');
  });

  test('a caret moved to another paragraph during the composition stays there', async () => {
    const t = mount(() => {
      const text = $createTextNode('ab');
      $getRoot().append(
        $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append(text),
        ),
        $createParagraphNode().append($createTextNode('zzzzzzzzz')),
      );
      text.select(2, 2);
    });
    await t.compose('ab', HELLO, {
      // The offset is the length of the composed text (`abhello`).
      beforeEnd: () => {
        const next = t.root.querySelectorAll('p')[1].firstChild?.firstChild;
        assert(isDOMTextNode(next));
        document.getSelection()?.setBaseAndExtent(next, 7, next, 7);
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
    expect(t.shape()).toBe(
      'paragraph(link("ab"),"hello"),paragraph("zzzzzzzzz")',
    );
    expect(t.selection()).toBe('"zzzzzzzzz"@7-"zzzzzzzzz"@7');
  });
});

// A link followed by text, recorded on a Galaxy device: the caret is at the
// start of the text after the link, so Samsung Keyboard and Gboard type
// `hello` there without a composition. SwiftKey then recomposes the word with
// the link text (`abhello`) while the composing text stays in the text after
// the link, so nothing moves.
describe('Android Chrome composition before text that follows a link', () => {
  test('SwiftKey recomposing the word after the link leaves it in place', async () => {
    const t = mount(() => {
      const text = $createTextNode('hellocd');
      $getRoot().append(
        $createParagraphNode().append(
          $createLinkNode('https://lexical.dev').append($createTextNode('ab')),
          text,
        ),
      );
      text.select(5, 5);
    });
    t.composition('compositionstart');
    await t.flush();
    t.composition('compositionupdate', 'abhello');
    const link = t.linkTextDOM();
    document.getSelection()?.setBaseAndExtent(link, 0, link, 2);
    t.dispatchInput('beforeinput', 'abhello');
    const text = t.root.querySelector('p')?.lastChild?.firstChild;
    assert(isDOMTextNode(text));
    document.getSelection()?.setBaseAndExtent(text, 5, text, 5);
    t.dispatchInput('input', 'abhello');
    await t.flush();
    t.composition('compositionend', 'abhello');
    await t.flush();
    expect(t.shape()).toBe('paragraph(link("ab"),"hellocd")');
    expect(t.selection()).toBe('"hellocd"@5-"hellocd"@5');
    expect(t.editor.isComposing()).toBe(false);
  });
});

// HeliBoard, recorded on a Galaxy device after `hello` was typed at the end
// of the link `ab` (this change moves it out of the link) and its trailing
// space deleted: Backspace makes HeliBoard end and restart a composition of
// the whole word with the link text (`abhello`), then shrink it one letter at
// a time. When the composing text node is empty, the next letter (`abp`) is
// written by the browser as a bare DOM text node after the link, and it is
// lost. On the device `main` kept the letter, inside the link, because the
// word never left it. Kept as a known loss until the recomposition across the
// link boundary is handled.
async function replayHeliBoardDeleteAfterLink(t: ReturnType<typeof mount>) {
  t.composition('compositionstart');
  await t.flush();
  t.composition('compositionupdate', 'abhello');
  t.composition('compositionend', 'abhello');
  await t.flush();
  t.composition('compositionstart');
  await t.flush();
  t.composition('compositionupdate', 'abhello');
  for (const data of ['abhell', 'abhel', 'abhe', 'abh', 'ab']) {
    t.composition('compositionupdate', data);
    t.dispatchInput('beforeinput', data);
    const text = t.root.querySelector('p')?.lastChild?.firstChild;
    assert(isDOMTextNode(text));
    text.data = data.slice(2);
    const caret = data === 'ab' ? t.linkTextDOM() : text;
    const offset = data === 'ab' ? 2 : data.length - 2;
    document.getSelection()?.setBaseAndExtent(caret, offset, caret, offset);
    t.dispatchInput('input', data);
    await t.flush();
  }
  const shapeBeforeLetter = t.shape();
  for (let i = 0; i < 2; i++) {
    t.composition('compositionupdate', 'abp');
    t.dispatchInput('beforeinput', 'abp');
    const paragraph = t.root.querySelector('p');
    assert(paragraph);
    // The browser writes the letter again only because the first one was
    // removed; once it is kept, the second update leaves it as is.
    if (paragraph.textContent !== 'abp') {
      const bare = document.createTextNode('p');
      paragraph.append(bare);
      document.getSelection()?.setBaseAndExtent(bare, 1, bare, 1);
    }
    t.dispatchInput('input', 'abp');
    await t.flush();
  }
  t.composition('compositionend', 'abp');
  await t.flush();
  return shapeBeforeLetter;
}

function $linkThenHello() {
  const hello = $createTextNode('hello');
  $getRoot().append(
    $createParagraphNode().append(
      $createLinkNode('https://lexical.dev').append($createTextNode('ab')),
      hello,
    ),
  );
  hello.select(5, 5);
}

describe('HeliBoard recomposing across the link boundary', () => {
  test('the replay empties the word after the link, as on the device', async () => {
    const t = mount($linkThenHello);
    expect(await replayHeliBoardDeleteAfterLink(t)).toBe(
      'paragraph(link("ab"))',
    );
    expect(t.editor.isComposing()).toBe(false);
  });

  test.fails('a letter typed after the word is deleted is kept', async () => {
    const t = mount($linkThenHello);
    await replayHeliBoardDeleteAfterLink(t);
    expect(t.editor.read(() => $getRoot().getTextContent())).toBe('abp');
  });
});
