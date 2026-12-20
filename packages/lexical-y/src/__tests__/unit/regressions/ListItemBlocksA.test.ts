/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// The two-peer regressions of meta/lexical#10141's list item body (A,
// `regressions/ListItemBody.test.ts` there), for list items that hold
// blocks as `BlockListItemNode`s (A′: a head paragraph, then blocks), in both
// client-id orders. A′ items store exactly the bytes A's do (D149): a seed
// of each catalog block in an item is compared byte for byte with the same
// document seeded by an A client (meta/lexical#10141's body node, a
// test-only stand-in, see listItemBlocks.ts), and read back as A′ items. The
// live cases are A's, edited with A′'s own commands (Enter in an item's
// head, a block inserted at a caret in it, the boundary of the head and the
// first block: D147).

import {$createCodeNode} from '@lexical/code';
import {$getBlockId, blockIdState} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
  $isListItemNode,
  $isListNode,
  BlockListItemNode,
  type ListItemNode,
  ListNode,
  type ListType,
  registerList,
} from '@lexical/list';
import {$createMarkNode} from '@lexical/mark';
import {$createHeadingNode} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setState,
  DELETE_CHARACTER_COMMAND,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {readYState, seedYState} from '../../../headless';
import {deriveStorageKind} from '../../../internal/Schema';
import {
  catalogHeadlessConfig,
  type NodeShape,
  shape as catalogShape,
} from '../../catalog';
import {
  $createBoxNode,
  expectConverged,
  flush,
  mainNormalizes,
  NODES,
  Peer,
  setup,
} from '../../utils/harness';
import {
  $createTestListItemBodyNode,
  BLOCK_ITEM_NODES,
} from '../../utils/listItemBlocks';

const IDS: [number, number][] = [
  [1, 2],
  [2, 1],
];

/** The catalog shapes of blocks a list item keeps (#10141's). */
const KEPT: readonly NodeShape[] = [
  catalogShape('table/merged-cells'),
  catalogShape('table/list-in-cell'),
  catalogShape('code/highlighted'),
  catalogShape('code/plain-text'),
  catalogShape('quote/text'),
  catalogShape('quote-container/paragraphs'),
  catalogShape('heading/h2'),
  catalogShape('horizontal-rule/block'),
];

type Placement = 'after-text' | 'alone' | 'before-text';

const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

/**
 * A list of `type` whose first item holds a block placed as `at` says, a
 * second item, and an item wrapping a nested list whose item holds another
 * copy placed the same way, in the A′ shape (`aPrime`: a head, then blocks)
 * or in A's, normalized (text, then a body).
 */
function $listWith(
  type: ListType,
  $block: () => LexicalNode,
  at: Placement,
  aPrime: boolean,
): void {
  const item = () => $createListItemNode(type === 'check' ? false : undefined);
  const content = (text: string): LexicalNode[] => {
    if (aPrime) {
      return at === 'alone'
        ? [$createParagraphNode(), $block()]
        : at === 'before-text'
          ? [$createParagraphNode(), $block(), $p(text)]
          : [$p(text), $block()];
    }
    return at === 'alone'
      ? [$createTestListItemBodyNode().append($block())]
      : at === 'before-text'
        ? [$createTestListItemBodyNode().append($block(), $p(text))]
        : [
            $createTextNode(text),
            $createTestListItemBodyNode().append($block()),
          ];
  };
  const $item = (text: string) => {
    const li = item();
    li.splice(0, li.getChildrenSize(), content(text));
    return li;
  };
  $getRoot().append(
    $createListNode(type).append(
      $item('outer item'),
      item().append(aPrime ? $p('after') : $createTextNode('after')),
      item().append($createListNode(type).append($item('inner item'))),
    ),
  );
}

const stored = (state: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return JSON.stringify(doc.get('lexical-y').toJSON());
};

