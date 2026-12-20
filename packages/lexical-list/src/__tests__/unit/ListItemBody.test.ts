/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createHorizontalRuleNode,
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
  HorizontalRuleExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {$generateHtmlFromNodes, DOMImportExtension} from '@lexical/html';
import {
  $createListItemBodyNode,
  $createListItemNode,
  $createListNode,
  $isListItemBodyNode,
  $isListItemNode,
  $removeList,
  CheckListExtension,
  ListExtension,
  ListItemBodyNode,
  ListItemNode,
  ListNode,
  registerList,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {$setBlocksType} from '@lexical/selection';
import {
  $createTableNodeWithDimensions,
  INSERT_TABLE_COMMAND,
  TableExtension,
} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  configExtension,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  ElementNode,
  getDeclaredNodeStructure,
  INDENT_CONTENT_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  OUTDENT_CONTENT_COMMAND,
  type SerializedEditorState,
} from 'lexical';
import {
  $createTestDecoratorNode,
  TestDecoratorNode,
} from 'lexical/src/__tests__/utils';
import {assert, describe, expect, test} from 'vitest';

/** An element as `[type, ...children]`, text as its content. */
function shape(node: LexicalNode): unknown {
  if (node instanceof ElementNode) {
    return [node.getType(), ...node.getChildren().map(shape)];
  }
  return $isTextNode(node) ? node.getTextContent() : node.getType();
}

function rootShape(editor: LexicalEditor): unknown[] {
  return editor.read(() => $getRoot().getChildren().map(shape));
}

function build(
  options: {structure?: boolean; check?: boolean; decorator?: boolean} = {},
): LexicalEditor & Disposable {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        options.check ? CheckListExtension : ListExtension,
        configExtension(TableExtension, {hasHorizontalScroll: false}),
        HorizontalRuleExtension,
        ...(options.structure ? [NodeStructureExtension] : []),
      ],
      name: 'list-item-body',
      nodes: options.decorator ? [TestDecoratorNode] : [],
      onError: e => {
        throw e;
      },
    }),
  );
}

/** The editor without the body class: a block in an item is lifted out. */
function buildWithoutBody(): LexicalEditor & Disposable {
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(TableExtension, {hasHorizontalScroll: false}),
        NodeStructureExtension,
      ],
      name: 'list-without-body',
      nodes: () => [ListNode, ListItemNode],
      onError: e => {
        throw e;
      },
      register: editor => registerList(editor),
    }),
  );
}

const update = (editor: LexicalEditor, fn: () => void) =>
  editor.update(fn, {discrete: true});

const $t = (text: string) => $createTextNode(text);
const $p = (text: string) => $createParagraphNode().append($t(text));
// Children put in as they are: ListItemNode.append unwraps a paragraph and
// merges a list item into the item.
const $item = (...children: LexicalNode[]) =>
  $createListItemNode().splice(0, 0, children);
const $body = (...children: LexicalNode[]) =>
  $createListItemBodyNode().append(...children);

/** `- install`, then a body with a 1x1 table, then `- run`. */
function $installRun(): void {
  $getRoot()
    .clear()
    .append(
      $createListNode('bullet').append(
        $item(
          $t('install'),
          $body($createTableNodeWithDimensions(1, 1, false)),
        ),
        $item($t('run')),
      ),
    );
}

const TABLE_1X1 = [
  'table',
  ['tablerow', ['tablecell', ['paragraph']]],
] as const;

