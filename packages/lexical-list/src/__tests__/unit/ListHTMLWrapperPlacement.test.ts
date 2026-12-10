/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  $generateNodesFromDOM,
  $generateNodesFromDOMViaExtension,
  domOverride,
  DOMRenderExtension,
} from '@lexical/html';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
  ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createLineBreakNode,
  $createNodeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  type BaseSelection,
  configExtension,
  defineExtension,
  type DOMExportOutput,
  type ElementNode,
  isHTMLElement,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {assert, describe, expect, test} from 'vitest';

// A ListItemNode whose only child is a ListNode (a "wrapper") holds a nested
// list. The HTML export puts a wrapper's nested list in the <li> of the item
// before it when that item has content (#7207, #8313); any other wrapper is a
// <li> of its own with no marker. Each export must import back as the same
// tree.

type ExportOverride = (
  node: ListItemNode,
  $next: () => DOMExportOutput,
) => DOMExportOutput;

function buildEditor(override?: ExportOverride) {
  return buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: null,
      dependencies: [
        RichTextExtension,
        ListExtension,
        configExtension(DOMRenderExtension, {
          overrides:
            override === undefined
              ? []
              : [domOverride([ListItemNode], {$exportDOM: override})],
        }),
      ],
      name: '[list-html-wrapper-placement]',
    }),
  );
}

const $item = (text?: string) =>
  text === undefined
    ? $createListItemNode()
    : $createListItemNode().append($createTextNode(text));
const $wrapper = (text: string) =>
  $createListItemNode().append($createListNode('bullet').append($item(text)));
const $itemWithLineBreak = (text: string) =>
  $createListItemNode().append($createTextNode(text), $createLineBreakNode());

/** The tree under a node, e.g. `number[1("a"),2(),2(bullet[1("b")])]`. */
function $describe(node: LexicalNode): string {
  if ($isListNode(node)) {
    return `${node.getListType()}[${node.getChildren().map($describe).join(',')}]`;
  }
  if ($isListItemNode(node)) {
    return `${node.getValue()}(${node.getChildren().map($describe).join(',')})`;
  }
  if ($isLineBreakNode(node)) {
    return 'BR';
  }
  if ($isTextNode(node)) {
    return JSON.stringify(node.getTextContent());
  }
  return $isElementNode(node)
    ? `${node.getType()}[${node.getChildren().map($describe).join(',')}]`
    : node.getType();
}