describe('storage of a list item that holds blocks', () => {
  test('a list item is still a line, its list a group, and its blocks a body: no new kind', () => {
    expect(deriveStorageKind(BlockListItemNode)).toBe('line');
    expect(deriveStorageKind(ListNode)).toBe('group');
  });

  test('the blocks are stored in the item line as a body holding them', () => {
    const state = seedYState(
      catalogHeadlessConfig({blockIds: 'absent', listItems: 'blocks'}),
      () =>
        $listWith(
          'bullet',
          catalogShape('code/plain-text').$block,
          'after-text',
          true,
        ),
    );
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const root = doc.get('lexical-y');
    const json = JSON.stringify(root.toJSON());
    expect(json).toMatch(
      /"outer item",\{"name":"i:listitem-body".*?\},\{"name":"¶","attrs":\{"t":"listitem"/,
    );
    expect(json).not.toContain('"i:code"');
    expect(json).not.toContain('"i:paragraph"');
    expect(root.getAttr('k:listitem')).toBe('line');
    expect(root.getAttr('k:listitem-body')).toBe('nested');
    // A head is the line's own content: no record of its own type here.
    expect(root.getAttr('k:paragraph')).toBe(undefined);
  });
});

describe('a block inside a list item', () => {
  const cells = (['bullet', 'number', 'check'] as const).flatMap(type =>
    KEPT.flatMap(block =>
      (['after-text', 'alone', 'before-text'] as const).map(
        at => [type, block, at] as const,
      ),
    ),
  );
  for (const [type, block, at] of cells) {
    test(`${block.name} ${at} in a ${type} list item: a seed stores the bytes an A client does, and reads back as A′ items`, () => {
      const aPrime = catalogHeadlessConfig({
        blockIds: 'absent',
        listItems: 'blocks',
      });
      const state = seedYState(aPrime, () =>
        $listWith(type, block.$block, at, true),
      );
      const a = seedYState(
        catalogHeadlessConfig({blockIds: 'absent', listItems: 'body'}),
        () => $listWith(type, block.$block, at, false),
      );
      expect(stored(state)).toBe(stored(a));
      // Read back: each item holding the block shows a head, then it.
      const read = readYState(state, aPrime, () => {
        const out: string[][] = [];
        const walk = (list: ListNode) => {
          for (const li of list.getChildren()) {
            if (!$isListItemNode(li)) {
              continue;
            }
            const first = li.getFirstChild();
            if ($isListNode(first) && li.getChildrenSize() === 1) {
              walk(first);
            } else {
              out.push(li.getChildren().map(c => c.getType()));
            }
          }
        };
        walk($getRoot().getFirstChildOrThrow() as ListNode);
        return out;
      });
      const type0 = block.$block;
      void type0;
      for (const kids of [read[0], read[2]]) {
        expect(kids[0]).toBe('paragraph');
        expect(kids.length).toBe(at === 'before-text' ? 3 : 2);
      }
      expect(read[1]).toEqual(['paragraph']);
    });
  }

  test('a nested block that holds text keeps its block id through a seed and a read', () => {
    const config = catalogHeadlessConfig({
      blockIds: 'enabled',
      listItems: 'blocks',
    });
    let n = 0;
    const $code = () => {
      const code = catalogShape('code/plain-text').$block();
      $setState(code, blockIdState, `nested-code-${++n}`);
      return code;
    };
    const state = seedYState(config, () =>
      $listWith('bullet', $code, 'after-text', true),
    );
    const ids = readYState(state, config, () =>
      $getRoot()
        .getAllTextNodes()
        .map(text => text.getParent()!)
        .filter(node => node.getType() === 'code')
        .map(node => [$getBlockId(node), $isListItemNode(node.getParent())]),
    );
    expect(ids).toEqual([
      ['nested-code-1', true],
      ['nested-code-2', true],
    ]);
  });
});

const $cell = (text: string) =>
  $createTableCellNode().append(
    $createParagraphNode().append($createTextNode(text)),
  );

/** The downstream repro: `- outer item`, a 2×2 table in it, `- after`. */
function $repro(): void {
  $getRoot().append(
    $createListNode('bullet').append(
      $createListItemNode().splice(0, 0, [
        $p('outer item'),
        $createTableNode().append(
          $createTableRowNode().append($cell('a'), $cell('b')),
          $createTableRowNode().append($cell('c'), $cell('d')),
        ),
      ]),
      $createListItemNode().splice(0, 0, [$p('after')]),
    ),
  );
}

const $list = (): ListNode => $getRoot().getFirstChildOrThrow() as ListNode;
const $item = (i: number): ListItemNode =>
  $list().getChildAtIndex(i) as ListItemNode;
/** The text of item `i`'s head. */
const $head = (i: number) =>
  ($item(i).getFirstChildOrThrow() as ElementNode).getFirstChild();
const $typeIn = (node: LexicalNode | null, at: number, text: string) => {
  if (!$isTextNode(node)) {
    throw new Error('expected text');
  }
  node.select(at, at).insertText(text);
};
/** The blocks after the head of the first item that has some. */
const $blocks = (): LexicalNode[] => {
  for (const item of $list().getChildren()) {
    if ($isElementNode(item) && item.getChildrenSize() > 1) {
      return item.getChildren().slice(1);
    }
  }
  throw new Error('expected blocks');
};
const $cellText = (cell: number) =>
  $blocks().flatMap(b => ($isElementNode(b) ? b.getAllTextNodes() : []))[cell];

const TABLE = (a = 'a', b = 'b', c = 'c', d = 'd') =>
  `table(tablerow(tablecell(paragraph(${JSON.stringify(a)})) ` +
  `tablecell(paragraph(${JSON.stringify(b)}))) ` +
  `tablerow(tablecell(paragraph(${JSON.stringify(c)})) ` +
  `tablecell(paragraph(${JSON.stringify(d)}))))`;

const NESTED = (a: string, outer = 'outer item', after = 'after') =>
  `list[bullet](listitem(paragraph(${JSON.stringify(outer)}) ${TABLE(a)}) ` +
  `listitem(paragraph(${JSON.stringify(after)})))`;

const opts = (ids: [number, number]) => ({
  ids,
  nodes: BLOCK_ITEM_NODES,
});

describe.each(IDS)('a block inside a list item, live (ids %o)', (...ids) => {
  test('the first edit keeps it nested, and every client and a reload agree', async () => {
    const {a, b, peers} = await setup($repro, opts(ids));
    expect(a.describe()).toBe(NESTED('a'));
    expect(b.describe()).toBe(NESTED('a'));
    a.update(() => $typeIn($head(1), 5, '!'));
    await flush();
    await expectConverged(peers, NESTED('a', 'outer item', 'after!'));
  });

  test('concurrent typing in the item text and in a cell of its table', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => $typeIn($head(0), 5, ' X'));
    b.update(() => $typeIn($cellText(0), 1, 'Y'));
    await sync();
    await expectConverged(peers, NESTED('aY', 'outer X item'));
  });

  test('Enter in the item text while a collaborator types in the table: the item before takes the text before the caret', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => {
      const text = $head(0);
      if ($isTextNode(text)) {
        text.select(5, 5);
      }
      $handleListInsertParagraph();
    });
    b.update(() => $typeIn($cellText(3), 1, 'Z'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem(paragraph("outer")) listitem(paragraph(" item") ' +
        TABLE('a', 'b', 'c', 'dZ') +
        ') listitem(paragraph("after")))',
    );
  });

  test('Enter at the end of the item text, while a collaborator types in the table', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => {
      const text = $head(0);
      if ($isTextNode(text)) {
        text.select(10, 10);
      }
      $handleListInsertParagraph();
    });
    b.update(() => $typeIn($cellText(1), 1, 'Q'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem(paragraph("outer item") ' +
        TABLE('a', 'bQ') +
        ') listitem(paragraph()) listitem(paragraph("after")))',
    );
  });

  test('indenting the item that holds the table, while a collaborator types in it', async () => {
    const {a, b, peers, offline, sync} = await setup(() => {
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().splice(0, 0, [$p('first')]),
        ),
      );
      $repro();
    }, opts(ids));
    offline();
    a.update(() => $item(1).setIndent(1));
    b.update(() => $typeIn($cellText(0), 1, 'V'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem(paragraph("first")) listitem(list[bullet](listitem(paragraph("outer item") ' +
        TABLE('aV') +
        '))) listitem(paragraph("after")))',
    );
  });

  test('changing the list type of an item with blocks, while a collaborator types in them', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => $list().setListType('number'));
    b.update(() => $typeIn($cellText(2), 1, 'T'));
    await sync();
    await expectConverged(
      peers,
      'list[number](listitem(paragraph("outer item") ' +
        TABLE('a', 'b', 'cT') +
        ') listitem(paragraph("after")))',
    );
  });

  test('two collaborators typing in the same cell at once', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => $typeIn($cellText(0), 1, '1'));
    b.update(() => $typeIn($cellText(0), 0, '2'));
    await sync();
    await expectConverged(peers, NESTED('2a1'));
  });

  test('a paragraph added after the table while a collaborator types in the item text', async () => {
    const {a, b, peers, offline, sync} = await setup($repro, opts(ids));
    offline();
    a.update(() => $item(0).append($p('note')));
    b.update(() => $typeIn($head(0), 0, '> '));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem(paragraph("> outer item") ' +
        TABLE() +
        ' paragraph("note")) listitem(paragraph("after")))',
    );
  });
});