describe('ListItemBodyNode', () => {
  test('declares that it holds blocks and is always a shadow root', () => {
    expect(getDeclaredNodeStructure(ListItemBodyNode).children).toBe('block');
    expect(getDeclaredNodeStructure(ListItemNode).children).toEqual([
      'inline',
      ListNode,
      ListItemBodyNode,
    ]);
    using editor = build();
    update(editor, () => {
      const body = $createListItemBodyNode();
      expect(body.isShadowRoot()).toBe(true);
      expect(body.isInline()).toBe(false);
      expect(body.getType()).toBe('listitem-body');
    });
  });

  test('ListExtension registers it', () => {
    using editor = build();
    expect(editor.hasNode(ListItemBodyNode)).toBe(true);
  });

  test('its JSON round-trips', () => {
    using editor = build();
    update(editor, $installRun);
    const json: SerializedEditorState = editor.getEditorState().toJSON();
    const item = (
      json.root.children[0] as unknown as {
        children: {children: {type: string}[]}[];
      }
    ).children[0];
    expect(item.children.map(c => c.type)).toEqual(['text', 'listitem-body']);
    using other = build();
    other.setEditorState(other.parseEditorState(json));
    expect(rootShape(other)).toEqual(rootShape(editor));
  });

  test("its first line follows the item's text after a line break, in the item's text content", () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('Install'), $body($p('note'), $p('more'))),
            $item($body($p('alone'))),
          ),
        );
    });
    editor.read(() => {
      const list = $getRoot().getFirstChildOrThrow() as ListNode;
      const [first, second] = list.getChildren() as ListItemNode[];
      expect(first.getTextContent()).toBe('Install\nnote\n\nmore');
      expect(first.getTextContentSize()).toBe(first.getTextContent().length);
      // No text before the body: no line break either.
      expect(second.getTextContent()).toBe('alone');
      expect(second.getTextContentSize()).toBe(5);
    });
  });

  test("a deeply nested list's text content takes time linear in its depth", () => {
    using editor = build();
    update(editor, () => {
      // 40 levels: reading each level's text twice would take 2^40 reads.
      let inner = $createListNode('bullet').append($item($t('deep')));
      for (let i = 0; i < 40; i++) {
        inner = $createListNode('bullet').append(
          $item($t(`level ${i}`)),
          $item(inner),
        );
      }
      $getRoot().clear().append(inner);
    });
    editor.read(() => {
      const text = $getRoot().getTextContent();
      expect(text).toContain('deep');
      expect($getRoot().getTextContentSize()).toBe(text.length);
    });
  });

  test.each([
    ['one block', ['note']],
    ['two blocks', ['note', 'more']],
  ])(
    'copying one whole item with a body of %s keeps the list item',
    (_name, blocks) => {
      using editor = build();
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item($t('Install'), $body(...blocks.map(b => $p(b)))),
            ),
          );
        const texts = $getRoot().getAllTextNodes();
        const last = texts[texts.length - 1];
        const selection = texts[0].select(0, 0);
        selection.focus.set(last.getKey(), last.getTextContentSize(), 'text');
        const html = $generateHtmlFromNodes(editor, selection);
        expect(html).toContain('<ul');
        expect(html).toContain('<li');
        expect(html).toContain(blocks[blocks.length - 1]);
        // Part of the item is not the whole item: no list around it.
        const part = texts[0].select(1, 1);
        part.focus.set(last.getKey(), last.getTextContentSize(), 'text');
        expect($generateHtmlFromNodes(editor, part)).not.toContain('<li');
      });
    },
  );

  test('copying one whole item whose body ends with a horizontal rule keeps the list item', () => {
    using editor = build();
    update(editor, () => {
      const item = $item(
        $t('Install'),
        $body($p('note'), $createHorizontalRuleNode()),
      );
      $getRoot().clear().append($createListNode('bullet').append(item));
      const body = item.getLastChildOrThrow() as ElementNode;
      const selection = $getRoot().getAllTextNodes()[0].select(0, 0);
      // The end of the rule: an element point after it, in the body.
      selection.focus.set(body.getKey(), body.getChildrenSize(), 'element');
      const html = $generateHtmlFromNodes(editor, selection);
      expect(html).toContain('<li');
      expect(html).toContain('<hr');
    });
  });

  test('copying one whole item whose text starts with an inline decorator keeps the list item', () => {
    using editor = build({decorator: true});
    update(editor, () => {
      const item = $item(
        $createTestDecoratorNode().setIsInline(true),
        $t('Install'),
        $body($p('note')),
      );
      $getRoot().clear().append($createListNode('bullet').append(item));
      const selection = item.select(0, 0);
      const note = $getRoot().getAllTextNodes()[1];
      selection.focus.set(note.getKey(), 4, 'text');
      const html = $generateHtmlFromNodes(editor, selection);
      expect(html).toContain('<li');
      // From after the decorator, the item is not whole.
      const part = item.select(1, 1);
      part.focus.set(note.getKey(), 4, 'text');
      expect($generateHtmlFromNodes(editor, part)).not.toContain('<li');
    });
  });

  test("only the body has text content of its own: list items keep ElementNode's", () => {
    expect(ListItemNode.prototype.getTextContent).toBe(
      ElementNode.prototype.getTextContent,
    );
    expect(ListItemNode.prototype.getTextContentSize).toBe(
      ElementNode.prototype.getTextContentSize,
    );
  });

  test('renders a div inside the li, with the theme class', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [RichTextExtension, ListExtension, TableExtension],
        name: 'list-item-body-dom',
        theme: {list: {listitem: 'li', listitemBody: 'li-body'}},
      }),
    );
    const root = document.createElement('div');
    editor.setRootElement(root);
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $body($p('b')))),
        );
    });
    const li = root.querySelector('li');
    assert(li !== null, 'expected an li');
    const div = li.querySelector(':scope > div');
    assert(div !== null, 'expected the body in the li');
    expect(div.className).toBe('li-body');
    expect(div.querySelector('p')!.textContent).toBe('b');
    // One list, one item: the body adds no item of its own.
    expect(root.querySelectorAll('ul').length).toBe(1);
    expect(root.querySelectorAll('li').length).toBe(1);
    editor.setRootElement(null);
  });

  test('outside a list item it unwraps itself', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($body($p('a'), $p('b')));
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'a'],
      ['paragraph', 'b'],
    ]);
  });

  test('an empty body is removed', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $body($p('b')))),
        );
    });
    update(editor, () => {
      const body = $getRoot()
        .getAllTextNodes()[1]
        .getParentOrThrow()
        .getParentOrThrow();
      assert($isListItemBodyNode(body), 'expected the body');
      body.getFirstChildOrThrow().remove();
    });
    expect(rootShape(editor)).toEqual([['list', ['listitem', 'a']]]);
  });
});

