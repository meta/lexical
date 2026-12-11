/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$getClipboardDataFromSelection} from '@lexical/clipboard';
import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  domOverride,
  DOMRenderExtension,
} from '@lexical/html';
import {
  $acceptSuggestion,
  $addMarkID,
  $getSuggestionAtSelection,
  $rejectSuggestion,
  type AnyMarkFlavorExtension,
  registerSuggestionAtSelectionListener,
  SELECT_NEXT_SUGGESTION_COMMAND,
  SELECT_PREVIOUS_SUGGESTION_COMMAND,
  SuggestedDeletionExtension,
  SuggestedInsertionExtension,
  type SuggestionAtSelection,
  SuggestionExtension,
  type SuggestionKind,
  SuggestionMarkupExtension,
} from '@lexical/mark';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  type AnyLexicalExtensionArgument,
  configExtension,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  defineExtension,
  type ElementNode,
  isHTMLElement,
  type LexicalCommand,
  type LexicalEditor,
  setDOMUnmanaged,
  type TextFormatType,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

const THEME = {
  text: {
    bold: 'text-bold',
    code: 'text-code',
    highlight: 'text-highlight',
    italic: 'text-italic',
  },
};

interface Options {
  markup?: boolean;
  suggesting?: boolean;
  describe?:
    null | ((kind: SuggestionKind, ids: readonly string[]) => null | string);
  details?: null | ((ids: readonly string[]) => null | string);
  isDeletionIDShown?: (id: string) => boolean;
}

function createEditor(options: Options = {}): {
  editor: LexicalEditor;
  root: HTMLElement;
} {
  let count = 0;
  const dependencies: AnyLexicalExtensionArgument[] = [
    RichTextExtension,
    configExtension(SuggestionExtension, {
      author: 'ana',
      createSuggestionID: () => `s${++count}`,
      suggesting: options.suggesting ?? false,
    }),
  ];
  if (options.isDeletionIDShown) {
    dependencies.push(
      configExtension(SuggestedDeletionExtension, {
        isMarkIDShown: options.isDeletionIDShown,
      }),
    );
  }
  if (options.markup ?? true) {
    dependencies.push(
      configExtension(SuggestionMarkupExtension, {
        describe: options.describe ?? null,
        details: options.details ?? null,
      }),
    );
  }
  const editor = buildEditorFromExtensions(
    defineExtension({dependencies, name: '[root]', theme: THEME}),
  );
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  editor.setRootElement(root);
  return {editor, root};
}

function update(editor: LexicalEditor, fn: () => void) {
  editor.update(fn, {discrete: true});
}

function dispatch<T>(
  editor: LexicalEditor,
  command: LexicalCommand<T>,
  payload: T,
): boolean {
  let handled = false;
  update(editor, () => {
    handled = editor.dispatchCommand(command, payload);
  });
  return handled;
}

/** One paragraph of TextNodes; adjacent nodes need different formats */
function setDocument(
  editor: LexicalEditor,
  nodes: readonly (string | {text: string; format: TextFormatType[]})[],
) {
  update(editor, () => {
    const paragraph = $createParagraphNode();
    for (const spec of nodes) {
      const node = $createTextNode(typeof spec === 'string' ? spec : spec.text);
      if (typeof spec !== 'string') {
        for (const format of spec.format) {
          node.toggleFormat(format);
        }
      }
      paragraph.append(node);
    }
    $getRoot().clear().append(paragraph);
    $setSelection(null);
  });
}

function $paragraph(): ElementNode {
  return $getRoot().getFirstChildOrThrow() as ElementNode;
}

function $locate(offset: number, preferNext: boolean): [TextNode, number] {
  let acc = 0;
  const texts = $paragraph().getAllTextNodes();
  for (let i = 0; i < texts.length; i++) {
    const size = texts[i].getTextContentSize();
    if (
      offset < acc + size ||
      (offset === acc + size && (!preferNext || i === texts.length - 1))
    ) {
      return [texts[i], offset - acc];
    }
    acc += size;
  }
  throw new Error(`offset ${offset} out of range`);
}