describe.each(IDS)(
  "a line in a list item's blocks, split by an Enter (ids %o)",
  (...ids) => {
    const CASES = [
      [
        'heading',
        () => $createHeadingNode('h2'),
        'heading[h2]("head") heading[h2](" tailB")',
      ],
      [
        'paragraph',
        () => $createParagraphNode(),
        'paragraph("head") paragraph(" tailB")',
      ],
      ['code', () => $createCodeNode(), 'code("head" br " tailB")'],
    ] as const;
    for (const [name, $holder, expected] of CASES) {
      test(`${name}: what a collaborator types after the caret stays after it`, async () => {
        const {a, b, peers, offline, sync} = await setup(
          () =>
            $getRoot().append(
              $createListNode('bullet').append(
                $createListItemNode().splice(0, 0, [
                  $p('outer'),
                  $holder().append($createTextNode('head tail')),
                ]),
                $createListItemNode().splice(0, 0, [$p('after')]),
              ),
            ),
          opts(ids),
        );
        const $line = () =>
          $getRoot()
            .getAllTextNodes()
            .find(n => n.getTextContent().startsWith('head'))!;
        offline();
        a.update(() => $line().select(4, 4).insertParagraph());
        b.update(() => $line().select(9, 9).insertText('B'));
        await sync();
        await expectConverged(
          peers,
          `list[bullet](listitem(paragraph("outer") ${expected}) listitem(paragraph("after")))`,
        );
      });
    }
  },
);

