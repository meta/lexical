/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $getBlockId,
  BlockIdExtension,
  buildEditorFromExtensions,
} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  $generateNodesFromDOM,
  $generateNodesFromDOMViaExtension,
  domOverride,
  DOMRenderExtension,
} from '@lexical/html';
import {BlockIdHTMLExtension} from '@lexical/html/BlockIdHTMLExtension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListExtension,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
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
  ParagraphNode,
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

function buildEditor(
  override?: ExportOverride,
  listOverride?: (
    node: ListNode,
    $next: () => DOMExportOutput,
  ) => DOMExportOutput,
) {
  return buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: null,
      dependencies: [
        RichTextExtension,
        ListExtension,
        configExtension(DOMRenderExtension, {
          overrides: [
            ...(override === undefined
              ? []
              : [domOverride([ListItemNode], {$exportDOM: override})]),
            ...(listOverride === undefined
              ? []
              : [domOverride([ListNode], {$exportDOM: listOverride})]),
          ],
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

  // [a, (empty, styled list-style-type: none), wrapper(b), c]
  styledEmptyItemBeforeWrapper: () =>
    $createListNode('number').append(
      $item('a'),
      $createListItemNode().setStyle('list-style-type: none;'),
      $wrapper('b'),
      $item('c'),
    ),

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

  test('the same way in every export', () => {
    // Each export of a list places its items afresh.
    using editor = buildEditor();
    setList(editor, () =>
      $createListNode('number').append($wrapper('b'), $item('c')),
    );
    const html = exportHtml(editor);
    expect(html).toBe(
      '<ol>' +
        '<li value="1" style="list-style-type: none;">' +
        '<ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul></li>' +
        '<li value="1"><span style="white-space: pre-wrap;">c</span></li>' +
        '</ol>',
    );
    expect(exportHtml(editor)).toBe(html);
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

/** A ListNode subclass whose `exportDOM` builds its own output. */
class OwnOutputListNode extends ListNode {
  $config() {
    return this.config('own-output-list', {extends: ListNode});
  }
  exportDOM(editor: LexicalEditor): DOMExportOutput {
    return {element: super.exportDOM(editor).element};
  }
}

/** A node with a field that shares the placement method's name. */
class FieldNamedLikePlacementNode extends ParagraphNode {
  INTERNAL_createChildPlacement = 'not a method';
  $config() {
    return this.config('field-named-like-placement', {extends: ParagraphNode});
  }
}

describe('a node that is not a list', () => {
  test('with a field named like the placement method exports as usual', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        dependencies: [RichTextExtension],
        name: '[list-html-wrapper-placement-field]',
        nodes: [FieldNamedLikePlacementNode],
      }),
    );
    let html = '';
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $create(FieldNamedLikePlacementNode).append($createTextNode('a')),
          );
        html = $generateHtmlFromNodes(editor, null);
      },
      {discrete: true},
    );
    expect(html).toBe('<p><span style="white-space: pre-wrap;">a</span></p>');
  });
});