describe('the normalization keeps a block in its list item, in a body', () => {
  test('a table after the item text goes into a new body; the list is not split', () => {
    using editor = build({structure: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('number').append(
            $item($t('install'), $createTableNodeWithDimensions(1, 1, false)),
            $item($t('run')),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'install', ['listitem-body', TABLE_1X1]],
        ['listitem', 'run'],
      ],
    ]);
  });

  test('without the body class, the table is lifted out as before', () => {
    using editor = buildWithoutBody();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('number').append(
            $item($t('install'), $createTableNodeWithDimensions(1, 1, false)),
            $item($t('run')),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'install']],
      TABLE_1X1,
      ['list', ['listitem', 'run']],
    ]);
  });

  test('a plain paragraph before any block is still joined as a line of the item', () => {
    using editor = build({structure: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $p('b'), $p('c'))),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a', 'linebreak', 'b', 'linebreak', 'c']],
    ]);
  });

  test('a paragraph after a block goes into the body after it', () => {
    using editor = build({structure: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(
              $t('a'),
              $createHeadingNode('h2').append($t('h')),
              $p('after'),
            ),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'a',
          ['listitem-body', ['heading', 'h'], ['paragraph', 'after']],
        ],
      ],
    ]);
  });

  test('a block next to an existing body goes into it, which keeps its key', () => {
    using editor = build({structure: true});
    let bodyKey = '';
    update(editor, () => {
      const body = $body($p('kept'));
      bodyKey = body.getKey();
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item($t('a'), body)));
    });
    update(editor, () => {
      const body = $getNodeByKey(bodyKey);
      assert($isListItemBodyNode(body), 'expected the body');
      body.insertBefore($createQuoteNode().append($t('q')));
      body.insertAfter($createHeadingNode('h3').append($t('h')));
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'a',
          [
            'listitem-body',
            ['quote', 'q'],
            ['paragraph', 'kept'],
            ['heading', 'h'],
          ],
        ],
      ],
    ]);
    expect(editor.read(() => $isListItemBodyNode($getNodeByKey(bodyKey)))).toBe(
      true,
    );
  });

  test('text after a body stays in the item, after it', () => {
    using editor = build({structure: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('a'), $body($p('b')), $t('c')),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a', ['listitem-body', ['paragraph', 'b']], 'c']],
    ]);
  });

  test('a list item in a list item is lifted out as without the body (its parent must be a list)', () => {
    const $build = () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $item($t('b')))),
        );
    };
    using editor = build({structure: true});
    update(editor, $build);
    using without = buildWithoutBody();
    update(without, $build);
    expect(rootShape(editor)).toEqual(rootShape(without));
    expect(JSON.stringify(rootShape(editor))).not.toContain('listitem-body');
  });

  test('a nested list next to text still gets an item of its own (D31)', () => {
    using editor = build({structure: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('a'), $createListNode('bullet').append($item($t('b')))),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a'], ['listitem', ['list', ['listitem', 'b']]]],
    ]);
  });
});

/** Puts the caret at `offset` in the text node holding `text`. */
function $caretIn(text: string, offset: number): void {
  const node = $getRoot()
    .getAllTextNodes()
    .find(n => n.getTextContent() === text);
  assert(node !== undefined, `no text "${text}"`);
  node.select(offset, offset);
}