type StoredItem = {
  readonly id: {readonly client: number; readonly clock: number};
  readonly deleted: boolean;
  readonly right: StoredItem | null;
  readonly content: {readonly type?: {readonly name?: string}};
};

/** The ids of the stored bodies that are not deleted. */
function storedBodies(peer: {doc: Y.Doc}): string[] {
  const out: string[] = [];
  for (
    let it = (
      peer.doc.get('lexical-y') as unknown as {_start: StoredItem | null}
    )._start;
    it !== null;
    it = it.right
  ) {
    if (!it.deleted && it.content.type?.name === 'i:listitem-body') {
      out.push(`${it.id.client}:${it.id.clock}`);
    }
  }
  return out;
}

describe.each(IDS)(
  "edits around an item's blocks are marker writes: the stored body is kept (ids %o)",
  (...ids) => {
    const $setup = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().splice(0, 0, [$p('first')]),
          $createListItemNode().splice(0, 0, [$p('second'), $p('note')]),
        ),
      );
    const EDITS: readonly [string, () => void][] = [
      ['Tab (indent)', () => $item(1).setIndent(1)],
      ['a change of the list type', () => $list().setListType('number')],
      ['a check list', () => $list().setListType('check')],
      [
        'Enter at the end of the item text',
        () => {
          const text = $head(1);
          if ($isTextNode(text)) {
            text.select(6, 6);
          }
          $handleListInsertParagraph();
        },
      ],
      [
        'Enter in the middle of the item text',
        () => {
          const text = $head(1);
          if ($isTextNode(text)) {
            text.select(3, 3);
          }
          $handleListInsertParagraph();
        },
      ],
    ];
    for (const [name, $edit] of EDITS) {
      test(`${name}, while a collaborator types in the blocks`, async () => {
        const {a, b, peers, offline, sync} = await setup($setup, opts(ids));
        const before = storedBodies(a);
        expect(before.length).toBe(1);
        offline();
        a.update($edit);
        expect(storedBodies(a)).toEqual(before);
        b.update(() => {
          const note = $getRoot()
            .getAllTextNodes()
            .find(n => n.getTextContent() === 'note')!;
          note.select(4, 4).insertText('!');
        });
        await sync();
        await expectConverged(peers);
        expect(storedBodies(a)).toEqual(before);
        expect(a.read(() => $getRoot().getTextContent())).toContain('note!');
      });
    }
  },
);