describe('a ListNode export override that returns its own output', () => {
  // The list places its items' DOM whatever its export returns.
  const $ownOutput = (_node: ListNode, $next: () => DOMExportOutput) => ({
    element: $next().element,
  });
  test.for(Object.keys(SHAPES) as (keyof typeof SHAPES)[])(
    '%s exports as without the override',
    shape => {
      using plain = buildEditor();
      setList(plain, SHAPES[shape]);
      using editor = buildEditor(undefined, $ownOutput);
      setList(editor, SHAPES[shape]);
      expect(exportHtml(editor)).toBe(exportHtml(plain));
    },
  );

  const ITEM_OVERRIDES: [string, () => ListNode, ExportOverride][] = [
    [
      'an item <li> that ends in a <br> of its own',
      SHAPES.wrapperAfterItem,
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
    ],
    [
      'an item exported as a <p> with text',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        if ($isWrapper(node)) {
          return $next();
        }
        const p = document.createElement('p');
        p.append(span('P'));
        return {element: p};
      },
    ],
    [
      'a wrapper <li> with content before its nested list',
      () => $createListNode('number').append($wrapper('b'), $wrapper('d')),
      (node, $next) => {
        const output = $next();
        if ($isWrapper(node) && isHTMLElement(output.element)) {
          output.element.prepend(span('X'));
        }
        return output;
      },
    ],
  ];
  test.for(ITEM_OVERRIDES)(
    'with %s exports as without the override',
    ([, $list, override]) => {
      using plain = buildEditor(override);
      setList(plain, $list);
      using editor = buildEditor(override, $ownOutput);
      setList(editor, $list);
      expect(exportHtml(editor)).toBe(exportHtml(plain));
    },
  );

  test('places a wrapper <li> an item override reuses in a later export', () => {
    const reused = new Map<string, HTMLElement>();
    const $reuse: ExportOverride = (node, $next) => {
      const output = $next();
      const {element} = output;
      if (!$isWrapper(node) || !isHTMLElement(element)) {
        return output;
      }
      const li = reused.get(node.getKey()) || element;
      reused.set(node.getKey(), li);
      li.replaceChildren(...element.childNodes);
      li.style.cssText = element.style.cssText;
      return {...output, element: li};
    };
    // The first export spreads the list's output, the later ones do not.
    let exports = 0;
    using plain = buildEditor();
    setList(plain, SHAPES.wrapperAfterItem);
    using editor = buildEditor($reuse, (node, $next) =>
      exports++ === 0 ? $next() : $ownOutput(node, $next),
    );
    setList(editor, SHAPES.wrapperAfterItem);
    for (let i = 0; i < 3; i++) {
      expect(exportHtml(editor)).toBe(exportHtml(plain));
    }
  });

  test('a subclass that builds its own output exports as a ListNode', () => {
    using plain = buildEditor();
    setList(plain, SHAPES.wrapperAfterItem);
    using editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        dependencies: [RichTextExtension, ListExtension],
        name: '[list-html-wrapper-placement-subclass]',
        nodes: [
          OwnOutputListNode,
          {
            replace: ListNode,
            with: (node: ListNode) =>
              new OwnOutputListNode(node.getListType(), node.getStart()),
            withKlass: OwnOutputListNode,
          },
        ],
      }),
    );
    setList(editor, SHAPES.wrapperAfterItem);
    editor.read(() => {
      assert(
        $getRoot().getFirstChild() instanceof OwnOutputListNode,
        'expected the replacement',
      );
    });
    expect(exportHtml(editor)).toBe(exportHtml(plain));
  });

  test('keeps a wrapper an item override exports as a <div> apart', () => {
    // Only a wrapper exported as an <li> joins the <li> before it.
    const $asDiv: ExportOverride = (node, $next) => {
      if (!$isWrapper(node)) {
        return $next();
      }
      const {after, element} = $next();
      const div = document.createElement('div');
      if (isHTMLElement(element)) {
        div.append(...element.childNodes);
      }
      return {after, element: div};
    };
    using editor = buildEditor($asDiv, $ownOutput);
    setList(editor, SHAPES.wrapperAfterItem);
    expect(exportHtml(editor)).toBe(
      '<ol>' +
        '<li value="1"><span style="white-space: pre-wrap;">a</span></li>' +
        '<div><ul><li value="1"><span style="white-space: pre-wrap;">b</span></li></ul></div>' +
        '<li value="2"><span style="white-space: pre-wrap;">c</span></li>' +
        '</ol>',
    );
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
      'a range from after the first wrapper to the text in the third',
      () =>
        $createListNode('number').append(
          $wrapper('b'),
          $wrapper('c'),
          $wrapper('d'),
        ),
      undefined,
      list =>
        $selectTo($itemAt(list, 0), 1, list.getAllTextNodes()[2], 1, 'text'),
      `<ol><li value="1" ${NONE}>${ul('c')}</li><li value="1" ${NONE}>${ul('d')}</li></ol>`,
    ],
    [
      'two wrappers an override exports empty, then a wrapper',
      () =>
        $createListNode('number').append(
          $wrapper('b'),
          $wrapper('c'),
          $wrapper('d'),
        ),
      (node, $next) =>
        $isWrapper(node) && node.getTextContent() !== 'd'
          ? {...$next(), $getChildNodes: () => []}
          : $next(),
      undefined,
      `<ol><li value="1" ${NONE}>${ul('d')}</li></ol>`,
    ],
    [
      'a wrapper with no after after a wrapper an override exports empty',
      () => $createListNode('number').append($wrapper('b'), $wrapper('c')),
      (node, $next) => {
        if (!$isWrapper(node)) {
          return $next();
        }
        return node.getTextContent() === 'b'
          ? {...$next(), $getChildNodes: () => []}
          : {element: $next().element};
      },
      undefined,
      `<ol><li value="1" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'a wrapper after a wrapper an override exports empty after an empty item',
      () =>
        $createListNode('number').append($item(), $wrapper('b'), $wrapper('c')),
      (node, $next) =>
        $isWrapper(node) && node.getTextContent() === 'b'
          ? {...$next(), $getChildNodes: () => []}
          : $next(),
      undefined,
      `<ol><li value="1"></li><li value="2" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'wrappers after an item after a wrapper an override exports empty',
      () =>
        $createListNode('number').append(
          $wrapper('b'),
          $item('a'),
          $wrapper('c'),
          $wrapper('d'),
        ),
      (node, $next) =>
        $isWrapper(node) && node.getTextContent() === 'b'
          ? {...$next(), $getChildNodes: () => []}
          : $next(),
      undefined,
      `<ol><li value="1" ${NONE}></li><li value="1">${text('a')}${ul('c')}${ul('d')}</li></ol>`,
    ],
    [
      'an item after an emptied wrapper, then a left out wrapper and a wrapper',
      () =>
        $createListNode('number').append(
          $wrapper('b'),
          $wrapper('c'),
          $item('a'),
          $wrapper('x'),
          $wrapper('d'),
        ),
      (node, $next) =>
        $isWrapper(node) && node.getTextContent() === 'b'
          ? {...$next(), $getChildNodes: () => []}
          : $next(),
      $nodeSelection(
        list => $itemAt(list, 0),
        list => $itemAt(list, 1),
        list => $itemAt(list, 2),
        list => $itemAt(list, 4),
      ),
      `<ol><li value="1" ${NONE}>${ul('c')}</li><li value="1">${text('a')}${ul('d')}</li></ol>`,
    ],
    [
      'a wrapper <li> with content and no after, then a wrapper, after an emptied wrapper',
      () =>
        $createListNode('number').append(
          $wrapper('b'),
          $wrapper('c'),
          $wrapper('d'),
        ),
      (node, $next) => {
        if (!$isWrapper(node)) {
          return $next();
        }
        const content = node.getTextContent();
        if (content === 'b') {
          return {...$next(), $getChildNodes: () => []};
        }
        if (content === 'c') {
          const {element} = $next();
          if (isHTMLElement(element)) {
            element.prepend(span('X'));
          }
          return {element};
        }
        return $next();
      },
      undefined,
      `<ol><li value="1" ${NONE}></li><li value="1" ${NONE}><span>X</span>${ul('c')}</li><li value="1" ${NONE}>${ul('d')}</li></ol>`,
    ],
    [
      'a wrapper after a wrapper exported as a <div> whose after makes it an <li>',
      () =>
        $createListNode('number').append(
          $item('a'),
          $wrapper('b'),
          $wrapper('c'),
        ),
      (node, $next) => {
        if (!$isWrapper(node) || node.getTextContent() !== 'b') {
          return $next();
        }
        return {
          after: generated => {
            const item = document.createElement('li');
            if (isHTMLElement(generated)) {
              item.append(...generated.childNodes);
            }
            return item;
          },
          element: document.createElement('div'),
        };
      },
      undefined,
      `<ol><li value="1">${text('a')}</li><li>${ul('b')}</li><li value="2" ${NONE}>${ul('c')}</li></ol>`,
    ],
    [
      'a wrapper <li> with data of its own and no after',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        const {element} = $next();
        if ($isWrapper(node) && isHTMLElement(element)) {
          // Not the last attribute, so every attribute is looked at.
          element.setAttribute('data-note', 'x');
          element.setAttribute('title', 'x');
        }
        return {element};
      },
      undefined,
      `<ol><li value="1">${text('a')}</li><li value="2" ${NONE} data-note="x" title="x">${ul('b')}</li><li value="2">${text('c')}</li></ol>`,
    ],
    [
      'a wrapper <li> with a data-lexical- attribute and no after',
      SHAPES.wrapperAfterItem,
      (node, $next) => {
        const {element} = $next();
        if ($isWrapper(node) && isHTMLElement(element)) {
          element.setAttribute('data-lexical-note', 'x');
        }
        return {element};
      },
      undefined,
      `<ol><li value="1">${text('a')}${ul('b')}</li><li value="2">${text('c')}</li></ol>`,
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

describe('block ids through an HTML round trip', () => {
  test('a wrapper an item override exports without its after keeps its id', () => {
    using editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        dependencies: [
          RichTextExtension,
          ListExtension,
          BlockIdExtension,
          BlockIdHTMLExtension,
          configExtension(DOMRenderExtension, {
            overrides: [
              domOverride([ListItemNode], {
                $exportDOM: (node, $next) =>
                  $isWrapper(node) ? {element: $next().element} : $next(),
              }),
            ],
          }),
        ],
        name: '[list-html-wrapper-placement-block-ids]',
      }),
    );
    setList(editor, SHAPES.wrapperAfterItem);
    // The items of the list and of the nested list.
    const $ids = () => {
      const list = $getRoot().getFirstChild();
      assert($isListNode(list), 'expected a list');
      return list
        .getChildren()
        .concat(
          list.getAllTextNodes().map(textNode => textNode.getParentOrThrow()),
        )
        .map(node => $getBlockId(node));
    };
    const ids = editor.read($ids);
    // Block ids come back through the extension importer.
    importHtml(
      editor,
      (_editor, dom) => $generateNodesFromDOMViaExtension(dom),
      exportHtml(editor),
    );
    expect(editor.read($ids)).toEqual(ids);
  });
});
