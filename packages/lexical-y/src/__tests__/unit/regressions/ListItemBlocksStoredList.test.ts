/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// List items that hold blocks (D149) in a list stored as a node of its own,
// not as lines of what holds it: a list in a shadow-root quote (a line class),
// or in another container that declares inline content, and a list of a class
// that is not stored as a group. Its container is the group, so its items'
// markers carry no group, and a reader once took every block of an item for
// an item of the list.

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {$createLinkNode} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  BlockListItemNode,
  ListItemBlocksExtension,
  ListItemNode,
  ListNode,
  registerList,
  type SerializedListItemNode,
  type SerializedListNode,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteNode,
  RichTextExtension,
} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableNode,
  TableCellNode,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import * as Y from '@y/y';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  configExtension,
  defineExtension,
  ElementNode,
  type LexicalNode,
} from 'lexical';
import {afterEach, describe, expect, onTestFinished, test, vi} from 'vitest';

import {createYDoc, describeStorage, YCollabExtension} from '../../..';
import {editYState, readYState, seedYState} from '../../../headless';
import {Reader} from '../../../internal/Read';
import {
  $createBoxNode,
  $describeNode,
  expectConverged,
  flush,
  freshReader,
  type NodeEntry,
  NODES,
  type Peer,
  setup,
} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {$textOf, countLocalWrites, storedJSON} from '../../utils/listItemOps';

const IDS: [number, number][] = [
  [1, 2],
  [2, 1],
];

/** A shadow root whose class declares inline content. */
class InlineShadowNode extends ElementNode {
  $config() {
    return this.config('test_inline_shadow', {
      children: 'inline',
      extends: ElementNode,
    });
  }
  isShadowRoot(): boolean {
    return true;
  }
}
/** A container that declares inline content and lists. */
class InlineAndListsNode extends ElementNode {
  $config() {
    return this.config('test_inline_and_lists', {
      children: ['inline', ListNode],
      extends: ElementNode,
    });
  }
}
/** A list whose class writes its own JSON: not stored as a group. */
class OwnJSONListNode extends ListNode {
  __color = 'red';
  $config() {
    return this.config('test_own_json_list', {extends: ListNode});
  }
  exportJSON(): SerializedListNode {
    return {...super.exportJSON(), color: this.__color} as SerializedListNode;
  }
}
const OWN_NODES = [InlineShadowNode, InlineAndListsNode, OwnJSONListNode];

const $p = (s: string) => $createParagraphNode().append($createTextNode(s));
const $table = (s: string) =>
  $createTableNode().append(
    $createTableRowNode().append($createTableCellNode().append($p(s))),
  );
const $li = (s: string, ...blocks: LexicalNode[]) =>
  $createListItemNode().splice(0, 0, [$p(s), ...blocks]);
const $list = (...items: ListItemNode[]) =>
  $createListNode('bullet').append(...items);
/** An item that only nests `list`. */
const $nests = (list: ListNode) => $createListItemNode().append(list);
const $quote = (...blocks: LexicalNode[]) =>
  $createQuoteNode({shadowRoot: true}).append(...blocks);
const $filled = (list: ListNode) =>
  list.append(
    $li(
      'one',
      $p('two'),
      $createHeadingNode('h2').append($createTextNode('three')),
      $table('four'),
    ),
    $li('five'),
  );

const FILLED =
  '(listitem(paragraph("one") paragraph("two") heading[h2]("three") table(tablerow(tablecell(paragraph("four"))))) listitem(paragraph("five")))';

const SHAPES: [string, () => LexicalNode, string][] = [
  [
    'a shadow-root quote',
    () => $quote($p('q'), $filled($list())),
    `quote(paragraph("q") list[bullet]${FILLED})`,
  ],
  [
    'a shadow root that declares inline content',
    () => $create(InlineShadowNode).append($filled($list())),
    `test_inline_shadow(list[bullet]${FILLED})`,
  ],
  [
    'a container of inline content and lists',
    () =>
      $create(InlineAndListsNode).append(
        $createTextNode('t'),
        $filled($list()),
      ),
    `test_inline_and_lists("t" list[bullet]${FILLED})`,
  ],
  [
    'a list whose class is not stored as a group',
    () => $filled($create(OwnJSONListNode)),
    `test_own_json_list[number]${FILLED}`,
  ],
  [
    'a nested list in a shadow-root quote',
    () => $quote($list($li('a', $p('b')), $nests($filled($list())))),
    `quote(list[bullet](listitem(paragraph("a") paragraph("b")) listitem(list[bullet]${FILLED})))`,
  ],
  [
    'a shadow-root quote in a list item',
    () => $list($li('a', $quote($filled($list())))),
    `list[bullet](listitem(paragraph("a") quote(list[bullet]${FILLED})))`,
  ],
];

const $describeRoot = () =>
  $getRoot().getChildren().map($describeNode).join(' / ');