describe.each(IDS)(
  "edits at the boundary of an item's head and its blocks keep a collaborator’s typing (ids %o)",
  (...ids) => {
    const $headAndBlocks =
      (...paragraphs: string[]) =>
      () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $createListItemNode().splice(0, 0, [
              $p('head tail'),
              ...paragraphs.map($p),
            ]),
          ),
        );
    const $blockText = (i: number) =>
      $blocks().flatMap(b => ($isElementNode(b) ? b.getAllTextNodes() : []))[i];
    /** Runs `$fn` with the list's commands registered, as the editor has. */
    const $withList = ($fn: () => void) => () => {
      const unregister = registerList($getEditor());
      try {
        $fn();
      } finally {
        unregister();
      }
    };

    test('forward Delete at the end of the item text, while a collaborator types in the first block', async () => {
      const {a, b, peers, offline, sync} = await setup(
        $headAndBlocks('foobar'),
        opts(ids),
      );
      offline();
      a.update(
        $withList(() => {
          const head = $head(0);
          if ($isTextNode(head)) {
            head.select(9, 9);
          }
          $getEditor().dispatchCommand(DELETE_CHARACTER_COMMAND, false);
        }),
      );
      b.update(() => $typeIn($blockText(0), 3, '!'));
      await sync();
      await expectConverged(
        peers,
        'list[bullet](listitem(paragraph("head tail") paragraph("foo!bar")))',
      );
    });

    test('Backspace at the start of the first block, while a collaborator types in it', async () => {
      const {a, b, peers, offline, sync} = await setup(
        $headAndBlocks('foobar'),
        opts(ids),
      );
      offline();
      a.update(
        $withList(() => {
          $blockText(0).select(0, 0);
          $getEditor().dispatchCommand(DELETE_CHARACTER_COMMAND, true);
        }),
      );
      b.update(() => $typeIn($blockText(0), 3, '!'));
      await sync();
      await expectConverged(
        peers,
        'list[bullet](listitem(paragraph("head tail") paragraph("foo!bar")))',
      );
    });

    test('a block inserted in the middle of the item text, while a collaborator types in the text after the caret', async () => {
      const {a, b, peers, offline, sync} = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().splice(0, 0, [$p('head tail')]),
            ),
          ),
        opts(ids),
      );
      offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        $insertNodeToNearestRoot(
          $createHeadingNode('h2').append($createTextNode('BLOCK')),
        );
      });
      b.update(() => $typeIn($head(0), 7, '!'));
      await sync();
      await expectConverged(peers);
      expect(a.describe()).toMatch(
        /^list\[bullet\]\(listitem\(paragraph\("head ta!il"\) heading\[h2\]\("BLOCK"\)/,
      );
    });

    test('a table pasted in the middle of the item text, while collaborators type in the text after the caret and in the blocks', async () => {
      const t = await setup($headAndBlocks('foobar'), {
        ids: [...ids, 3],
        nodes: BLOCK_ITEM_NODES,
      });
      const [a, b, c] = t.peers;
      t.offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([
            $createTableNode().append(
              $createTableRowNode().append($cell('cell')),
            ),
          ]);
        }
      });
      b.update(() => $typeIn($head(0), 7, '!'));
      c.update(() => $typeIn($blockText(0), 3, '?'));
      await t.sync();
      await expectConverged(t.peers);
      const text = a.read(() => $getRoot().getTextContent());
      expect(text).toContain('head ta!il');
      expect(text).toContain('foo?bar');
    });

    test('a heading and a paragraph pasted in the middle of the item text, while collaborators type in the text after the caret and in the blocks', async () => {
      const t = await setup($headAndBlocks('foobar'), {
        ids: [3, ...ids],
        nodes: BLOCK_ITEM_NODES,
      });
      const [a, b, c] = t.peers;
      t.offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([
            $createHeadingNode('h2').append($createTextNode('BLOCK')),
            $p('pasted'),
          ]);
        }
      });
      b.update(() => $typeIn($head(0), 7, '!'));
      c.update(() => $typeIn($blockText(0), 3, '?'));
      await t.sync();
      await expectConverged(t.peers);
      const text = a.read(() => $getRoot().getTextContent());
      expect(text).toContain('ta!il');
      expect(text).toContain('foo?bar');
    });

    test('a heading and a paragraph pasted in the middle of the text of an item without blocks, while a collaborator types after the caret', async () => {
      const {a, b, peers, offline, sync} = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().splice(0, 0, [$p('head tail')]),
            ),
          ),
        opts(ids),
      );
      offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([
            $createHeadingNode('h2').append($createTextNode('BLOCK')),
            $p('pasted'),
          ]);
        }
      });
      b.update(() => $typeIn($head(0), 7, '!'));
      await sync();
      await expectConverged(peers);
      expect(a.read(() => $getRoot().getTextContent())).toContain('ta!il');
    });

    test('one paragraph pasted in the text of an item with blocks, while a collaborator types after the caret', async () => {
      const {a, b, peers, offline, sync} = await setup(
        $headAndBlocks('note'),
        opts(ids),
      );
      offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([$p('one')]);
        }
      });
      b.update(() => $typeIn($head(0), 7, '!'));
      await sync();
      await expectConverged(peers);
      expect(a.read(() => $getRoot().getTextContent())).toContain('ta!il');
    });

    test('a block inserted in the middle of item text inside a mark, while a collaborator types in the text after the caret', async () => {
      const {a, b, peers, offline, sync} = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().splice(0, 0, [
                $createParagraphNode().append(
                  $createMarkNode(['m']).append($createTextNode('head tail')),
                ),
              ]),
            ),
          ),
        opts(ids),
      );
      offline();
      a.update(() => {
        $item(0).getAllTextNodes()[0].select(4, 4);
        $insertNodeToNearestRoot(
          $createHeadingNode('h2').append($createTextNode('BLOCK')),
        );
      });
      b.update(() => $typeIn($item(0).getAllTextNodes()[0], 7, '!'));
      await sync();
      await expectConverged(peers);
      expect(a.read(() => $item(0).getTextContent())).toContain('head ta!il');
    });

    test('a block inserted in the middle of the item text before blocks, while a collaborator types in them', async () => {
      const {a, b, peers, offline, sync} = await setup(
        $headAndBlocks('note'),
        opts(ids),
      );
      offline();
      a.update(() => {
        const head = $head(0);
        if ($isTextNode(head)) {
          head.select(4, 4);
        }
        $insertNodeToNearestRoot(
          $createHeadingNode('h2').append($createTextNode('BLOCK')),
        );
      });
      b.update(() => $typeIn($blockText(0), 4, '!'));
      await sync();
      await expectConverged(peers);
      expect(a.describe()).toMatch(
        /^list\[bullet\]\(listitem\(paragraph\("head tail"\) heading\[h2\]\("BLOCK"\) .*paragraph\("note!"\)/,
      );
    });
  },
);