function $select(start: number, end = start) {
  const [startNode, startOffset] = $locate(start, start !== end);
  const [endNode, endOffset] = $locate(end, false);
  const selection = $createRangeSelection();
  selection.anchor.set(startNode.getKey(), startOffset, 'text');
  selection.focus.set(endNode.getKey(), endOffset, 'text');
  $setSelection(selection);
  return selection;
}

function select(editor: LexicalEditor, start: number, end = start) {
  update(editor, () => {
    $select(start, end);
  });
}

function mark(
  editor: LexicalEditor,
  flavor: AnyMarkFlavorExtension,
  start: number,
  end: number,
  id: string,
) {
  update(editor, () => {
    $addMarkID(flavor, id, $select(start, end));
    $setSelection(null);
  });
}

/** The rendered leaves of the first paragraph */
function leaves(root: HTMLElement): HTMLElement[] {
  return Array.from(root.firstElementChild!.children) as HTMLElement[];
}

function leafHTML(root: HTMLElement): string[] {
  return leaves(root).map(leaf => leaf.outerHTML);
}

/** The DOM of the TextNode that holds `offset` */
function elementAt(editor: LexicalEditor, offset: number): HTMLElement {
  const key = editor.read(() => $locate(offset, true)[0].getKey());
  return editor.getElementByKey(key)!;
}

function selectedText(editor: LexicalEditor): string {
  return editor.read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) ? selection.getTextContent() : '';
  });
}