describe('inserting a table into a list item', () => {
  test.each([
    ['at the start of the item text', 'install', 0],
    ['in an empty item', '', 0],
  ])('%s: the list is split around it, as before', (_name, text, offset) => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            text === '' ? $createListItemNode() : $item($t(text)),
          ),
        );
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      if (text === '') {
        item.select(0, 0);
      } else {
        $caretIn(text, offset);
      }
    });
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {columns: '1', rows: '1'});
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(n => n.getType()),
      ),
    ).toEqual(['list', 'table', 'list']);
    editor.read(() => {
      expect(
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ).toEqual(text === '' ? [] : [text]);
    });
  });
  test('at the end of the item text: into a new body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a')), $item($t('b'))),
        );
      $caretIn('a', 1);
    });
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {columns: '1', rows: '1'});
    // An empty paragraph follows the table, as at the end of the root, for
    // the caret to go to below it.
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'a', ['listitem-body', TABLE_1X1, ['paragraph']]],
        ['listitem', 'b'],
      ],
    ]);
    // The caret is in the table's first cell.
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getType()).toBe('paragraph');
      expect(selection.anchor.getNode().getParentOrThrow().getType()).toBe(
        'tablecell',
      );
    });
  });

  test('in the middle of the item text: the table goes at the start of the body, and the text stays whole', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item($t('abcd'))));
      $caretIn('abcd', 2);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createTableNodeWithDimensions(1, 1, false));
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'abcd', ['listitem-body', TABLE_1X1, ['paragraph']]],
      ],
    ]);
    // The caret leaves the item's text for the block's landing paragraph.
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      const block = selection.anchor.getNode();
      expect($isParagraphNode(block) && block.isEmpty()).toBe(true);
      expect($isListItemBodyNode(block.getParent())).toBe(true);
    });
  });

  test('blocks inserted one by one from the same place in the item text keep their order', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('ab'), $body($p('note')))),
        );
    });
    update(editor, () => {
      for (const text of ['one', 'two']) {
        $caretIn('ab', 1);
        $insertNodeToNearestRoot($createHeadingNode('h2').append($t(text)));
      }
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'ab',
          [
            'listitem-body',
            ['heading', 'one'],
            ['heading', 'two'],
            ['paragraph', 'note'],
          ],
        ],
      ],
    ]);
  });

  test('pasting a table in the middle of the item text: it goes into the body, the text whole', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('head tail'), $body($p('note'))),
          ),
        );
      $caretIn('head tail', 4);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $p('pasted'),
        $createTableNodeWithDimensions(1, 1, false),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'headpasted tail',
          ['listitem-body', TABLE_1X1, ['paragraph', 'note']],
        ],
      ],
    ]);
  });

  test('pasting a heading then a paragraph in the item text: the heading text joins it, the paragraph goes into the body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('head tail'), $body($p('note'))),
          ),
        );
      $caretIn('head tail', 4);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $createHeadingNode('h2').append($t('BLOCK')),
        $p('pasted'),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'headBLOCK tail',
          ['listitem-body', ['paragraph', 'pasted'], ['paragraph', 'note']],
        ],
      ],
    ]);
  });

  test('pasting text that ends with a line break, then a heading, at the end of the item text before its body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('head tail'), $body($p('note'))),
          ),
        );
      $caretIn('head tail', 9);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $createParagraphNode().append($t('pasted'), $createLineBreakNode()),
        $createHeadingNode('h2').append($t('BLOCK')),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'head tailpasted',
          'linebreak',
          ['listitem-body', ['heading', 'BLOCK'], ['paragraph', 'note']],
        ],
      ],
    ]);
  });

  test('pasting a table at the start of the item text splits the list before the item, which keeps its text and body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('head tail'), $body($p('note'))),
          ),
        );
      $caretIn('head tail', 0);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([$createTableNodeWithDimensions(1, 1, false)]);
    });
    expect(rootShape(editor)).toEqual([
      TABLE_1X1,
      [
        'list',
        ['listitem', 'head tail', ['listitem-body', ['paragraph', 'note']]],
      ],
    ]);
  });

  test('pasting a table then a paragraph in an item without a body adds no empty paragraph after them', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item($t('a b'))));
      $caretIn('a b', 1);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([
        $p('P'),
        $createTableNodeWithDimensions(1, 1, false),
        $p('Q'),
      ]);
    });
    // Into an item without a body every pasted block goes into a new body,
    // and the item's text stays as it is.
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'a b',
          ['listitem-body', ['paragraph', 'P'], TABLE_1X1, ['paragraph', 'Q']],
        ],
      ],
    ]);
  });

  test.each([4, 9])(
    'pasting one paragraph at offset %s of the text of an item with a body joins its text, and splits nothing',
    offset => {
      using editor = build();
      update(editor, () => {
        $getRoot()
          .clear()
          .append(
            $createListNode('bullet').append(
              $item($t('head tail'), $body($p('note'))),
            ),
          );
        $caretIn('head tail', offset);
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'expected a range selection');
        selection.insertNodes([$p('one')]);
      });
      const text = offset === 4 ? 'headone tail' : 'head tailone';
      expect(rootShape(editor)).toEqual([
        ['list', ['listitem', text, ['listitem-body', ['paragraph', 'note']]]],
      ]);
    },
  );

  test('pasting paragraphs alone in the item text is a paste of items, as before', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item($t('head tail'))));
      $caretIn('head tail', 4);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertNodes([$p('X'), $p('Y')]);
    });
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ),
    ).toEqual(['headX', 'Y tail']);
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .some(n => n.getType() === 'listitem-body'),
      ),
    ).toBe(false);
  });

  test('in the middle of the item text, before an existing body: at the start of that body, the text whole', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('abcd'), $body($p('note'))),
          ),
        );
      $caretIn('abcd', 2);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createTableNodeWithDimensions(1, 1, false));
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'abcd',
          ['listitem-body', TABLE_1X1, ['paragraph', 'note']],
        ],
      ],
    ]);
  });

  test('before an existing body: at the start of that body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $body($p('note')))),
        );
      $caretIn('a', 1);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createTableNodeWithDimensions(1, 1, false));
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'a', ['listitem-body', TABLE_1X1, ['paragraph', 'note']]],
      ],
    ]);
  });

  test('in the body: the table stays in the body, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $body($p('note')))),
        );
      $caretIn('note', 4);
    });
    update(editor, () => {
      $insertNodeToNearestRoot($createTableNodeWithDimensions(1, 1, false));
    });
    // As at the end of any shadow root, a paragraph follows the table for
    // the caret to go to.
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'a',
          ['listitem-body', ['paragraph', 'note'], TABLE_1X1, ['paragraph']],
        ],
      ],
    ]);
  });

  test('without the body class the list is split, as before', () => {
    using editor = buildWithoutBody();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a')), $item($t('b'))),
        );
      $caretIn('a', 1);
    });
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {columns: '1', rows: '1'});
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a']],
      TABLE_1X1,
      ['list', ['listitem', 'b']],
    ]);
  });
});