describe.each(IDS)(
  'a room whose items hold blocks, with a client of inline items (ids %o)',
  (...ids) => {
    test('it opens the document read only and writes nothing', async () => {
      const t = await setup($repro, opts(ids));
      const before = t.a.describe();
      const older = new Peer(3, t.a.net, NODES);
      Y.applyUpdate(older.doc, Y.encodeStateAsUpdate(t.a.doc), t.a.net);
      older.binding.initialize();
      expect(older.binding.status).toBe('readonly');
      expect(
        older.warnings.some(w => w.startsWith('unregistered node types')),
      ).toBe(true);
      older.update(() => {
        const text = $getRoot().getAllTextNodes()[0];
        if (text) {
          text.select(0, 0).insertText('older ');
        }
      });
      await t.sync();
      expect(t.a.describe()).toBe(before);
      expect(t.b.describe()).toBe(before);
    });
  },
);

describe('a block written into a list item without the normalization', () => {
  // As in #10141 (the unnormalized-writes fuzz, seed 36): a heading put in
  // an item by an update that runs no transforms, another client's heading
  // there, a third client's Enter in the item's text, and a block a client
  // puts after the item's list at once: the item keeps its marker.
  for (const ids of [
    [1, 2, 3],
    [1, 3, 2],
    [2, 1, 3],
    [2, 3, 1],
    [3, 1, 2],
    [3, 2, 1],
  ]) {
    test(`keeps the item's marker (ids ${ids})`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().splice(0, 0, [$p('two')]),
            ),
            $p('gamma'),
          ),
        {ids, nodes: BLOCK_ITEM_NODES},
      );
      t.offline();
      const raw = (peer: Peer, fn: () => void) =>
        peer.editor.update(fn, {discrete: true, skipTransforms: true});
      const $item0 = () =>
        $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent() === 'two')!
          .getParentOrThrow()
          .getParentOrThrow() as ElementNode;
      const $heading = (text: string) =>
        $createHeadingNode('h3').append($createTextNode(text));
      raw(t.a, () =>
        ($getRoot().getLastChildOrThrow() as ElementNode).splice(0, 0, [
          $createBoxNode().append($p('box')),
        ]),
      );
      t.a.update(() => $item0().append($heading('A')));
      raw(t.b, () => $item0().append($heading('B')));
      raw(t.c, () => {
        $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent() === 'two')!
          .select(3, 3);
        $handleListInsertParagraph();
      });
      await t.sync();
      await expectConverged(t.peers);
      expect(t.a.describe()).toMatch(
        /^list\[bullet\]\(listitem\(paragraph\("two"\)/,
      );
      for (const peer of t.peers) {
        expect(mainNormalizes(peer)).toBe(null);
      }
    });
  }
});