describe('SuggestionMarkupExtension', () => {
  describe('rendering', () => {
    test('a pending deletion is in a <del> and a pending insertion in an <ins>', () => {
      const {editor, root} = createEditor();
      setDocument(editor, ['Q3 Q4 end']);
      mark(editor, SuggestedDeletionExtension, 0, 2, 'r1');
      mark(editor, SuggestedInsertionExtension, 3, 5, 'r1');
      expect(leafHTML(root)).toEqual([
        '<span data-lexical-suggestion="deletion" data-lexical-text="true" data-lexical-suggested-deletion-ids="r1" spellcheck="false"><del>Q3</del></span>',
        '<span data-lexical-text="true"> </span>',
        '<span data-lexical-suggestion="insertion" data-lexical-text="true" data-lexical-suggested-insertion-ids="r1"><ins>Q4</ins></span>',
        '<span data-lexical-text="true"> end</span>',
      ]);
    });

    test('formatting keeps its elements and classes, the <del> or <ins> is innermost', () => {
      const {editor, root} = createEditor();
      setDocument(editor, [
        {format: ['bold'], text: 'bold'},
        {format: ['code'], text: 'code'},
        {format: ['highlight', 'italic'], text: 'mark'},
        {format: ['superscript'], text: 'sup'},
      ]);
      mark(editor, SuggestedDeletionExtension, 0, 4, 'd1');
      mark(editor, SuggestedDeletionExtension, 4, 8, 'd2');
      mark(editor, SuggestedInsertionExtension, 8, 12, 'i1');
      mark(editor, SuggestedInsertionExtension, 12, 15, 'i2');
      const [bold, code, highlight, sup] = leaves(root);
      expect(bold.nodeName).toBe('STRONG');
      expect(bold.className).toBe('text-bold');
      expect(bold.innerHTML).toBe('<del>bold</del>');

      expect(code.nodeName).toBe('CODE');
      expect(code.getAttribute('spellcheck')).toBe('false');
      expect(code.innerHTML).toBe(
        '<span class="text-code"><del>code</del></span>',
      );

      expect(highlight.nodeName).toBe('MARK');
      expect(highlight.innerHTML).toBe(
        '<em class="text-highlight text-italic"><ins>mark</ins></em>',
      );

      expect(sup.nodeName).toBe('SUP');
      expect(sup.innerHTML).toBe('<span><ins>sup</ins></span>');
      expect(root.querySelector('[data-lexical-suggestion-tag]')).toBe(null);
    });

    test('a pending deletion of a foreign pending insertion is a <del>', () => {
      const {editor, root} = createEditor();
      setDocument(editor, ['abc']);
      mark(editor, SuggestedInsertionExtension, 0, 3, 't1');
      mark(editor, SuggestedDeletionExtension, 1, 2, 's2');
      expect(leaves(root).map(leaf => leaf.innerHTML)).toEqual([
        '<ins>a</ins>',
        '<del>b</del>',
        '<ins>c</ins>',
      ]);
      const nested = leaves(root)[1];
      expect(nested.getAttribute('data-lexical-suggestion')).toBe('deletion');
      expect(nested.getAttribute('data-lexical-suggested-insertion-ids')).toBe(
        't1',
      );
      expect(nested.getAttribute('data-lexical-suggested-deletion-ids')).toBe(
        's2',
      );
    });

    test('text edits inside a <del> and an <ins> reconcile in place', () => {
      const {editor, root} = createEditor();
      setDocument(editor, ['abcdef ghijkl']);
      mark(editor, SuggestedDeletionExtension, 1, 5, 'd1');
      mark(editor, SuggestedInsertionExtension, 8, 12, 'i1');
      const del = elementAt(editor, 1);
      const ins = elementAt(editor, 8);
      const delText = del.firstElementChild!.firstChild;
      const insText = ins.firstElementChild!.firstChild;
      expect(del.innerHTML).toBe('<del>bcde</del>');
      expect(ins.innerHTML).toBe('<ins>hijk</ins>');
      // Text removed from the deletion outside Suggesting mode
      update(editor, () => {
        $locate(1, true)[0].spliceText(1, 1, '');
      });
      // Text typed inside the insertion ("ghijkl" now starts at 6) joins it
      select(editor, 9);
      dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, 'X');
      // The same elements and the same DOM text, written inside the wrapper
      expect(elementAt(editor, 1)).toBe(del);
      expect(del.innerHTML).toBe('<del>bde</del>');
      expect(del.firstElementChild!.firstChild).toBe(delText);
      expect(elementAt(editor, 8)).toBe(ins);
      expect(ins.innerHTML).toBe('<ins>hiXjk</ins>');
      expect(ins.firstElementChild!.firstChild).toBe(insText);
      expect(root.textContent).toBe('abdef ghiXjkl');
    });

    test('typing in Suggesting mode extends the same <ins>', () => {
      const {editor, root} = createEditor({suggesting: true});
      setDocument(editor, ['abc']);
      select(editor, 3);
      dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, 'X');
      const ins = elementAt(editor, 3);
      expect(ins.innerHTML).toBe('<ins>X</ins>');
      const wrapper = ins.firstElementChild;
      dispatch(editor, CONTROLLED_TEXT_INSERTION_COMMAND, 'Y');
      expect(elementAt(editor, 3)).toBe(ins);
      expect(ins.firstElementChild).toBe(wrapper);
      expect(ins.innerHTML).toBe('<ins>XY</ins>');
      expect(root.textContent).toBe('abcXY');
    });

    test('a format change of a suggested leaf keeps the <del> around the text', () => {
      const {editor, root} = createEditor();
      setDocument(editor, [{format: ['code'], text: 'code'}, ' plain']);
      mark(editor, SuggestedDeletionExtension, 0, 4, 'd1');
      mark(editor, SuggestedDeletionExtension, 5, 10, 'd2');
      const code = leaves(root)[0];
      // The inner element is replaced, in the same outer element
      update(editor, () => {
        $locate(0, true)[0].toggleFormat('bold');
      });
      expect(leaves(root)[0]).toBe(code);
      expect(code.innerHTML).toBe(
        '<strong class="text-bold text-code"><del>code</del></strong>',
      );
      update(editor, () => {
        $locate(0, true)[0].setTextContent('c0de');
      });
      expect(code.innerHTML).toBe(
        '<strong class="text-bold text-code"><del>c0de</del></strong>',
      );
      // The outer element is replaced
      update(editor, () => {
        $locate(6, true)[0].toggleFormat('italic');
      });
      expect(leaves(root)[2].outerHTML).toBe(
        '<em class="text-italic" data-lexical-suggestion="deletion" data-lexical-text="true" data-lexical-suggested-deletion-ids="d2" spellcheck="false"><del>plain</del></em>',
      );
    });

    test('the selection maps to and from the text inside the <del>', () => {
      const {editor, root} = createEditor();
      setDocument(editor, [{format: ['bold'], text: 'bold'}, ' rest']);
      mark(editor, SuggestedDeletionExtension, 1, 3, 'd1');
      const strong = leaves(root)[1];
      expect(strong.outerHTML).toContain('<del>ol</del>');
      const text = strong.firstElementChild!.firstChild as Text;
      // From the DOM: a range in the wrapped text, and one on the wrapper
      editor.update(
        () => {
          const selection = $createRangeSelection();
          selection.applyDOMRange(
            new StaticRange({
              endContainer: text,
              endOffset: 2,
              startContainer: text,
              startOffset: 1,
            }),
          );
          $setSelection(selection);
          expect(selection.getTextContent()).toBe('l');
          expect(selection.anchor.getNode().getTextContent()).toBe('ol');
          expect(selection.anchor.offset).toBe(1);
        },
        {discrete: true},
      );
      editor.update(
        () => {
          const selection = $createRangeSelection();
          selection.applyDOMRange(
            new StaticRange({
              endContainer: strong.firstElementChild!,
              endOffset: 1,
              startContainer: strong.firstElementChild!,
              startOffset: 0,
            }),
          );
          expect(selection.getTextContent()).toBe('ol');
        },
        {discrete: true},
      );
      // To the DOM: the text node the reconciler writes
      root.focus();
      select(editor, 2, 3);
      const domSelection = window.getSelection()!;
      expect(domSelection.anchorNode).toBe(text);
      expect(domSelection.anchorOffset).toBe(1);
      expect(domSelection.focusNode).toBe(text);
      expect(domSelection.focusOffset).toBe(2);
    });

    test.each(['before', 'after'] as const)(
      "another extension's decoration next to the text stays outside the <del> (registered %s)",
      order => {
        // A badge before the text that is not editable, kept out of the
        // text with a slot boundary: the pattern of DOMRenderExtension's own
        // tests
        const PreludeExtension = defineExtension({
          dependencies: [
            configExtension(DOMRenderExtension, {
              overrides: [
                domOverride([TextNode], {
                  $createDOM: (_node, $next) => {
                    const element = $next();
                    const prelude = document.createElement('span');
                    prelude.setAttribute('data-prelude', '');
                    prelude.contentEditable = 'false';
                    prelude.textContent = '§';
                    setDOMUnmanaged(prelude);
                    element.insertBefore(prelude, element.firstChild);
                    return element;
                  },
                  $getDOMSlot: (_node, dom, $next) => {
                    const prelude = dom.querySelector(
                      ':scope > [data-prelude]',
                    );
                    return isHTMLElement(prelude)
                      ? $next().withAfter(prelude)
                      : $next();
                  },
                }),
              ],
            }),
          ],
          name: '@test/Prelude',
        });
        const markup = configExtension(SuggestionMarkupExtension, {});
        const editor = buildEditorFromExtensions(
          defineExtension({
            dependencies: [
              RichTextExtension,
              ...(order === 'before'
                ? [PreludeExtension, markup]
                : [markup, PreludeExtension]),
            ],
            name: '[root]',
          }),
        );
        const root = document.createElement('div');
        root.contentEditable = 'true';
        document.body.appendChild(root);
        editor.setRootElement(root);
        setDocument(editor, ['hello']);
        const prelude =
          '<span data-prelude="" contenteditable="false">§</span>';
        expect(leaves(root)[0].innerHTML).toBe(`${prelude}hello`);
        mark(editor, SuggestedDeletionExtension, 0, 5, 'd1');
        const leaf = leaves(root)[0];
        expect(leaf.innerHTML).toBe(`${prelude}<del>hello</del>`);
        // Text edits go to the text in the wrapper, and nowhere else
        update(editor, () => {
          $locate(0, true)[0].setTextContent('help');
        });
        expect(leaves(root)[0]).toBe(leaf);
        expect(leaf.innerHTML).toBe(`${prelude}<del>help</del>`);
        update(editor, () => {
          $rejectSuggestion('d1');
        });
        expect(leaves(root)[0].innerHTML).toBe(`${prelude}help`);
      },
    );

    test.each(['before', 'after'] as const)(
      "the text is wrapped where another extension's DOM slot puts it, levels below (registered %s)",
      order => {
        // The text of every TextNode two elements below its own element
        const DeepSlotExtension = defineExtension({
          dependencies: [
            configExtension(DOMRenderExtension, {
              overrides: [
                domOverride([TextNode], {
                  $createDOM: (_node, $next) => {
                    const element = $next();
                    const middle = document.createElement('span');
                    const deep = document.createElement('span');
                    middle.setAttribute('data-middle', '');
                    deep.setAttribute('data-deep', '');
                    while (element.firstChild !== null) {
                      deep.appendChild(element.firstChild);
                    }
                    middle.appendChild(deep);
                    element.appendChild(middle);
                    return element;
                  },
                  $getDOMSlot: (_node, dom, $next) => {
                    const deep = dom.querySelector('[data-deep]');
                    return isHTMLElement(deep)
                      ? $next().withElement(deep)
                      : $next();
                  },
                }),
              ],
            }),
          ],
          name: '@test/DeepSlot',
        });
        const markup = configExtension(SuggestionMarkupExtension, {});
        const editor = buildEditorFromExtensions(
          defineExtension({
            dependencies: [
              RichTextExtension,
              ...(order === 'before'
                ? [DeepSlotExtension, markup]
                : [markup, DeepSlotExtension]),
            ],
            name: '[root]',
          }),
        );
        const root = document.createElement('div');
        root.contentEditable = 'true';
        document.body.appendChild(root);
        editor.setRootElement(root);
        setDocument(editor, ['hello']);
        const inside = (html: string) =>
          `<span data-middle=""><span data-deep="">${html}</span></span>`;
        expect(leaves(root)[0].innerHTML).toBe(inside('hello'));
        mark(editor, SuggestedDeletionExtension, 0, 5, 'd1');
        const leaf = leaves(root)[0];
        expect(leaf.innerHTML).toBe(inside('<del>hello</del>'));
        // The new text only, in the wrapper
        update(editor, () => {
          $locate(0, true)[0].setTextContent('world');
        });
        expect(leaves(root)[0]).toBe(leaf);
        expect(leaf.innerHTML).toBe(inside('<del>world</del>'));
        expect(root.textContent).toBe('world');
        update(editor, () => {
          $rejectSuggestion('d1');
        });
        expect(leaves(root)[0].innerHTML).toBe(inside('world'));
      },
    );

    test('a TextNode with an outer format element that is emptied and written again keeps its text in the <ins>', () => {
      const {editor, root} = createEditor();
      update(editor, () => {
        // Unmergeable: an empty one is kept in the document
        const text = $createTextNode('x')
          .toggleFormat('code')
          .toggleUnmergeable();
        $getRoot().clear().append($createParagraphNode().append(text));
        $addMarkID(SuggestedInsertionExtension, 'i1', text.select(0, 1));
        $setSelection(null);
      });
      const inner = () => leaves(root)[0].innerHTML;
      expect(inner()).toBe('<span class="text-code"><ins>x</ins></span>');
      for (const text of ['', 'yz']) {
        update(editor, () => {
          $getRoot().getAllTextNodes()[0].setTextContent(text);
        });
        expect(inner()).toBe(
          `<span class="text-code"><ins>${text}</ins></span>`,
        );
      }
    });

    test('accepting and rejecting render plain spans again', () => {
      for (const decide of ['accept', 'reject'] as const) {
        const {editor, root} = createEditor();
        setDocument(editor, ['Q3Q4']);
        mark(editor, SuggestedDeletionExtension, 0, 2, 'r1');
        mark(editor, SuggestedInsertionExtension, 2, 4, 'r1');
        expect(leaves(root).map(leaf => leaf.innerHTML)).toEqual([
          '<del>Q3</del>',
          '<ins>Q4</ins>',
        ]);
        update(editor, () => {
          if (decide === 'accept') {
            $acceptSuggestion('r1');
          } else {
            $rejectSuggestion('r1');
          }
        });
        expect(leafHTML(root)).toEqual([
          `<span data-lexical-text="true">${decide === 'accept' ? 'Q4' : 'Q3'}</span>`,
        ]);
      }
    });

    test('aria-description and aria-details on the <del> or <ins>, spellcheck on the leaf', () => {
      const {editor, root} = createEditor({
        describe: (kind, ids) => `suggested ${kind} by ${ids.join(' and ')}`,
        details: ids => `card-${ids.join('-')}`,
      });
      setDocument(editor, ['abc def']);
      mark(editor, SuggestedInsertionExtension, 0, 3, 'ana');
      mark(editor, SuggestedDeletionExtension, 1, 2, 'bo');
      mark(editor, SuggestedDeletionExtension, 4, 7, 'cy');
      const wrapper = (leaf: HTMLElement) => leaf.firstElementChild!;
      const [a, b, , , def] = leaves(root);
      expect(wrapper(a).outerHTML).toBe(
        '<ins aria-description="suggested insertion by ana" aria-details="card-ana">a</ins>',
      );
      expect(a.hasAttribute('aria-description')).toBe(false);
      expect(a.hasAttribute('spellcheck')).toBe(false);
      expect(wrapper(b).nodeName).toBe('DEL');
      expect(wrapper(b).getAttribute('aria-description')).toBe(
        'suggested deletion by bo; suggested insertion by ana',
      );
      expect(wrapper(b).getAttribute('aria-details')).toBe('card-bo-ana');
      expect(b.getAttribute('spellcheck')).toBe('false');
      expect(wrapper(def).getAttribute('aria-description')).toBe(
        'suggested deletion by cy',
      );
      expect(def.getAttribute('spellcheck')).toBe('false');
      // A new describe re-renders the leaves
      getExtensionDependencyFromEditor(
        editor,
        SuggestionMarkupExtension,
      ).output.describe.value = kind => `pending ${kind}`;
      expect(wrapper(leaves(root)[4]).getAttribute('aria-description')).toBe(
        'pending deletion',
      );
      expect(wrapper(leaves(root)[0]).getAttribute('aria-description')).toBe(
        'pending insertion',
      );
    });

    test('ids hidden by isMarkIDShown are not rendered', () => {
      let shown = false;
      const {editor, root} = createEditor({
        describe: kind => kind,
        isDeletionIDShown: id => shown || id !== 'hidden',
      });
      setDocument(editor, ['abc def']);
      mark(editor, SuggestedDeletionExtension, 0, 3, 'hidden');
      mark(editor, SuggestedDeletionExtension, 4, 7, 'visible');
      expect(leafHTML(root)[0]).toBe(
        '<span data-lexical-text="true">abc</span>',
      );
      expect(leaves(root)[2].innerHTML).toBe(
        '<del aria-description="deletion">def</del>',
      );
      shown = true;
      getExtensionDependencyFromEditor(
        editor,
        SuggestedDeletionExtension,
      ).output.isMarkIDShown.value = id => shown || id !== 'hidden';
      expect(leaves(root)[0].innerHTML).toBe(
        '<del aria-description="deletion">abc</del>',
      );
    });

    test('HTML export is unchanged', () => {
      const build = (markup: boolean) => {
        const {editor} = createEditor({markup});
        setDocument(editor, [
          'plain ',
          {format: ['bold'], text: 'bold'},
          {format: ['code'], text: 'code'},
        ]);
        mark(editor, SuggestedDeletionExtension, 0, 5, 'd1');
        mark(editor, SuggestedInsertionExtension, 6, 14, 'i1');
        return editor;
      };
      const html = (editor: LexicalEditor) =>
        editor.read(() => $generateHtmlFromNodes(editor, null));
      const withMarkup = html(build(true));
      expect(withMarkup).toBe(html(build(false)));
      expect(withMarkup).not.toMatch(/<del|<ins|data-lexical-suggestion|aria-/);
      // The clipboard preview leaves the deletion out and adds no markup
      const editor = build(true);
      select(editor, 0, 14);
      const clipboardHTML = editor.read(() => {
        return $getClipboardDataFromSelection($getSelection())['text/html'];
      });
      expect(clipboardHTML).not.toContain('plain');
      expect(clipboardHTML).toContain('bold');
      expect(clipboardHTML).not.toMatch(/<del|<ins|data-lexical-suggestion/);
    });
  });

  describe('navigation', () => {
    // "A x B oldnew C y end": an insertion, a replacement, a deletion
    function createNavigationEditor() {
      const {editor} = createEditor();
      setDocument(editor, ['A x B oldnew C y end']);
      mark(editor, SuggestedInsertionExtension, 2, 3, 'i1');
      mark(editor, SuggestedDeletionExtension, 6, 9, 'r1');
      mark(editor, SuggestedInsertionExtension, 9, 12, 'r1');
      mark(editor, SuggestedDeletionExtension, 15, 16, 'd1');
      return editor;
    }

    const next = (editor: LexicalEditor) =>
      dispatch(editor, SELECT_NEXT_SUGGESTION_COMMAND, undefined);
    const previous = (editor: LexicalEditor) =>
      dispatch(editor, SELECT_PREVIOUS_SUGGESTION_COMMAND, undefined);

    test('next and previous select each suggestion in document order', () => {
      const editor = createNavigationEditor();
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('x');
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('oldnew');
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('y');
      expect(next(editor)).toBe(false);
      expect(selectedText(editor)).toBe('y');
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('oldnew');
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('x');
      expect(previous(editor)).toBe(false);
    });

    test('from a caret inside a suggestion', () => {
      const editor = createNavigationEditor();
      select(editor, 10);
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('y');
      select(editor, 10);
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('oldnew');
      select(editor, 0);
      expect(previous(editor)).toBe(false);
      select(editor, 20);
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('y');
    });

    test('a nested suggestion is a stop of its own', () => {
      const {editor} = createEditor();
      setDocument(editor, ['abcde']);
      mark(editor, SuggestedInsertionExtension, 0, 5, 't1');
      mark(editor, SuggestedDeletionExtension, 2, 3, 's2');
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('abcde');
      expect(editor.read($getSuggestionAtSelection)?.ids).toEqual(['t1']);
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('c');
      expect(editor.read($getSuggestionAtSelection)?.ids).toEqual(['s2']);
      expect(next(editor)).toBe(false);
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('abcde');
    });

    test('$getSuggestionAtSelection describes the suggestion at the caret', () => {
      const editor = createNavigationEditor();
      const at = (offset: number) => {
        select(editor, offset);
        return editor.read($getSuggestionAtSelection);
      };
      expect(at(0)).toBe(null);
      expect(at(2)).toEqual({
        ids: ['i1'],
        kinds: ['insertion'],
        suggestions: [
          {
            deletedText: '',
            id: 'i1',
            insertedText: 'x',
            kinds: ['insertion'],
            text: 'x',
          },
        ],
        text: 'x',
      });
      expect(at(7)).toEqual({
        ids: ['r1'],
        kinds: ['deletion', 'insertion'],
        suggestions: [
          {
            deletedText: 'old',
            id: 'r1',
            insertedText: 'new',
            kinds: ['deletion', 'insertion'],
            text: 'oldnew',
          },
        ],
        text: 'oldnew',
      });
      expect(at(16)?.kinds).toEqual(['deletion']);
      expect(at(17)).toBe(null);
    });

    test('the listener hears when the caret enters a different suggestion', () => {
      const editor = createNavigationEditor();
      const calls: [null | string, null | string][] = [];
      const ids = (suggestion: null | SuggestionAtSelection) =>
        suggestion === null ? null : suggestion.ids.join(',');
      const unregister = registerSuggestionAtSelectionListener(
        editor,
        (current, prev) => calls.push([ids(current), ids(prev)]),
      );
      select(editor, 0);
      select(editor, 2);
      select(editor, 3);
      select(editor, 4);
      next(editor);
      select(editor, 8);
      update(editor, () => {
        $acceptSuggestion('r1');
      });
      unregister();
      select(editor, 15);
      expect(calls).toEqual([
        ['i1', null],
        [null, 'i1'],
        ['r1', null],
        [null, 'r1'],
      ]);
    });

    test('from a range that encloses suggestions, both ways', () => {
      const editor = createNavigationEditor();
      select(editor, 0, 20);
      expect(previous(editor)).toBe(true);
      expect(selectedText(editor)).toBe('y');
      select(editor, 0, 20);
      expect(next(editor)).toBe(true);
      expect(selectedText(editor)).toBe('x');
      // One suggestion, as the reviewers probed it
      const {editor: one} = createEditor();
      setDocument(one, ['hello world']);
      mark(one, SuggestedInsertionExtension, 6, 11, 'i1');
      select(one, 0, 11);
      expect(previous(one)).toBe(true);
      expect(selectedText(one)).toBe('world');
    });

    test('a suggestion with several runs at the selection is listed once', () => {
      const {editor} = createEditor();
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append($createTextNode('a plain b')),
            $createParagraphNode().append($createTextNode('middle')),
            $createParagraphNode().append($createTextNode('c end')),
          );
        const [first, , last] = $getRoot().getChildren() as ElementNode[];
        const mark1 = (block: ElementNode, start: number, end: number) => {
          const text = block.getAllTextNodes().find(node => {
            return node.getTextContent().length > end - 1;
          })!;
          $addMarkID(
            SuggestedInsertionExtension,
            'dup1',
            text.select(start, end),
          );
        };
        mark1(first, 0, 1);
        mark1(first, 7, 8);
        mark1(last, 0, 1);
        $setSelection(null);
      });
      // In one block
      update(editor, () => {
        const texts = $paragraph().getAllTextNodes();
        const selection = $createRangeSelection();
        selection.anchor.set(texts[0].getKey(), 0, 'text');
        selection.focus.set(texts[texts.length - 1].getKey(), 1, 'text');
        $setSelection(selection);
      });
      const inBlock = editor.read($getSuggestionAtSelection)!;
      expect(inBlock.ids).toEqual(['dup1']);
      expect(inBlock.suggestions.map(({id, text}) => [id, text])).toEqual([
        ['dup1', 'a'],
        ['dup1', 'b'],
      ]);
      expect(inBlock.text).toBe('ab');
      // Across blocks, from the second block: the first block is not read
      update(editor, () => {
        const blocks = $getRoot().getChildren() as ElementNode[];
        const selection = $createRangeSelection();
        selection.anchor.set(
          blocks[1].getFirstChildOrThrow().getKey(),
          0,
          'text',
        );
        selection.focus.set(blocks[2].getAllTextNodes()[0].getKey(), 1, 'text');
        $setSelection(selection);
      });
      const across = editor.read($getSuggestionAtSelection)!;
      expect(across.ids).toEqual(['dup1']);
      expect(across.text).toBe('c');
      // And backward over all three
      update(editor, () => {
        const blocks = $getRoot().getChildren() as ElementNode[];
        const selection = $createRangeSelection();
        selection.anchor.set(
          blocks[2].getAllTextNodes()[0].getKey(),
          1,
          'text',
        );
        selection.focus.set(blocks[0].getAllTextNodes()[0].getKey(), 0, 'text');
        $setSelection(selection);
      });
      const all = editor.read($getSuggestionAtSelection)!;
      expect(all.ids).toEqual(['dup1']);
      expect(all.text).toBe('abc');
    });

    test('commands are not handled without the extension', () => {
      const {editor} = createEditor({markup: false});
      setDocument(editor, ['abc']);
      mark(editor, SuggestedInsertionExtension, 0, 1, 'i1');
      select(editor, 2);
      expect(next(editor)).toBe(false);
      expect(selectedText(editor)).toBe('');
    });
  });
});