/** An app's editor with ListItemBlocksExtension, bound to a document. */
function appEditor(state: Uint8Array | null = null) {
  const doc = createYDoc(state);
  const warnings: string[] = [];
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        ListItemBlocksExtension,
        configExtension(YCollabExtension, {
          doc,
          onYStatus: null,
          schemaVersion: 1,
          selfCheck: true,
        }),
      ],
      name: 'app',
      nodes: () => [TableNode, TableRowNode, TableCellNode, ...OWN_NODES],
      onError: e => {
        throw e;
      },
      onWarn: e => {
        if (!e.message.includes('stored as a nested node')) {
          warnings.push(e.message);
        }
      },
    }),
  );
  onTestFinished(() => editor.dispose());
  const {binding} = getExtensionDependencyFromEditor(
    editor,
    YCollabExtension,
  ).output;
  return {
    binding,
    describe: () => editor.getEditorState().read($describeRoot),
    doc,
    editor,
    warnings,
  };
}

describe('an editor with ListItemBlocksExtension', () => {
  test.each(SHAPES)(
    '%s: its author, a reader and a server show the same items',
    async (_name, $block, expected) => {
      const a = appEditor();
      a.binding.initialize();
      a.editor.update(() => void $getRoot().clear().append($block()), {
        discrete: true,
      });
      await flush();
      expect(a.describe()).toBe(expected);

      const reader = appEditor(Y.encodeStateAsUpdate(a.doc));
      await flush();
      expect(reader.describe()).toBe(expected);

      const config = {
        extensions: [
          RichTextExtension,
          ListItemBlocksExtension,
          defineExtension({
            name: 'nodes',
            nodes: () => [TableNode, TableRowNode, TableCellNode, ...OWN_NODES],
          }),
        ],
        onWarn: null,
        schemaVersion: 1,
      };
      const seed = seedYState(
        config,
        () => void $getRoot().clear().append($block()),
      );
      expect(readYState(seed, config, $describeRoot)).toBe(expected);
      const edited = editYState(
        seed,
        config,
        () => {
          const text = $textOf('two');
          text.spliceText(text.getTextContentSize(), 0, '!');
        },
        {writer: null},
      );
      expect(readYState(edited.state, config, $describeRoot)).toBe(
        expected.replace('"two"', '"two!"'),
      );
      expect([...a.warnings, ...reader.warnings]).toEqual([]);
    },
  );
});

const $itemOf = (s: string): ListItemNode => {
  for (let n: LexicalNode | null = $textOf(s); n !== null; n = n.getParent()) {
    if ($isListItemNode(n)) {
      return n;
    }
  }
  throw new Error('no item ' + s);
};
const $type = (s: string, text = '!') => {
  const node = $textOf(s);
  node.spliceText(node.getTextContentSize(), 0, text);
};
const room = (
  ids: number[],
  $init: () => LexicalNode,
  nodes: readonly NodeEntry[] = BLOCK_ITEM_NODES,
) => setup(() => void $getRoot().append($init()), {ids, nodes});
/** Without block ids, which are random, in any mode: to compare what is stored. */
const plainRoom = (
  ids: number[],
  $init: () => LexicalNode,
  nodes: readonly NodeEntry[] = BLOCK_ITEM_NODES,
) =>
  setup(() => void $getRoot().append($init()), {
    ids,
    nodes,
    withBlockIds: false,
  });
const li = (...s: string[]) =>
  `listitem(${s.map(x => (x.includes('(') ? x : `paragraph(${JSON.stringify(x)})`)).join(' ')})`;
const EMPTY = 'paragraph()';
const table = (s: string) =>
  `table(tablerow(tablecell(paragraph(${JSON.stringify(s)}))))`;
const quote = (...items: string[]) => `quote(list[bullet](${items.join(' ')}))`;

// The harness turns the self-check on, which reads a container that shows
// something else again, and so repairs what these tests look for. It is off
// by default in an app.
const selfCheck = (on: boolean) =>
  vi.stubEnv('LEXICAL_Y_BENCH', on ? undefined : '1');
afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(IDS)('a list in a shadow-root quote (ids %o)', (...ids) => {
  test("a collaborator's edits leave the items as their author made them", async () => {
    const t = await room(ids, () =>
      $quote($list($li('one', $p('two'), $p('three')), $li('four'))),
    );
    t.b.update(() => $type('three'));
    t.a.update(() => $type('one'));
    t.b.update(() => void $itemOf('one').insertAfter($li('new')));
    t.a.update(() => void $itemOf('one').append($table('last')));
    await expectConverged(
      t.peers,
      quote(li('one!', 'two', 'three!', table('last')), li('new'), li('four')),
    );
  });

  test('a block keeps fields a list item derives (its indent)', async () => {
    const t = await room(ids, () =>
      $quote($list($li('one', $p('two').setIndent(2)))),
    );
    await expectConverged(t.peers);
    t.b.update(() => $type('two'));
    await expectConverged(t.peers);
    for (const peer of [...t.peers, await freshReader(t.a)]) {
      expect(
        peer.read(() =>
          ($textOf('two').getParentOrThrow() as ElementNode).getIndent(),
        ),
      ).toBe(2);
    }
  });

  test('a paragraph added while a collaborator adds an item after its item stays in it', async () => {
    const t = await room(ids, () => $quote($list($li('one'), $li('two'))));
    t.offline();
    t.a.update(() => void $itemOf('one').append($p('book')));
    t.b.update(() => void $itemOf('one').insertAfter($li('new')));
    await t.sync();
    const expected = quote(li('one', 'book'), li('new'), li('two'));
    await expectConverged(t.peers, expected);
    t.b.update(() => $type('new'));
    t.a.update(() => $type('book'));
    await expectConverged(
      t.peers,
      quote(li('one', 'book!'), li('new!'), li('two')),
    );
  });

  test.each([
    ['a paragraph', () => $p('book'), li('book')],
    ['a table', () => $table('book'), li(EMPTY, table('book'))],
  ])(
    'an item deleted while a collaborator adds %s to it: it shows in an item of its own, and undo puts it back',
    async (_name, $block, alone) => {
      const t = await room(ids, () =>
        $quote($list($li('one'), $li('two', $p('x')), $li('three'))),
      );
      t.offline();
      t.a.update(() => $itemOf('two').remove());
      t.b.update(() => void $itemOf('two').append($block()));
      await t.sync();
      await expectConverged(t.peers, quote(li('one'), alone, li('three')));
      t.a.undo();
      await t.sync();
      await expectConverged(t.peers);
      expect(t.a.describe()).toContain('paragraph("two") paragraph("x")');
      expect(t.a.describe().split('book').length).toBe(2);
    },
  );

  test('undoing the delete of an item gives it the first block added to it meanwhile', async () => {
    const t = await room(ids, () =>
      $quote($list($li('one'), $li('two'), $li('three'))),
    );
    t.offline();
    t.a.update(() => $itemOf('two').remove());
    t.b.update(() => void $itemOf('two').append($p('book')));
    await t.sync();
    await expectConverged(t.peers, quote(li('one'), li('book'), li('three')));
    t.a.undo();
    await t.sync();
    await expectConverged(
      t.peers,
      quote(li('one'), li('two', 'book'), li('three')),
    );
  });

  test.each<[string, (s: string) => LexicalNode, boolean]>([
    ['tables', $table, true],
    ['tables', $table, false],
    ['paragraphs', $p, false],
  ])(
    'an item moved away and back while a collaborator adds two %s to it (%#): everyone sees them in the same items',
    async (_name, $block, checked) => {
      selfCheck(checked);
      const t = await room(ids, () =>
        $quote($list($li('one'), $li('two', $p('x')), $li('three'))),
      );
      t.offline();
      t.a.update(() => void $itemOf('three').insertAfter($itemOf('two')));
      t.b.update(() => void $itemOf('two').append($block('q1')));
      t.b.update(() => void $itemOf('two').append($block('q2')));
      await t.sync();
      await expectConverged(t.peers);
      t.a.update(() => void $itemOf('one').insertAfter($itemOf('two')));
      await t.sync();
      await expectConverged(t.peers);
      // The author's items are what is stored: removing one takes no other.
      t.b.update(() => $itemOf('two').remove());
      await t.sync();
      await expectConverged(t.peers);
      for (const word of ['one', 'q1', 'q2', 'three']) {
        expect(t.a.describe().split(`"${word}"`).length).toBe(2);
      }
    },
  );

  // A limit (D150): the edit in between stores it as an item.
  test('undoing the delete of an item after another edit of the list: a paragraph added to it stays an item', async () => {
    const t = await room(ids, () =>
      $quote($list($li('one'), $li('two', $p('x')), $li('three'))),
    );
    t.offline();
    t.a.update(() => $itemOf('two').remove());
    t.b.update(() => void $itemOf('two').append($p('book')));
    await t.sync();
    t.b.update(() => void $itemOf('one').insertAfter($li('new')));
    await t.sync();
    t.a.undo();
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe()).toContain(li('two', 'x'));
    expect(t.a.describe()).toContain(li('book'));
  });

  test('the item a reader shows around a table is not written by edits beside it', async () => {
    const t = await room(ids, () =>
      $quote($list($li('one'), $li('two', $p('x')), $li('three'))),
    );
    t.offline();
    t.a.update(() => $itemOf('two').remove());
    t.b.update(() => void $itemOf('two').append($table('book')));
    await t.sync();
    t.offline();
    t.a.update(() => void $itemOf('one').insertAfter($li('from a')));
    t.b.update(() => void $itemOf('three').insertBefore($li('from b')));
    await t.sync();
    await expectConverged(
      t.peers,
      quote(
        li('one'),
        li('from a'),
        li(EMPTY, table('book')),
        li('from b'),
        li('three'),
      ),
    );
    // Text typed in it is stored, with its item.
    t.a.update(() => {
      const item = $itemOf('book');
      (item.getFirstChildOrThrow() as ElementNode).append(
        $createTextNode('head'),
      );
    });
    await expectConverged(t.peers);
    expect(t.b.describe()).toContain(li('head', table('book')));
  });

  test('a paragraph added to an item a collaborator nests: no text repeats', async () => {
    const t = await room(ids, () => $quote($list($li('one'), $li('two'))));
    t.offline();
    t.a.update(() => $itemOf('two').setIndent(1));
    t.b.update(() => void $itemOf('two').append($p('book')));
    await t.sync();
    await expectConverged(t.peers);
    t.a.update(() => $type('one'));
    t.b.update(() => $type('book'));
    await expectConverged(t.peers);
    for (const word of ['one!', 'two', 'book!']) {
      expect(t.a.describe().split(word).length).toBe(2);
    }
  });

  test.each([
    ['hold blocks', BLOCK_ITEM_NODES],
    ['hold text', NODES],
  ])(
    'an item removed between two nested lists leaves them apart (items that %s)',
    async (_name, nodes) => {
      const $item = (s: string) =>
        $createListItemNode().append($createTextNode(s));
      const t = await room(
        ids,
        () =>
          $quote(
            $list(
              $nests($list($item('one'))),
              $item('two'),
              $nests($list($item('three'))),
            ),
          ),
        nodes,
      );
      // Written as a collaborator without Lexical's own join would leave it.
      t.a.update(() => {
        const list = $itemOf('two').getParentOrThrow();
        list.splice(1, 1, []);
      }, 'skip-dom-selection');
      await expectConverged(t.peers);
    },
  );
});