/** Backspace at the caret, as the rich text handler runs it. */
function $withDOM(editor: LexicalEditor, fn: () => void): void {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  editor.setRootElement(root);
  try {
    fn();
  } finally {
    editor.setRootElement(null);
    root.remove();
  }
}

function $backspace(editor: LexicalEditor): void {
  // Deleting a character reads the DOM selection's window.
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
  editor.setRootElement(root);
  try {
    update(editor, () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.deleteCharacter(true);
    });
  } finally {
    editor.setRootElement(null);
    root.remove();
  }
}

describe('editing around a list item body', () => {
  test('Enter at the end of the item text: a new item after the item, which keeps its body', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 7);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    // The caret is in the new item: typing gives it text.
    update(editor, () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertText('then');
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'install', ['listitem-body', TABLE_1X1]],
        ['listitem', 'then'],
        ['listitem', 'run'],
      ],
    ]);
  });

  test('Enter in the middle of the item text: the new item takes the rest of the text and the body', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 3);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'ins'],
        ['listitem', 'tall', ['listitem-body', TABLE_1X1]],
        ['listitem', 'run'],
      ],
    ]);
  });

  test('Enter in an item that holds only a body: a new item after it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($createListNode('bullet').append($item($body($p('note')))));
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      item.select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', ['listitem-body', ['paragraph', 'note']]],
        ['listitem'],
      ],
    ]);
  });

  test('Enter in the empty last paragraph of a body: a new item after the item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('number').append(
            $item($t('a'), $body($p('note'), $createParagraphNode())),
            $item($t('b')),
          ),
        );
      const body = $getRoot()
        .getAllTextNodes()[1]
        .getParentOrThrow()
        .getParentOrThrow();
      assert($isElementNode(body), 'expected the body');
      (body.getLastChildOrThrow() as ElementNode).select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'a', ['listitem-body', ['paragraph', 'note']]],
        ['listitem'],
        ['listitem', 'b'],
      ],
    ]);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect($isListItemNode(selection.anchor.getNode())).toBe(true);
      expect(selection.anchor.getNode().getIndexWithinParent()).toBe(1);
    });
  });

  test('Enter in an empty paragraph that is not the last of the body splits it, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('a'), $body($createParagraphNode(), $p('note'))),
          ),
        );
      const body = $getRoot()
        .getAllTextNodes()[1]
        .getParentOrThrow()
        .getParentOrThrow();
      assert($isElementNode(body), 'expected the body');
      (body.getFirstChildOrThrow() as ElementNode).select(0, 0);
    });
    editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        [
          'listitem',
          'a',
          [
            'listitem-body',
            ['paragraph'],
            ['paragraph'],
            ['paragraph', 'note'],
          ],
        ],
      ],
    ]);
  });

  test('Backspace at the start of the body moves the caret to the end of the item text, and moves no text', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(
              $t('a'),
              $body($p('note'), $createTableNodeWithDimensions(1, 1, false)),
            ),
          ),
        );
      $caretIn('note', 0);
    });
    const before = rootShape(editor);
    $backspace(editor);
    expect(rootShape(editor)).toEqual(before);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getTextContent()).toBe('a');
      expect(selection.anchor.offset).toBe(1);
    });
  });

  test('Backspace at the start of an item that holds only a body turns the item out of the list, as at the start of any item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('number').append(
            $item($t('one')),
            $item($body($p('note'))),
            $item($t('three')),
          ),
        );
      $caretIn('note', 0);
    });
    $backspace(editor);
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(n => [n.getType(), n.getTextContent()]),
      ),
    ).toEqual([
      ['list', 'one'],
      ['paragraph', 'note'],
      ['list', 'three'],
    ]);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getTextContent()).toBe('note');
      expect(selection.anchor.offset).toBe(0);
    });
  });

  test('Backspace before a horizontal rule that opens the body of an item with no text puts the caret before the rule', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('keep')),
            $item($body($createHorizontalRuleNode(), $p('rest'))),
          ),
        );
      const body = $getRoot()
        .getAllTextNodes()
        .find(n => n.getTextContent() === 'rest')!
        .getParentOrThrow()
        .getParentOrThrow();
      body.select(0, 0);
    });
    $backspace(editor);
    update(editor, () => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      selection.insertText('X');
    });
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ),
    ).toEqual(['keep', 'X', 'rest']);
  });

  test('Backspace at the start of a body that inline text follows (a shape concurrent edits leave) moves no text', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($body($p('note')), $t('after')),
          ),
        );
      $caretIn('note', 0);
    });
    $backspace(editor);
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      ),
    ).toEqual(['note', 'after']);
  });

  test.each([
    [
      'a body that inline text follows',
      () => $item($body($p('note')), $t('after')),
    ],
    [
      'the second of two bodies (a shape concurrent edits leave)',
      () => $item($body($p('first')), $body($p('note'))),
    ],
  ])(
    'the Backspace command at the start of %s moves no text and keeps the list',
    (_name, $build) => {
      using editor = build();
      update(editor, () => {
        $getRoot().clear().append($createListNode('bullet').append($build()));
      });
      const before = editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .map(n => n.getTextContent()),
      );
      $withDOM(editor, () => {
        update(editor, () => $caretIn('note', 0));
        editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
      });
      expect(
        editor.read(() =>
          $getRoot()
            .getAllTextNodes()
            .map(n => n.getTextContent()),
        ),
      ).toEqual(before);
      expect(
        editor.read(() =>
          $getRoot()
            .getChildren()
            .map(n => n.getType()),
        ),
      ).toEqual(['list']);
    },
  );

  // On iOS the keydown handler is the only one that runs: rich text lets the
  // key through, and the beforeinput that follows dispatches no
  // DELETE_CHARACTER_COMMAND.
  test('the Backspace keydown alone handles the start of a body: an item with only a body is turned out, one with text moves the caret', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('keep')),
            $item($body($p('only'))),
            $item($t('label'), $body($p('note'))),
          ),
        );
    });
    const keydown = () => {
      const event = new KeyboardEvent('keydown', {
        cancelable: true,
        key: 'Backspace',
      });
      editor.update(
        () => {
          editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
        },
        {discrete: true},
      );
      return event.defaultPrevented;
    };
    update(editor, () => $caretIn('note', 0));
    expect(keydown()).toBe(true);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getTextContent()).toBe('label');
      expect(selection.anchor.offset).toBe(5);
    });
    update(editor, () => $caretIn('only', 0));
    expect(keydown()).toBe(true);
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(n => [n.getType(), n.getTextContent()]),
      ),
    ).toEqual([
      ['list', 'keep'],
      ['paragraph', 'only'],
      ['list', 'label\nnote'],
    ]);
  });

  test('Backspace at the start of the body after a line break that ends the item text leaves the body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('a'), $createLineBreakNode(), $body($p('note'))),
          ),
        );
      $caretIn('note', 0);
    });
    $backspace(editor);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      // An element point on the item, after the line break, before the body.
      expect(selection.anchor.type).toBe('element');
      expect($isListItemNode(selection.anchor.getNode())).toBe(true);
      expect(selection.anchor.offset).toBe(2);
    });
    // A second Backspace deletes the line break, as at the end of any text.
    $backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a', ['listitem-body', ['paragraph', 'note']]]],
    ]);
  });

  test('Backspace in the first cell of a table that opens a body changes nothing, as the table does on its own', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      const cell = $getRoot()
        .getAllTextNodes()
        .find(n => n.getTextContent() === 'install')!;
      expect(cell).toBeDefined();
      const body = cell.getParentOrThrow().getLastChildOrThrow() as ElementNode;
      body.selectStart();
    });
    const before = rootShape(editor);
    $backspace(editor);
    expect(rootShape(editor)).toEqual(before);
  });

  test('Backspace at the start of the only paragraph of a body keeps its text there', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a'), $body($p('b')))),
        );
      $caretIn('b', 0);
    });
    $backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a', ['listitem-body', ['paragraph', 'b']]]],
    ]);
  });

  test('Backspace in an empty only paragraph of a body removes it, and the body with it', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('a'), $body($createParagraphNode())),
          ),
        );
      const body = $getRoot()
        .getAllTextNodes()[0]
        .getNextSibling() as ElementNode;
      body.selectStart();
    });
    $backspace(editor);
    expect(rootShape(editor)).toEqual([['list', ['listitem', 'a']]]);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getTextContent()).toBe('a');
      expect(selection.anchor.offset).toBe(1);
    });
  });

  test('Delete at the end of the item text moves the caret to the start of its body, and moves no text', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(
              $t('a'),
              $body($p('note'), $createTableNodeWithDimensions(1, 1, false)),
            ),
          ),
        );
      $caretIn('a', 1);
    });
    const before = rootShape(editor);
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false);
    expect(rootShape(editor)).toEqual(before);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.anchor.getNode().getTextContent()).toBe('note');
      expect(selection.anchor.offset).toBe(0);
    });
  });

  test('Delete at the end of the item text before a table moves the caret into its first cell', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 7);
    });
    const before = rootShape(editor);
    editor.dispatchCommand(DELETE_CHARACTER_COMMAND, false);
    expect(rootShape(editor)).toEqual(before);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      const node = selection.anchor.getNode();
      expect(
        $findMatchingParent(node, n => n.getType() === 'tablecell'),
      ).not.toBe(null);
    });
  });

  test('Backspace at the start of the item text: the item becomes a paragraph, and its blocks follow it', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 0);
    });
    $backspace(editor);
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      TABLE_1X1,
      ['list', ['listitem', 'run']],
    ]);
  });

  test('Tab and Shift+Tab move the item with its body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('first')),
            $item($t('install'), $body($p('note'))),
          ),
        );
      $caretIn('install', 2);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'first'],
        [
          'listitem',
          [
            'list',
            ['listitem', 'install', ['listitem-body', ['paragraph', 'note']]],
          ],
        ],
      ],
    ]);
    editor.dispatchCommand(OUTDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'first'],
        ['listitem', 'install', ['listitem-body', ['paragraph', 'note']]],
      ],
    ]);
  });

  test('Tab with the caret in the body indents the block it is in, as in any shadow root', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('first')),
            $item($t('install'), $body($p('note'))),
          ),
        );
      $caretIn('note', 2);
    });
    editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'first'],
        ['listitem', 'install', ['listitem-body', ['paragraph', 'note']]],
      ],
    ]);
    expect(
      editor.read(() =>
        $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent() === 'note')!
          .getParentOrThrow()
          .getIndent(),
      ),
    ).toBe(1);
  });

  test('removing the list: each item a paragraph, its blocks after it', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
      $removeList();
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      TABLE_1X1,
      ['paragraph', 'run'],
    ]);
  });

  test('turning the item into a heading: the heading takes its text, its blocks follow', () => {
    using editor = build();
    update(editor, () => {
      $installRun();
      $caretIn('install', 1);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      $setBlocksType(selection, () => $createHeadingNode('h2'));
    });
    expect(rootShape(editor)).toEqual([
      ['heading', 'install'],
      TABLE_1X1,
      ['list', ['listitem', 'run']],
    ]);
  });

  test('removing a list with the caret in a body paragraph leaves the list around it: the paragraph is in no list', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('install'), $body($p('note'))),
          ),
        );
      $caretIn('note', 2);
      $removeList();
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'install', ['listitem-body', ['paragraph', 'note']]],
      ],
    ]);
  });

  test('removing the list over a selection of the whole document removes a list whose item holds only a body', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $p('before'),
          $createListNode('bullet').append(
            $item($body($createHeadingNode('h2').append($t('Title')))),
          ),
          $p('after'),
        );
      $getRoot().select(0, $getRoot().getChildrenSize());
      $removeList();
    });
    expect(
      editor.read(() =>
        $getRoot()
          .getChildren()
          .map(n => n.getType()),
      ),
    ).toEqual(['paragraph', 'paragraph', 'heading', 'paragraph']);
  });

  test('removing a list with the caret in a list in a body removes that list only', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item(
              $t('install'),
              $body($createListNode('number').append($item($t('inner')))),
            ),
          ),
        );
      $caretIn('inner', 2);
      $removeList();
    });
    expect(rootShape(editor)).toEqual([
      [
        'list',
        ['listitem', 'install', ['listitem-body', ['paragraph', 'inner']]],
      ],
    ]);
  });

  test('removing the list over a range from the item text into its body removes the outer list, the caret staying in its block', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('install'), $body($p('note'))),
          ),
        );
      const [install, note] = $getRoot().getAllTextNodes();
      const selection = install.select(1, 1);
      selection.focus.set(note.getKey(), 2, 'text');
      $removeList();
    });
    expect(rootShape(editor)).toEqual([
      ['paragraph', 'install'],
      ['paragraph', 'note'],
    ]);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.focus.getNode().getTextContent()).toBe('note');
      expect(selection.focus.offset).toBe(2);
    });
  });

  test('a heading over a range that ends in the body: the range keeps its end', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append(
            $item($t('install'), $body($p('note'))),
          ),
        );
      const [install, note] = $getRoot().getAllTextNodes();
      const selection = install.select(1, 1);
      selection.focus.set(note.getKey(), 2, 'text');
      $setBlocksType(selection, () => $createHeadingNode('h2'));
    });
    expect(rootShape(editor)).toEqual([
      ['heading', 'install'],
      ['heading', 'note'],
    ]);
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'expected a range selection');
      expect(selection.focus.getNode().getTextContent()).toBe('note');
      expect(selection.focus.offset).toBe(2);
    });
  });

  test.each([false, true])(
    'pasting paragraphs into the text of an item with a body (structure %s): the first joins the text, the others go at the start of the body',
    structure => {
      using editor = build({structure});
      update(editor, () => {
        $installRun();
        $caretIn('install', 7);
        const selection = $getSelection();
        assert($isRangeSelection(selection), 'expected a range selection');
        selection.insertNodes([$p('X'), $p('Y')]);
      });
      expect(rootShape(editor)).toEqual([
        [
          'list',
          [
            'listitem',
            'installX',
            ['listitem-body', ['paragraph', 'Y'], TABLE_1X1],
          ],
          ['listitem', 'run'],
        ],
      ]);
    },
  );

  test('a body put straight into a list: its content goes into an item', () => {
    using editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('bullet').append($item($t('a')), $body($p('note'))),
        );
    });
    // The list's own normalization makes an item of it.
    expect(rootShape(editor)).toEqual([
      ['list', ['listitem', 'a'], ['listitem', 'note']],
    ]);
  });

  test('a check list item with a body keeps its checkbox and the body', () => {
    using editor = build({check: true});
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createListNode('check').append(
            $createListItemNode(true).append($t('done'), $body($p('note'))),
          ),
        );
    });
    editor.read(() => {
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      expect(item.getChecked()).toBe(true);
      expect($isListItemBodyNode(item.getLastChild())).toBe(true);
    });
  });
});