function describeRoot(editor: LexicalEditor): string {
  return editor.read(() => $getRoot().getChildren().map($describe).join(' '));
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body>${html}</body></html>`,
    'text/html',
  );
}

const IMPORTERS = [
  [
    '$generateNodesFromDOM',
    (editor: LexicalEditor, dom: Document) =>
      $generateNodesFromDOM(editor, dom),
  ],
  [
    '$generateNodesFromDOMViaExtension',
    (_editor: LexicalEditor, dom: Document) =>
      $generateNodesFromDOMViaExtension(dom),
  ],
] as const;
type Importer = (typeof IMPORTERS)[number][1];

/** Replaces the document with what `html` imports as. */
function importHtml(
  editor: LexicalEditor,
  $import: Importer,
  html: string,
): void {
  editor.update(
    () => {
      const nodes = $import(editor, parse(html));
      $getRoot()
        .clear()
        .append(...nodes);
    },
    {discrete: true},
  );
}

function setList(editor: LexicalEditor, $list: () => ListNode): void {
  editor.update(() => $getRoot().clear().append($list()), {discrete: true});
}

const $isWrapper = (node: ListItemNode) => $isListNode(node.getFirstChild());

const span = (text: string) => {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
};

const $nodeSelection =
  (...$nodes: ((list: ListNode) => LexicalNode)[]) =>
  (list: ListNode) => {
    const selection = $createNodeSelection();
    for (const $node of $nodes) {
      selection.add($node(list).getKey());
    }
    return selection;
  };

/** Selects from `anchorOffset` in `anchor` to a point in `node`. */
const $selectTo = (
  anchor: ElementNode | TextNode,
  anchorOffset: number,
  node: LexicalNode,
  offset: number,
  type: 'element' | 'text',
) => {
  anchor
    .select(anchorOffset, anchorOffset)
    .focus.set(node.getKey(), offset, type);
  const selection = $getSelection();
  assert(selection !== null, 'expected a selection');
  return selection;
};

function exportHtml(
  editor: LexicalEditor,
  $selection: (list: ListNode) => BaseSelection | null = () => null,
): string {
  // An update, so that a $selection can select nodes the way a user does.
  let html = '';
  editor.update(
    () => {
      const list = $getRoot().getFirstChild();
      assert($isListNode(list), 'expected a list');
      html = $generateHtmlFromNodes(editor, $selection(list));
    },
    {discrete: true},
  );
  return html;
}

const SHAPES = {
  // [(empty), wrapper(b), c]
  emptyFirstItemBeforeWrapper: () =>
    $createListNode('number').append($item(), $wrapper('b'), $item('c')),
  // [a, (empty), wrapper(b), c]
  emptyItemBeforeWrapper: () =>
    $createListNode('number').append(
      $item('a'),
      $item(),
      $wrapper('b'),
      $item('c'),
    ),
  // [a + LineBreakNode, wrapper(b)]
  lineBreakBeforeWrapper: () =>
    $createListNode('bullet').append($itemWithLineBreak('a'), $wrapper('b')),

  // [a, wrapper(b), (empty), wrapper(d)]
  wrapperAfterEmptyItemAfterWrapper: () =>
    $createListNode('number').append(
      $item('a'),
      $wrapper('b'),
      $item(),
      $wrapper('d'),
    ),

  // [a, wrapper(b), c]
  wrapperAfterItem: () =>
    $createListNode('number').append($item('a'), $wrapper('b'), $item('c')),

  // [a, wrapper(b), c, wrapper(d)]
  wrapperAfterItemTwice: () =>
    $createListNode('number').append(
      $item('a'),
      $wrapper('b'),
      $item('c'),
      $wrapper('d'),
    ),
};

const IMPORT_ROUND_TRIPS = IMPORTERS.flatMap(([name, $import]) =>
  Object.keys(SHAPES).map(shape => [shape, name, $import] as const),
);

describe('a list survives an HTML round trip', () => {
  test.for(IMPORT_ROUND_TRIPS)('%s via %s', ([shape, , $import]) => {
    using editor = buildEditor();
    const $list = SHAPES[shape as keyof typeof SHAPES];
    setList(editor, $list);
    const tree = describeRoot(editor);
    // Again and again, so a line that each round trip adds would show.
    for (let i = 0; i < 3; i++) {
      importHtml(editor, $import, exportHtml(editor));
      expect(describeRoot(editor)).toBe(tree);
    }
  });
});

describe('where a wrapper goes in the exported HTML', () => {
  test('into the <li> of the item before it, when that item has content', () => {
    // #8313: the nested list sits in the numbered <li>.
    using editor = buildEditor();
    setList(editor, SHAPES.wrapperAfterItem);
    expect(exportHtml(editor)).toBe(
      '<ol>' +
        '<li value="1"><span style="white-space: pre-wrap;">a</span>' +
        '<ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul></li>' +
        '<li value="2"><span style="white-space: pre-wrap;">c</span></li>' +
        '</ol>',
    );
  });

  test('into a <li> of its own with no marker, after an empty item', () => {
    // Put into the empty item's <li>, it would import back without the
    // empty item.
    using editor = buildEditor();
    setList(editor, SHAPES.emptyItemBeforeWrapper);
    expect(exportHtml(editor)).toBe(
      '<ol>' +
        '<li value="1"><span style="white-space: pre-wrap;">a</span></li>' +
        '<li value="2"></li>' +
        '<li value="3" style="list-style-type: none;">' +
        '<ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul></li>' +
        '<li value="3"><span style="white-space: pre-wrap;">c</span></li>' +
        '</ol>',
    );
  });

  test('after a line break, below the line the terminator ends', () => {
    using editor = buildEditor();
    setList(editor, SHAPES.lineBreakBeforeWrapper);
    expect(exportHtml(editor)).toBe(
      '<ul>' +
        '<li value="1"><span style="white-space: pre-wrap;">a</span>' +
        '<br><br data-lexical-managed-linebreak="true">' +
        '<ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul></li>' +
        '</ul>',
    );
  });
});

describe('a <br> before a nested list in an <li> imports', () => {
  const LINE_BREAKS = IMPORTERS.flatMap(([name, $import]) =>
    [
      // The terminator of a trailing line break: dropped.
      ['a<br><br><ul><li>b</li></ul>', 'bullet[1("a",BR),2(bullet[1("b")])]'],
      // A single <br> before a nested list: kept, as it always was.
      ['a<br><ul><li>b</li></ul>', 'bullet[1("a",BR),2(bullet[1("b")])]'],
      // Something besides nested lists follows, even whitespace: both kept.
      [
        'a<br><br><ul><li>b</li></ul> ',
        'bullet[1("a",BR,BR),2(bullet[1("b")])]',
      ],
      // The same before a nested <ol>.
      ['a<br><br><ol><li>b</li></ol>', 'bullet[1("a",BR),2(number[1("b")])]'],
      // The export writes the text of an item in a <span>.
      [
        '<span>a</span><br><ul><li>b</li></ul>',
        'bullet[1("a",BR),2(bullet[1("b")])]',
      ],
      [
        '<b>a</b><br><br><ul><li>b</li></ul>',
        'bullet[1("a",BR),2(bullet[1("b")])]',
      ],
    ].map(([li, tree]) => [li, name, $import, tree] as const),
  );
  test.for([
    ...LINE_BREAKS,
    // An element follows the nested list, so no <br> is a terminator. The
    // extension importer keeps both <br>. $generateNodesFromDOM produces three
    // LineBreakNodes, the same as on origin/main.
    [
      'a<br><br><ul><li>b</li></ul><b>x</b>',
      '$generateNodesFromDOM',
      IMPORTERS[0][1],
      'bullet[1("a",BR,BR,BR,"x"),2(bullet[1("b")])]',
    ] as const,
    [
      'a<br><br><ul><li>b</li></ul><b>x</b>',
      '$generateNodesFromDOMViaExtension',
      IMPORTERS[1][1],
      'bullet[1("a",BR,BR,"x"),2(bullet[1("b")])]',
    ] as const,
  ])('<li>%s</li> via %s', ([li, , $import, tree]) => {
    using editor = buildEditor();
    importHtml(editor, $import, `<ul><li>${li}</li></ul>`);
    expect(describeRoot(editor)).toBe(tree);
  });
});

describe('a selection exports only what it selects', () => {
  const $wrapperOf = (list: ListNode) => list.getChildAtIndex(1)!;
  const $rangeToWrapper = (offset: number) => (list: ListNode) =>
    $selectTo(
      list.getAllTextNodes()[0],
      0,
      $wrapperOf(list),
      offset,
      'element',
    );
  const SELECTIONS = [
    [
      'a NodeSelection of the item before a wrapper',
      $nodeSelection(list => list.getFirstChildOrThrow()),
      'number[1("a")]',
    ],
    [
      'a NodeSelection of the item before a wrapper and the text in it',
      $nodeSelection(
        list => list.getFirstChildOrThrow(),
        list => list.getAllTextNodes()[1],
      ),
      // The text alone, as the export of a selected TextNode always is.
      'number[1("a"),2("b")]',
    ],
    [
      'a range that ends at the start of a wrapper',
      $rangeToWrapper(0),
      'number[1("a")]',
    ],
    [
      'a range that ends at the end of a wrapper',
      $rangeToWrapper(1),
      'number[1("a"),2(bullet[1("b")])]',
    ],
  ] as const;
  test.for(SELECTIONS)('%s', ([, $selection, tree]) => {
    using editor = buildEditor();
    setList(editor, SHAPES.wrapperAfterItem);
    const html = exportHtml(editor, $selection);
    for (const [, $import] of IMPORTERS) {
      importHtml(editor, $import, html);
      expect(describeRoot(editor)).toBe(tree);
    }
  });
});

describe('an export override keeps the items apart', () => {
  const OVERRIDES: [string, () => ListNode, ExportOverride, string][] = [
    [
      'an item exported as a <p>',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        if ($isWrapper(node)) {
          return $next();
        }
        return {element: document.createElement('p')};
      },
      'number[1("a"),2(bullet[1("b")]),2("c")]',
    ],
    [
      'a wrapper exported as text',
      SHAPES.wrapperAfterItem,
      (node, $next) =>
        $isWrapper(node) ? {element: document.createTextNode('X')} : $next(),
      'number[1("a"),2("X"),3("c")]',
    ],
    [
      'a wrapper <li> with content before its nested list and no after',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        const {element} = $next();
        if ($isWrapper(node) && isHTMLElement(element)) {
          element.prepend(span('X'));
        }
        return {element};
      },
      'number[1("a"),2("X"),3(bullet[1("b")]),3("c")]',
    ],
    [
      'a wrapper <li> with content after its nested list and no after',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        const {element} = $next();
        if (!$isWrapper(node) || !isHTMLElement(element)) {
          return {element};
        }
        return {
          append: child => element.append(child, span('X')),
          element,
        };
      },
      'number[1("a"),2("X"),3(bullet[1("b")]),3("c")]',
    ],
    [
      'a wrapper <li> with an empty element and no after',
      SHAPES.lineBreakBeforeWrapper,
      (node, $next) => {
        const {element} = $next();
        if ($isWrapper(node) && isHTMLElement(element)) {
          element.prepend(document.createElement('span'));
        }
        return {element};
      },
      'bullet[1("a",BR),2(bullet[1("b")])]',
    ],
  ];
  test.for(OVERRIDES)('%s', ([, $list, override, tree]) => {
    using editor = buildEditor(override);
    setList(editor, $list);
    const html = exportHtml(editor);
    for (const [, $import] of IMPORTERS) {
      importHtml(editor, $import, html);
      expect(describeRoot(editor)).toBe(tree);
    }
  });
});

describe('a <br> before a nested list outside an <li> imports', () => {
  test.for(IMPORTERS)(
    '<div>a<br><br><ul>…</ul></div> via %s',
    ([, $import]) => {
      using editor = buildEditor();
      importHtml(editor, $import, '<div>a<br><br><ul><li>b</li></ul></div>');
      expect(describeRoot(editor)).toBe('paragraph["a",BR,BR] bullet[1("b")]');
    },
  );
});

describe('the exported HTML of a list with wrappers', () => {
  const $isItemWithText = (node: ListItemNode, text: string) =>
    !$isWrapper(node) && node.getTextContent() === text;
  const li = (...nodes: Node[]) => {
    const element = document.createElement('li');
    element.append(...nodes);
    return element;
  };
  const tag = (name: string, ...nodes: Node[]) => {
    const element = document.createElement(name);
    element.append(...nodes);
    return element;
  };
  /** An item whose `<li>` the override builds, with no children of its own. */
  const exportItemAs =
    (text: string, $element: () => HTMLElement): ExportOverride =>
    (node, $next) =>
      $isItemWithText(node, text)
        ? {$getChildNodes: () => [], element: $element()}
        : $next();
  /** Drops the `after` of the output and lets `$prepend` change the element. */
  const dropAfter =
    (
      $prepend: (element: HTMLElement, node: ListItemNode) => void,
    ): ExportOverride =>
    (node, $next) => {
      const {element} = $next();
      if ($isWrapper(node) && isHTMLElement(element)) {
        $prepend(element, node);
      }
      return {element};
    };
  const $itemAt = (list: ListNode, index: number) => {
    const node = list.getChildAtIndex(index);
    assert($isListItemNode(node), 'expected a list item');
    return node;
  };
  const $childOf = (index: number) => (list: ListNode) =>
    list.getChildAtIndex(index)!;
  const PRE = 'style="white-space: pre-wrap;"';
  const text = (value: string) => `<span ${PRE}>${value}</span>`;
  const NONE = 'style="list-style-type: none;"';
  const ul = (value: string) => `<ul><li value="1">${text(value)}</li></ul>`;

  type Case = [
    name: string,
    $list: () => ListNode,
    override: ExportOverride | undefined,
    $select: ((list: ListNode) => BaseSelection) | undefined,
    html: string,
  ];
  const CASES: Case[] = [
    [
      'a wrapper after another wrapper after an item goes in the <li> of the item',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      undefined,
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}${ul('c')}</li></ol>`,
    ],
    [
      'a NodeSelection of an item and the second wrapper after it',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      undefined,
      $nodeSelection($childOf(0), $childOf(2)),
      `<ol><li value="1">${text('a')}${ul('c')}</li></ol>`,
    ],
    [
      'two wrappers with no item before them are two <li> of their own',
      () => $createListNode('number').append($wrapper('b'), $wrapper('c')),
      undefined,
      undefined,
      `<ol><li value="1" ${NONE}>${ul('b')}</li><li value="1" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'an item that is only a <br> before a wrapper',
      () =>
        $createListNode('number').append(
          $createListItemNode().append($createLineBreakNode()),
          $wrapper('b'),
        ),
      undefined,
      undefined,
      `<ol><li value="1"><br><br data-lexical-managed-linebreak="true">${ul('b')}</li></ol>`,
    ],
    [
      'a wrapper after an item and a wrapper, each with an item after it',
      SHAPES.wrapperAfterItemTwice,
      undefined,
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}</li><li value="2">${text('c')}${ul('d')}</li></ol>`,
    ],
    [
      'a wrapper after an empty item after a wrapper',
      SHAPES.wrapperAfterEmptyItemAfterWrapper,
      undefined,
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}</li><li value="2"></li><li value="3" ${NONE}>${ul('d')}</li></ol>`,
    ],
    [
      'a range from an empty item to the start of the wrapper after it',
      () => $createListNode('number').append($item(), $wrapper('b')),
      undefined,
      list =>
        $selectTo($itemAt(list, 0), 0, list.getChildAtIndex(1)!, 0, 'element'),
      '<ol><li value="1"></li></ol>',
    ],
    [
      'a range from a to the start of the wrapper after an empty item',
      () =>
        $createListNode('number').append($item('a'), $item(), $wrapper('b')),
      undefined,
      list =>
        $selectTo(
          list.getAllTextNodes()[0],
          0,
          list.getChildAtIndex(2)!,
          0,
          'element',
        ),
      `<ol><li value="1">${text('a')}</li><li value="2"></li></ol>`,
    ],
    [
      'a range from after the first wrapper to the text in the second',
      () => $createListNode('number').append($wrapper('b'), $wrapper('c')),
      undefined,
      list =>
        $selectTo($itemAt(list, 0), 1, list.getAllTextNodes()[1], 1, 'text'),
      `<ol><li value="1" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'a range to the start of a wrapper after an item exported as a <p>',
      SHAPES.wrapperAfterItem,
      (node, $next) =>
        $isWrapper(node) ? $next() : {element: document.createElement('p')},
      list =>
        $selectTo(
          list.getAllTextNodes()[0],
          0,
          list.getChildAtIndex(1)!,
          0,
          'element',
        ),
      `<ol><p>${text('a')}</p><li value="2" ${NONE}></li></ol>`,
    ],
    [
      'an item that exports no element before a wrapper',
      () =>
        $createListNode('number').append($item('a'), $item('X'), $wrapper('b')),
      (node, $next) => ($isItemWithText(node, 'X') ? {element: null} : $next()),
      undefined,
      `<ol><li value="1">${text('a')}</li><li value="3" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose after replaces its <li>',
      SHAPES.wrapperAfterItem,
      (node, $next) =>
        $isWrapper(node)
          ? $next()
          : {
              ...$next(),
              after: element =>
                isHTMLElement(element)
                  ? li(...Array.from(element.childNodes))
                  : element,
            },
      undefined,
      `<ol><li>${text('a')}<ul><li>${text('b')}</li></ul></li><li>${text('c')}</li></ol>`,
    ],
    [
      'a wrapper whose after replaces its <li>',
      SHAPES.wrapperAfterItem,
      (node, $next) =>
        $isWrapper(node)
          ? {
              ...$next(),
              after: element =>
                isHTMLElement(element)
                  ? li(...Array.from(element.childNodes))
                  : element,
            }
          : $next(),
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}</li><li value="2">${text('c')}</li></ol>`,
    ],
    [
      'a wrapper exported as a <div>',
      SHAPES.wrapperAfterItem,
      (node, $next) =>
        $isWrapper(node) ? {element: document.createElement('div')} : $next(),
      undefined,
      `<ol><li value="1">${text('a')}</li><div>${ul('b')}</div><li value="2">${text('c')}</li></ol>`,
    ],
    [
      'a wrapper with no after and nothing added',
      SHAPES.wrapperAfterItem,
      dropAfter(() => {}),
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}</li><li value="2">${text('c')}</li></ol>`,
    ],
    [
      'a wrapper with no after and nothing added, then a second wrapper',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      dropAfter(() => {}),
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}${ul('c')}</li></ol>`,
    ],
    [
      'a numbered wrapper with no after and nothing added',
      () =>
        $createListNode('number').append(
          $item('a'),
          $createListItemNode().append(
            $createListNode('number').append($item('b')),
          ),
          $item('c'),
        ),
      dropAfter(() => {}),
      undefined,
      `<ol><li value="1">${text('a')}<ol><li value="1">${text('b')}</li></ol></li><li value="2">${text('c')}</li></ol>`,
    ],
    [
      'a wrapper with no after and a <span> before the nested list, then a second wrapper',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      dropAfter((element, node) => {
        if (node.getTextContent() === 'b') {
          element.prepend(span('X'));
        }
      }),
      undefined,
      `<ol><li value="1">${text('a')}</li><li value="2" ${NONE}><span>X</span>${ul('b')}${ul('c')}</li></ol>`,
    ],
    [
      'a wrapper with no after and an empty <span> before the nested list, then a second wrapper',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      dropAfter((element, node) => {
        if (node.getTextContent() === 'b') {
          element.prepend(document.createElement('span'));
        }
      }),
      undefined,
      `<ol><li value="1">${text('a')}</li><li value="2" ${NONE}><span></span>${ul('b')}</li><li value="2" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'a wrapper with no after and a <span> before the nested list, after an empty item',
      () =>
        $createListNode('number').append($item(), $wrapper('b'), $wrapper('c')),
      dropAfter((element, node) => {
        if (node.getTextContent() === 'b') {
          element.prepend(span('X'));
        }
      }),
      undefined,
      `<ol><li value="1"></li><li value="2" ${NONE}><span>X</span>${ul('b')}</li><li value="2" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'an item whose <li> holds only a <span> with an <img>',
      () => $createListNode('number').append($item('X'), $wrapper('b')),
      exportItemAs('X', () => li(tag('span', document.createElement('img')))),
      undefined,
      `<ol><li><span><img></span>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds only a whitespace text',
      () =>
        $createListNode('number').append($item('a'), $item('X'), $wrapper('b')),
      exportItemAs('X', () => li(document.createTextNode(' '))),
      undefined,
      `<ol><li value="1">${text('a')}</li><li> </li><li value="3" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds only a text',
      () =>
        $createListNode('number').append($item('a'), $item('X'), $wrapper('b')),
      exportItemAs('X', () => li(document.createTextNode('Y'))),
      undefined,
      `<ol><li value="1">${text('a')}</li><li>Y${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds only an empty <span>',
      () =>
        $createListNode('number').append($item('a'), $item('X'), $wrapper('b')),
      exportItemAs('X', () => li(document.createElement('span'))),
      undefined,
      `<ol><li value="1">${text('a')}</li><li><span></span></li><li value="3" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds a <ul> and then a text',
      () => $createListNode('number').append($item('X'), $wrapper('b')),
      exportItemAs('X', () =>
        li(
          tag('ul', li(document.createTextNode('u'))),
          document.createTextNode('Y'),
        ),
      ),
      undefined,
      `<ol><li><ul><li>u</li></ul>Y</li><li value="2" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds an <ol> and then a text',
      () => $createListNode('number').append($item('X'), $wrapper('b')),
      exportItemAs('X', () =>
        li(
          tag('ol', li(document.createTextNode('u'))),
          document.createTextNode('Y'),
        ),
      ),
      undefined,
      `<ol><li><ol><li>u</li></ol>Y</li><li value="2" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> holds an <li>, a <div> and a text',
      () => $createListNode('number').append($item('X'), $wrapper('b')),
      exportItemAs('X', () =>
        li(
          document.createElement('li'),
          document.createElement('div'),
          document.createTextNode('Y'),
        ),
      ),
      undefined,
      `<ol><li><li></li><div></div>Y</li><li value="2" ${NONE}>${ul('b')}</li></ol>`,
    ],
    [
      'an item whose <li> ends in a <br> of its own',
      () => $createListNode('number').append($item('a'), $wrapper('b')),
      (node, $next) => {
        const output = $next();
        const {element} = output;
        if ($isWrapper(node) || !isHTMLElement(element)) {
          return output;
        }
        return {
          ...output,
          append: fragment =>
            element.append(fragment, document.createElement('br')),
        };
      },
      undefined,
      `<ol><li value="1">${text('a')}<br><br data-lexical-managed-linebreak="true"><ul><li value="1">${text('b')}<br></li></ul></li></ol>`,
    ],
  ];

  test.for(CASES)('%s', ([, $list, override, $select, html]) => {
    using editor = buildEditor(override);
    setList(editor, $list);
    expect(exportHtml(editor, $select)).toBe(html);
  });
});