describe.each(IDS)(
  'without the self-check, a list in a shadow-root quote (ids %o)',
  (...ids) => {
    /** `book` is added to `one` while an item is added after it: they cross. */
    const crossed = async () => {
      selfCheck(false);
      const t = await room(ids, () =>
        $quote($list($li('one'), $li('two'), $li('three'))),
      );
      t.offline();
      t.a.update(() => void $itemOf('one').append($p('book')));
      t.b.update(() => void $itemOf('one').insertAfter($li('new')));
      await t.sync();
      await expectConverged(
        t.peers,
        quote(li('one', 'book'), li('new'), li('two'), li('three')),
      );
      return t;
    };

    test.each(['undone', 'removed'])(
      "a block stored past a collaborator's item is %s: its item stays",
      async how => {
        const t = await crossed();
        if (how === 'undone') {
          t.a.undo();
        } else {
          t.a.update(() => $textOf('book').getParentOrThrow().remove());
        }
        await t.sync();
        t.b.update(() => void $itemOf('new').insertBefore($li('from b')));
        await t.sync();
        await expectConverged(
          t.peers,
          quote(li('one'), li('from b'), li('new'), li('two'), li('three')),
        );
      },
    );

    test('such an item is removed: the item its block was stored past stays in place', async () => {
      const t = await crossed();
      t.a.update(() => $itemOf('one').remove());
      await t.sync();
      await expectConverged(t.peers, quote(li('new'), li('two'), li('three')));
    });

    test.each([0, 1])(
      'such a block is moved into a nested list (by peer %i): it shows once',
      async who => {
        const t = await crossed();
        const peer = t.peers[who];
        peer.update(
          () => void $itemOf('two').insertAfter($nests($list($li('in')))),
        );
        peer.update(
          () => void $itemOf('in').append($textOf('book').getParentOrThrow()),
        );
        await t.sync();
        await expectConverged(
          t.peers,
          quote(
            li('one'),
            li('new'),
            li('two'),
            li(`list[bullet](${li('in', 'book')})`),
            li('three'),
          ),
        );
      },
    );

    test('an item is nested while others type in it and add a block: the block stays', async () => {
      selfCheck(false);
      // The third client is the one whose own block the read must keep.
      const t = await setup(
        () =>
          void $getRoot().append(
            $quote($list($li('one'), $li('in'), $li('two'))),
          ),
        {ids: [...ids, 3], nodes: BLOCK_ITEM_NODES},
      );
      t.offline();
      t.a.update(() => $itemOf('in').setIndent(1));
      t.b.update(() => $type('in', ' typed'));
      t.peers[2].update(() => void $itemOf('in').append($p('block')));
      await t.sync();
      await expectConverged(t.peers);
      for (const word of ['"in"', '" typed"', '"block"']) {
        expect(t.peers[2].describe().split(word).length).toBe(2);
      }
    });

    test('two people nest one item at once: no list is put in a paragraph', async () => {
      selfCheck(false);
      const t = await room(ids, () =>
        $quote($list($li('one'), $li('in'), $li('two'))),
      );
      t.offline();
      t.a.update(() => $itemOf('in').setIndent(1));
      t.b.update(() => $itemOf('in').setIndent(1));
      await t.sync();
      const nested = `list[bullet](${li('in')})`;
      await expectConverged(
        t.peers,
        quote(li('one'), li(nested, nested), li('two')),
      );
      t.a.undo();
      await t.sync();
      await expectConverged(
        t.peers,
        quote(li('one'), li('in', nested), li('two')),
      );
      t.b.update(() => $type('one'));
      t.a.update(() => $type('in'));
      await t.sync();
      await expectConverged(t.peers);
      expect(t.a.describe()).not.toMatch(/paragraph\([^()]*list\[/);
    });
  },
);

/** The words `peer` shows, in order. */
const wordsOf = (peer: Peer) =>
  (peer.describe().match(/"[^"]*"/g) ?? [])
    .flatMap(text => text.slice(1, -1).split(' '))
    .sort()
    .join(' ');

const ITEMS: [string, () => ListItemNode[], string][] = [
  ['a paragraph and a table', () => [$li('two', $p('p'), $table('t'))], 'p t'],
  ['a table', () => [$li('two', $table('t')), $li('last')], 'last t'],
  ['two items', () => [$li('two', $p('p')), $li('last', $p('q'))], 'last p q'],
  [
    'a nested list',
    () => [$li('two', $p('p')), $nests($list($li('in')))],
    'in p',
  ],
];
test.each(ITEMS)(
  'two people add an item in turn: no word is lost (%s)',
  async (_name, $items, others) => {
    selfCheck(false);
    const t = await room([1, 2], () => $quote($list(...$items())));
    t.b.update(() => void $itemOf('two').insertAfter($li('b')));
    await t.sync();
    t.a.update(() => void $itemOf('two').insertAfter($li('a')));
    await t.sync();
    await expectConverged(t.peers);
    expect(wordsOf(t.a).split(' ')).toEqual(
      ['a', 'b', 'two', ...others.split(' ')].sort(),
    );
  },
);

describe.each([
  ['the extension', BLOCK_ITEM_NODES],
  ['no extension', NODES],
])('a list written in an editor with %s', (_name, nodes) => {
  test.each<[string, () => void]>([
    ['types', () => $type('in', ' b')],
    ['adds an item', () => void $itemOf('in').insertAfter($li('b'))],
  ])(
    'one person types in an item while another %s in the nested list: no word is lost',
    async (_edit, $edit) => {
      selfCheck(false);
      const $item = (s: string) =>
        $createListItemNode().append($createTextNode(s));
      const seed = await room(
        [5],
        () => $quote($list($item('one'), $nests($list($item('in'))))),
        nodes,
      );
      const t = await setup(() => {}, {
        ids: [2, 1],
        nodes: BLOCK_ITEM_NODES,
        state: Y.encodeStateAsUpdate(seed.a.doc),
      });
      t.offline();
      t.a.update($edit);
      t.b.update(() => $type('one', ' a'));
      await t.sync();
      await expectConverged(t.peers);
      expect(wordsOf(t.a)).toBe('a b in one');
    },
  );
});

test('an item a collaborator adds is read alone, however long the list', async () => {
  selfCheck(false);
  const read = vi.spyOn(
    Reader.prototype as unknown as {$lineFromMarker: () => unknown},
    '$lineFromMarker',
  );
  const counts: number[] = [];
  for (const length of [10, 200]) {
    const t = await room([1, 2], () =>
      $quote(
        $list(
          $li('first', $p('block')),
          ...Array.from({length}, (_, i) => $li(`item${i}`)),
        ),
      ),
    );
    read.mockClear();
    t.a.update(() => void $itemOf('item5').insertAfter($li('new')));
    await t.sync();
    counts.push(read.mock.calls.length);
    await expectConverged(t.peers);
  }
  read.mockRestore();
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
  expect(counts[1]).toBeLessThan(10);
});

test.each<[string, (s: string) => LexicalNode, boolean, () => void]>([
  [
    'a paragraph that became an item',
    $p,
    true,
    () => $textOf('late').getParentOrThrow().remove(),
  ],
  ['a paragraph', $p, false, () => $itemOf('late').remove()],
  ['a table', $table, false, () => $itemOf('late').remove()],
])(
  '%s, whose item was gone, is removed: items are read alone again',
  async (_name, $block, between, $remove) => {
    selfCheck(false);
    const t = await room([1, 2], () =>
      $quote(
        $list(
          $li('one'),
          $li('first', $p('block')),
          ...Array.from({length: 200}, (_, i) => $li(`item${i}`)),
        ),
      ),
    );
    const $add = (s: string) => void $itemOf('item100').insertAfter($li(s));
    t.offline();
    t.a.update(() => $itemOf('first').remove());
    t.b.update(() => void $itemOf('first').append($block('late')));
    await t.sync();
    if (between) {
      t.a.update(() => $add('new'));
      await t.sync();
    }
    t.b.update($remove);
    await t.sync();
    const read = vi.spyOn(
      Reader.prototype as unknown as {$lineFromMarker: () => unknown},
      '$lineFromMarker',
    );
    t.a.update(() => $add('newer'));
    await t.sync();
    const count = read.mock.calls.length;
    read.mockRestore();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(10);
    await expectConverged(t.peers);
  },
);

test.each([
  ['its item is gone', '1:1', li(`list[bullet](${li('book')})`)],
  ['its item is there', null, li(EMPTY, `list[bullet](${li('book')})`)],
])(
  'a nested list stored as a block of an item (%s) keeps its text when an item is added beside it',
  async (_name, name, shown) => {
    // As an earlier version stored an item that only nests a list.
    selfCheck(false);
    const seed = await room([1], () => $quote($list($li('one'))));
    const {doc, root} = seed.a.binding;
    doc.transact(() => {
      const list = (root.toArray() as unknown[]).find(
        (y): y is Y.Node => y instanceof Y.Node && y.name === 'i:list',
      )!;
      const marker = new Y.Node('\u00b6');
      marker.setAttr('t', 'listitem');
      list.insert(list.length, [marker]);
      const owner =
        name ?? `${marker._item!.id.client}:${marker._item!.id.clock}`;
      marker.setAttr('headId', owner === name ? '1:2' : owner);
      const nested = new Y.Node('b:list');
      nested.setAttr('p:listType', 'bullet');
      nested.setAttr('c', 'b');
      nested.setAttr('owner', owner);
      list.insert(list.length, [nested]);
      nested.insert(0, 'book');
      const item = new Y.Node('\u00b6');
      nested.insert(4, [item]);
      item.setAttr('t', 'listitem');
      if (name !== null) {
        list.delete(list.length - 2, 1);
      }
      root.setAttr('lexical-y-owned-lines:listitem', true);
      root.setAttr('lexical-y-require:owned-lines-v1', true);
    });
    const t = await setup(() => {}, {
      ids: [2, 3],
      nodes: BLOCK_ITEM_NODES,
      state: Y.encodeStateAsUpdate(doc),
    });
    await expectConverged(t.peers, quote(li('one'), shown));
    t.a.update(() => void $itemOf('one').insertAfter($li('new')));
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe().split('"book"').length).toBe(2);
  },
);

describe('an item that only nests a list, where its list is stored as a node', () => {
  const $nested = () =>
    $quote(
      $list(
        $createListItemNode().append($createTextNode('a')),
        $nests($list($createListItemNode().append($createTextNode('b')))),
        $createListItemNode().append($createTextNode('c')),
      ),
    );
  const $nestedOwnJSON = () =>
    $list(
      $createListItemNode().append($createTextNode('a')),
      $nests(
        $create(OwnJSONListNode).append(
          $createListItemNode().append($createTextNode('b')),
        ),
      ),
    );
  const WITHOUT = [...NODES, ...OWN_NODES];
  const WITH = [...BLOCK_ITEM_NODES, ...OWN_NODES];
  const inBlocks = (s: string) =>
    s.replace(/listitem\(("[^"]*")\)/g, 'listitem(paragraph($1))');

  test.each([
    ['a list in a shadow-root quote', $nested],
    ['a nested list whose class is not stored as a group', $nestedOwnJSON],
  ])(
    '%s: stored as by an editor without the extension, and both can edit it',
    async (_name, $init) => {
      const without = await plainRoom([1, 2], $init, WITHOUT);
      const withBlocks = await plainRoom([1, 2], $init, WITH);
      expect(storedJSON(withBlocks.a)).toBe(storedJSON(without.a));
      const shown = inBlocks(without.a.describe());
      await expectConverged(withBlocks.peers, shown);

      // Each opens the other's document: nothing is written.
      const opened = await freshReader(without.a, WITH);
      expect(opened.describe()).toBe(shown);
      expect(storedJSON(opened)).toBe(storedJSON(without.a));
      const other = await freshReader(withBlocks.a, WITHOUT);
      expect(other.binding.status).toBe('active');
      expect(other.describe()).toBe(without.a.describe());

      const writes = countLocalWrites(opened);
      opened.update(() => $type('a'));
      expect(writes()).toBe(1);
      await expectConverged([opened], shown.replace('"a"', '"a!"'));
    },
  );
});

/** An item whose class writes its own JSON: stored as a node of its own. */
class OwnJSONItemNode extends BlockListItemNode {
  __note = 'n';
  $config() {
    return this.config('listitem', {extends: BlockListItemNode});
  }
  exportJSON(): SerializedListItemNode {
    return {
      ...super.exportJSON(),
      note: this.__note,
    } as SerializedListItemNode;
  }
}

test('items stored as nodes of their own show as they are, a table added to one too', async () => {
  const nodes: NodeEntry[] = [
    ...NODES,
    {
      replace: ListItemNode,
      with: (n: ListItemNode) => new OwnJSONItemNode(n.__value, n.__checked),
      withKlass: OwnJSONItemNode,
    },
  ];
  const t = await room(
    [1, 2],
    () => $list($li('one', $p('two')), $li('three')),
    nodes,
  );
  expect(describeStorage(t.a.editor).listitem).toBe('nested');
  // Not expectConverged: the self-check cannot read an item on its own.
  const shown = async () => [
    ...new Set(
      [...t.peers, await freshReader(t.a)].map(peer => peer.describe()),
    ),
  ];
  expect(await shown()).toEqual([
    `list[bullet](${li('one', 'two')} ${li('three')})`,
  ]);
  t.offline();
  t.a.update(() => void $itemOf('three').append($table('four')));
  t.b.update(() => $itemOf('one').remove());
  await t.sync();
  expect(await shown()).toEqual([
    `list[bullet](${li('three', table('four'))})`,
  ]);
});

// The seed of $seeded's content by the version before lists stored as nodes
// could hold blocks. Two clients that seed one empty room, one of each
// version, must write the same bytes, or it shows its content twice.
const EARLIER_SEED =
  'ARrA2sHV39ayBgAoAQlsZXhpY2FsLXkLbGV4aWNhbC15OjQBeCgBCWxleGljYWwteRJsZXhpY2FsLXktc2NoZW1hOjEBeCgBCWxleGljYWwteQprOmxpc3RpdGVtAXcEbGluZSgBCWxleGljYWwteQZrOmxpbmsBdxtmb3JtYXR8dXJsLHRhcmdldCxyZWwsdGl0bGUoAQlsZXhpY2FsLXkGazpsaXN0AXcOZ3JvdXB8bGlzdFR5cGUEAQlsZXhpY2FsLXkDb25lh8DawdXf1rIGBwMCwraEwNrB1d/WsgYIAmluh8DawdXf1rIGCgMCwraGwNrB1d/WsgYLBnc6bGluaxV7InVybCI6Imh0dHBzOi8veC55In2EwNrB1d/WsgYMBGxpbmuGwNrB1d/WsgYQBnc6bGluawNbNV2HwNrB1d/WsgYRAwLCtigAwNrB1d/WsgYIAXQBdwhsaXN0aXRlbSgAwNrB1d/WsgYIAWcBdwRsaXN0KADA2sHV39ayBggKZzpsaXN0VHlwZQF3BmJ1bGxldCgAwNrB1d/WsgYIAWwBfQAoAMDawdXf1rIGCwF0AXcIbGlzdGl0ZW0oAMDawdXf1rIGCwFnAXcEbGlzdCgAwNrB1d/WsgYLCmc6bGlzdFR5cGUBdwZidWxsZXQoAMDawdXf1rIGCwFsAX0BKADA2sHV39ayBgsBbwF1AXYCCGxpc3RUeXBldwZidWxsZXQBQHYAKADA2sHV39ayBhIBdAF3CGxpc3RpdGVtKADA2sHV39ayBhIBZwF3BGxpc3QoAMDawdXf1rIGEgpnOmxpc3RUeXBlAXcGYnVsbGV0KADA2sHV39ayBhIBbAF9AAA=';
// The items are made before their list, and a type is first used after the
// nested list.
const $seeded = () => {
  const items = [
    $li('one'),
    $nests($list($li('in'))),
    $createListItemNode().append(
      $createLinkNode('https://x.y').append($createTextNode('link')),
    ),
  ];
  return $list(...items);
};

test('an ordinary list whose item only nests one seeds the bytes it did', async () => {
  const seed = await plainRoom([1], $seeded);
  const mine = Y.encodeStateAsUpdate(seed.a.doc);
  expect(Buffer.from(mine).toString('base64')).toBe(EARLIER_SEED);
});

describe('random sessions', () => {
  const SEEDS = Number(process.env.STORED_LIST_FUZZ_SEEDS ?? 60);
  // One self-check warning each, which is no matter of lists: see the tests
  // of known failures below.
  const TWO_COPIES = [184, 786, 1078, 1748];
  const LOOSE_TEXT = [3484];
  const KNOWN = [...TWO_COPIES, ...LOOSE_TEXT];

  /** A small deterministic PRNG (mulberry32). */
  function rng(seed: number) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      int: (n: number) => Math.floor(next() * n),
      p: (x: number) => next() < x,
      pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
    };
  }
  type R = ReturnType<typeof rng>;

  function $elements(node: ElementNode = $getRoot()): ElementNode[] {
    return node
      .getChildren()
      .filter($isElementNode)
      .flatMap(c => [c, ...$elements(c)]);
  }
  const $block = (r: R, text: string): LexicalNode =>
    r.pick([
      () => $p(text),
      () => $createHeadingNode('h2').append($createTextNode(text)),
      () => $table(text),
      () => $quote($p(text)),
      () => $createBoxNode().append($p(text)),
      () => $list($li(text)),
    ])();

  /** One random edit of the lists. */
  function $edit(r: R, text: string): void {
    const items = $elements().filter(
      (n): n is ListItemNode =>
        $isListItemNode(n) && !$isListNode(n.getFirstChild()),
    );
    const texts = $getRoot().getAllTextNodes();
    if (items.length === 0 || texts.length === 0) {
      $getRoot().append($quote($list($li(text))));
      return;
    }
    const item = r.pick(items);
    const other = r.pick(items);
    const node = r.pick(texts);
    const apart = !other.is(item) && !item.isParentOf(other);
    const blocks = item.getChildren().slice(1);
    switch (r.int(11)) {
      case 0:
      case 1:
        node.spliceText(
          r.p(0.5) ? 0 : node.getTextContentSize(),
          0,
          ` ${text} `,
        );
        return;
      case 2:
      case 3:
        item.append($block(r, text));
        return;
      case 4:
        item.insertAfter($li(text));
        return;
      case 5:
        item.setIndent(Math.max(0, item.getIndent() + (r.p(0.6) ? 1 : -1)));
        return;
      case 6: {
        const list = item.getParent();
        if ($isListNode(list)) {
          list.setListType(r.pick(['bullet', 'number', 'check'] as const));
        }
        return;
      }
      case 7: {
        const at = r.p(0.5) ? 0 : node.getTextContentSize();
        node.select(at, at);
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertParagraph();
        }
        return;
      }
      case 8:
        if (blocks.length > 0 && apart) {
          other.append(r.pick(blocks));
        }
        return;
      case 9:
        if (apart) {
          other.insertAfter(item);
        }
        return;
      default:
        if (blocks.length > 0 && r.p(0.5)) {
          r.pick(blocks).remove();
        } else if (items.length > 2) {
          item.remove();
        }
    }
  }

  const runSession = async (seed: number, checked: boolean) => {
    selfCheck(checked);
    const r = rng(seed);
    let words = 0;
    const $some = () =>
      $quote(
        $p(`w${words++}`),
        $list(
          ...[0, 1, 2].map(() =>
            $li(
              `w${words++}`,
              ...Array.from({length: r.int(3)}, () => $block(r, `w${words++}`)),
            ),
          ),
        ),
      );
    const t = await setup(() => $getRoot().append($some(), $some()), {
      gc: r.p(0.5),
      ids: r.p(0.5) ? [1, 2, 3] : [3, 2, 1],
      nodes: BLOCK_ITEM_NODES,
      prepare: r.p(0.5)
        ? editor => {
            registerList(editor);
          }
        : undefined,
      withBlockIds: r.p(0.3),
    });
    const act = (peer: Peer) => {
      if (r.p(0.12)) {
        peer.undo();
      } else {
        peer.update(() => $edit(r, `w${words++}`));
      }
    };
    for (let round = 0; round < 4; round++) {
      if (r.p(0.75)) {
        t.offline();
      }
      for (const peer of t.peers) {
        for (let n = 1 + r.int(3); n > 0; n--) {
          act(peer);
        }
      }
      await t.sync();
      await expectConverged(t.peers);
    }
  };

  test.each(
    Array.from({length: SEEDS}, (_, i) => i + 1).filter(
      seed => !KNOWN.includes(seed),
    ),
  )('seed %i', seed => runSession(seed, seed % 2 === 0));

  // Found in the review of meta/lexical#10196, with no fix yet: the self-check
  // warns, and an app shows the same to everyone with or without it. Each
  // kind has a control that holds no list.
  test.each(KNOWN)('seed %i, without the self-check', seed =>
    runSession(seed, false),
  );

  describe('known failure (found in #10196, no fix yet): a self-check warning on a block id, after two people moved one block at once', () => {
    test.fails.each(TWO_COPIES)('seed %i', seed => runSession(seed, true));
    test.fails(
      'control: a table, one of its two copies is removed',
      async () => {
        const t = await setup(
          () =>
            void $getRoot().append(
              $p('one'),
              $table('t'),
              $p('two'),
              $p('three'),
            ),
          {ids: [1, 2], nodes: NODES, withBlockIds: true},
        );
        const $tables = () => $getRoot().getChildren().filter($isTableNode);
        const $moveAfter = (s: string) =>
          void $textOf(s).getParentOrThrow().insertAfter($tables()[0]);
        t.offline();
        t.a.update(() => $moveAfter('two'));
        t.b.update(() => $moveAfter('three'));
        await t.sync();
        t.a.update(() => $tables()[0].remove());
        await t.sync();
        await expectConverged(t.peers);
      },
    );
  });

  describe('known failure (found in #10196, no fix yet): a self-check warning on text typed at the start of the line after a new shadow-root quote', () => {
    test.fails.each(LOOSE_TEXT)('seed %i', seed => runSession(seed, true));
    test.fails(
      'control: two paragraphs, and a block added after the quote',
      async () => {
        const t = await setup(
          () => void $getRoot().append($p('one'), $p('two')),
          {ids: [2, 1], nodes: NODES, withBlockIds: false},
        );
        t.offline();
        t.a.update(
          () =>
            void $textOf('one')
              .getParentOrThrow()
              .insertAfter($quote($p('q'))),
        );
        t.b.update(() => void $textOf('two').spliceText(0, 0, 'typed '));
        await t.sync();
        await expectConverged(t.peers);
        t.b.update(
          () => void $getRoot().getChildAtIndex(1)!.insertAfter($p('added')),
        );
        await t.sync();
        await expectConverged(t.peers);
      },
    );
  });
});