function importWith(editor: LexicalEditor, html: string): unknown[] {
  update(editor, () => {
    const dep = getExtensionDependencyFromEditor(editor, DOMImportExtension);
    const dom = new DOMParser().parseFromString(html, 'text/html');
    $getRoot()
      .clear()
      .append(...dep.output.$generateNodesFromDOM(dom));
  });
  return rootShape(editor);
}

describe('HTML import and export of a list item body', () => {
  test('<li><p>text</p></li> is still plain item text', () => {
    using editor = build();
    expect(importWith(editor, '<ul><li><p>text</p></li></ul>')).toEqual([
      ['list', ['listitem', 'text']],
    ]);
  });

  test('<li> with paragraphs only is still joined into the item text', () => {
    using editor = build();
    expect(importWith(editor, '<ul><li><p>a</p><p>b</p></li></ul>')).toEqual([
      ['list', ['listitem', 'a', 'linebreak', 'b']],
    ]);
  });

  test('<li><h2>Title</h2></li>: a sole leading block is still the item text', () => {
    using editor = build();
    expect(importWith(editor, '<ol><li><h2>Title</h2></li></ol>')).toEqual([
      ['list', ['listitem', 'Title']],
    ]);
  });

  test('<li>text<table>: the table goes into the body', () => {
    using editor = build();
    expect(
      importWith(
        editor,
        '<ol><li>install<table><tr><td>x</td></tr></table></li><li>run</li></ol>',
      ),
    ).toEqual([
      [
        'list',
        [
          'listitem',
          'install',
          [
            'listitem-body',
            ['table', ['tablerow', ['tablecell', ['paragraph', 'x']]]],
          ],
        ],
        ['listitem', 'run'],
      ],
    ]);
  });

  test('<li> with a paragraph, a heading and a paragraph: text, then the rest in the body', () => {
    using editor = build();
    expect(
      importWith(editor, '<ul><li><p>a</p><h2>b</h2><p>c</p>d</li></ul>'),
    ).toEqual([
      [
        'list',
        [
          'listitem',
          'a',
          [
            'listitem-body',
            ['heading', 'b'],
            ['paragraph', 'c'],
            ['paragraph', 'd'],
          ],
        ],
      ],
    ]);
  });

  test('<li> with a block and a nested list: the body, and the nested list in an item of its own', () => {
    using editor = build({structure: true});
    expect(
      importWith(editor, '<ul><li>a<h3>h</h3><ul><li>b</li></ul></li></ul>'),
    ).toEqual([
      [
        'list',
        ['listitem', 'a', ['listitem-body', ['heading', 'h']]],
        ['listitem', ['list', ['listitem', 'b']]],
      ],
    ]);
  });

  test('export unwraps the body: <li>text<table>…</table></li>', () => {
    using editor = build();
    update(editor, $installRun);
    const html = editor.read(() => $generateHtmlFromNodes(editor));
    expect(html).toMatch(/<li[^>]*><span[^>]*>install<\/span><table/);
    expect(html).not.toContain('<div');
    // Round trip: the import puts the table back in the item's body.
    using other = build();
    expect(importWith(other, html)).toEqual(rootShape(editor));
  });
});
