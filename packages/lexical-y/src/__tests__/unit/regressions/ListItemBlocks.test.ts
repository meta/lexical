/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// List items that hold blocks (`BlockListItemNode`: a head paragraph, then
// blocks). The head's inline content is the item's line, and each block after
// it is a line or node of the same sequence that names its item (D149). Each
// case has two clients in both client-id orders, the self-check on, and a
// fresh reader that must show what both show, with no write.

import {$getBlockId} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
  $isListItemNode,
  $isListNode,
  $removeList,
  type ListItemNode,
  type ListNode,
  registerList,
} from '@lexical/list';
import {$createHeadingNode} from '@lexical/rich-text';
import {$setBlocksType} from '@lexical/selection';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  DELETE_CHARACTER_COMMAND,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

import {describeStorage} from '../../..';
import {expectConverged, flush, type Peer, setup} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {
  canonicalOf,
  openFresh,
  problemsOf,
  storedJSON,
} from '../../utils/listItemOps';

const IDS: [number, number][] = [
  [1, 2],
  [2, 1],
];

const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));
const $h = (text: string) =>
  $createHeadingNode('h2').append($createTextNode(text));
/** An item: a head holding `text`, then `blocks`. */
const $li = (text: string, ...blocks: ElementNode[]) =>
  $createListItemNode().splice(0, 0, [$p(text), ...blocks]);

const $list = (): ListNode => $getRoot().getFirstChildOrThrow() as ListNode;
const $item = (i: number): ListItemNode =>
  $list().getChildAtIndex(i) as ListItemNode;
const $textOf = (s: string) => {
  const t = $getRoot()
    .getAllTextNodes()
    .find(x => x.getTextContent().includes(s));
  if (t === undefined) {
    throw new Error('no text ' + s);
  }
  return t;
};
const $type = (target: string, at: number, text = '!') =>
  $textOf(target).select(at, at).insertText(text);

/** The Yjs id of each block of the root's items, in order. */
function blockIds(peer: Peer): string[] {
  const out: string[] = [];
  for (
    let it = (peer.doc.get('lexical-y') as unknown as {_start: Y.Item | null})
      ._start;
    it !== null;
    it = it.right
  ) {
    const c = it.content as unknown as {type?: Y.Node};
    if (
      !it.deleted &&
      c.type !== undefined &&
      c.type.getAttr('owner') !== undefined
    ) {
      out.push(`${it.id.client}:${it.id.clock}`);
    }
  }
  return out;
}

const count = (s: string, sub: string) => s.split(sub).length - 1;

/** expectConverged, and a fresh client that writes nothing and reads the same. */
async function expectSame(peers: Peer[]): Promise<string> {
  await expectConverged(peers);
  const want = canonicalOf(peers[0]);
  for (const p of peers) {
    expect(problemsOf(p)).toEqual([]);
    expect(storedJSON(p)).toBe(storedJSON(peers[0]));
  }
  expect(await openFresh(peers[0])).toEqual({
    canonical: want,
    problems: [],
    writes: 0,
  });
  return want;
}

/**
 * Whether the rooms of a section have BlockIdExtension (see section 8,
 * which runs with and without it).
 */
let blockIdsInRooms = false;

/** A room of two clients. */
function room(
  ids: [number, number],
  init: () => void,
  {withBlockIds = blockIdsInRooms}: {withBlockIds?: boolean} = {},
) {
  return setup(init, {
    ids,
    peerNodes: [BLOCK_ITEM_NODES, BLOCK_ITEM_NODES],
    withBlockIds,
  });
}

/** Open the state of `from` in two clients whose items can hold blocks. */
function openRoom(from: Peer, ids: [number, number]) {
  return setup(() => {}, {
    ids,
    peerNodes: [BLOCK_ITEM_NODES, BLOCK_ITEM_NODES],
    state: Y.encodeStateAsUpdate(from.doc),
  });
}

describe('storage: the same kinds and records as inline items', () => {
  test('describeStorage shows a list item as a line and its list as a group', async () => {
    const t = await room([1, 2], () =>
      $getRoot().append($createListNode('bullet').append($li('a', $p('b')))),
    );
    const kinds = describeStorage(t.a.editor, t.a.binding);
    expect(kinds.listitem).toBe('line');
    expect(kinds.list).toBe('group');
  });

  test('a room of inline items opens with no write', async () => {
    const seed = await setup(() =>
      $getRoot().append(
        $createListNode('number').append(
          $createListItemNode().append($createTextNode('one')),
          $createListItemNode().append(
            $createListNode('number').append(
              $createListItemNode().append($createTextNode('nested')),
            ),
          ),
        ),
      ),
    );
    const sv = Y.encodeStateVector(seed.a.doc);
    const t = await openRoom(seed.a, [3, 4]);
    for (const p of t.peers) {
      expect(Y.encodeStateVector(p.doc)).toEqual(sv);
    }
    await expectSame(t.peers);
  });

  test('typing in a room of inline items writes the bytes an inline client writes', async () => {
    const $init = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('one two')),
        ),
      );
    const inline = await setup($init, {ids: [5, 6]});
    const state = Y.encodeStateAsUpdate(inline.a.doc);
    const aPrime = await setup(() => {}, {
      ids: [5, 6],
      peerNodes: [BLOCK_ITEM_NODES, BLOCK_ITEM_NODES],
    });
    aPrime.offline();
    Y.applyUpdate(aPrime.a.doc, state, 'load');
    await flush();
    const written: Uint8Array[] = [];
    for (const [peer, out] of [
      [inline.a, written],
      [aPrime.a, written],
    ] as const) {
      peer.doc.once('update', (u: Uint8Array) => out.push(u));
      peer.update(() => $type('one two', 3, ' and'));
    }
    expect(written.length).toBe(2);
    expect(written[1]).toEqual(written[0]);
  });
});

describe('3. the boundary of the head and the first block', () => {
  for (const [name, backward] of [
    ['Backspace at the start of the first block', true],
    ['forward Delete at the end of the head', false],
  ] as const) {
    test.each(IDS)(
      `${name} joins the two paragraphs (ids %o)`,
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append($li('head tail', $p('body'))),
          ),
        );
        t.a.update(() => {
          if (backward) {
            $textOf('body').select(0, 0);
          } else {
            $textOf('head tail').select(9, 9);
          }
          const s = $getSelection();
          if ($isRangeSelection(s)) {
            s.deleteCharacter(backward);
          }
        });
        await t.sync();
        await expectSame(t.peers);
        expect(t.a.describe()).toBe(
          'list[bullet](listitem(paragraph("head tailbody")))',
        );
      },
    );
  }

  // The same join as a tree edit, while a collaborator types.
  for (const target of ['head tail', 'body tail']) {
    test.each(IDS)(
      `a merge of the first block into the text, while the other types in "${target}" (ids %o)`,
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append($li('head tail', $p('body tail'))),
          ),
        );
        t.offline();
        t.b.update(() => {
          const head = $item(0).getFirstChildOrThrow() as ElementNode;
          const first = head.getNextSibling() as ElementNode;
          head.append(...first.getChildren());
          first.remove();
        });
        t.a.update(() => $type(target, 7));
        await t.sync();
        await expectSame(t.peers);
        const text = t.a.read(() => $getRoot().getTextContent());
        expect(count(text, target.replace('tail', 'ta!il'))).toBe(1);
      },
    );
  }
});

describe('4. the head is a default paragraph: the item owns its fields', () => {
  const EDITS: [string, () => void, (li: ListItemNode) => unknown, unknown][] =
    [
      [
        'alignment set on the head',
        () =>
          ($item(0).getFirstChildOrThrow() as ElementNode).setFormat('center'),
        li => li.getFormatType(),
        'center',
      ],
      [
        'direction set on the head',
        () =>
          ($item(0).getFirstChildOrThrow() as ElementNode).setDirection('rtl'),
        li => li.getDirection(),
        'rtl',
      ],
      [
        'alignment set on the item',
        () => $item(0).setFormat('right'),
        li => li.getFormatType(),
        'right',
      ],
      [
        'text format set on the item',
        () => $item(0).setTextFormat(1),
        li => li.getTextFormat(),
        1,
      ],
    ];
  for (const [name, $edit, get, want] of EDITS) {
    for (const withBody of [false, true]) {
      test.each(IDS)(
        `${name}${withBody ? ' (item with a body)' : ''}, while the other types in the head (ids %o)`,
        async (...ids) => {
          const t = await room(ids, () =>
            $getRoot().append(
              $createListNode('bullet').append(
                withBody ? $li('head tail', $p('body')) : $li('head tail'),
              ),
            ),
          );
          t.offline();
          t.a.update($edit);
          t.b.update(() => $type('head tail', 4));
          await t.sync();
          await expectSame(t.peers);
          for (const p of t.peers) {
            p.read(() => {
              const li = $item(0);
              expect(get(li)).toBe(want);
              const head = li.getFirstChildOrThrow() as ElementNode;
              expect($isParagraphNode(head)).toBe(true);
              expect(head.getFormatType()).toBe('');
              expect(head.getDirection()).toBe(null);
              expect(head.getIndent()).toBe(0);
              expect(head.getTextFormat()).toBe(li.getTextFormat());
              expect(head.getTextContent()).toBe('head! tail');
            });
          }
        },
      );
    }
  }
});

describe('5. block ids with BlockIdExtension: the item holds the id, its head none', () => {
  const EDITS: [string, () => void][] = [
    [
      'Enter in the middle of the head',
      () => {
        $textOf('head tail').select(4, 4);
        $handleListInsertParagraph();
      },
    ],
    [
      'Enter at the start of the head',
      () => {
        $textOf('head tail').select(0, 0);
        $handleListInsertParagraph();
      },
    ],
    [
      'Enter at the end of the head',
      () => {
        $textOf('head tail').select(9, 9);
        $handleListInsertParagraph();
      },
    ],
    [
      'a join of the next item into the item',
      () => {
        const [x, y] = [$item(0), $item(1)];
        (x.getFirstChildOrThrow() as ElementNode).append(
          ...(y.getFirstChildOrThrow() as ElementNode).getChildren(),
        );
        x.append(...y.getChildren().slice(1));
        y.remove();
      },
    ],
    ['a first block added', () => $item(1).append($p('new block'))],
  ];
  for (const [name, $edit] of EDITS) {
    for (const withBody of [false, true]) {
      test.each(IDS)(
        `${name}${withBody ? ' (item with a body)' : ''} (ids %o)`,
        async (...ids) => {
          const t = await room(
            ids,
            () =>
              $getRoot().append(
                $createListNode('bullet').append(
                  withBody ? $li('head tail', $p('body')) : $li('head tail'),
                  $li('second'),
                ),
              ),
            {withBlockIds: true},
          );
          t.offline();
          t.a.update($edit);
          t.b.update(() => $type('second', 3));
          await t.sync();
          await expectSame(t.peers);
          for (const p of t.peers) {
            p.read(() => {
              for (const li of $list().getChildren()) {
                if (!$isListItemNode(li) || $isListNode(li.getFirstChild())) {
                  continue;
                }
                expect($getBlockId(li)).not.toBe(null);
                expect($getBlockId(li.getFirstChildOrThrow())).toBe(null);
              }
            });
          }
        },
      );
    }
  }
});

describe('6. blocks keep their stored nodes through a split and a join', () => {
  test.each(IDS)(
    'Enter in the middle of the text of an item with a block: the item before takes the text, the block stays (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append($li('head tail', $p('body tail'))),
        ),
      );
      const before = blockIds(t.a);
      t.offline();
      t.a.update(() => {
        $textOf('head tail').select(4, 4);
        $handleListInsertParagraph();
      });
      t.b.update(() => $type('body tail', 7));
      await t.sync();
      await expectSame(t.peers);
      expect(blockIds(t.a)).toEqual(before);
      expect(t.a.read(() => $getRoot().getTextContent())).toContain(
        'body ta!il',
      );
    },
  );

  test.each(IDS)(
    'a join of an item with a block into the item before: both blocks keep their nodes, and typing in the joined one is kept (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('first', $p('one body')),
            $li('head tail', $p('body tail')),
          ),
        ),
      );
      const before = blockIds(t.a);
      t.offline();
      t.a.update(() => {
        const [x, y] = [$item(0), $item(1)];
        (x.getFirstChildOrThrow() as ElementNode).append(
          ...(y.getFirstChildOrThrow() as ElementNode).getChildren(),
        );
        x.append(...y.getChildren().slice(1));
        y.remove();
      });
      t.b.update(() => $type('body tail', 7));
      await t.sync();
      await expectSame(t.peers);
      expect(blockIds(t.a)).toEqual(expect.arrayContaining(before));
      expect(t.a.read(() => $getRoot().getTextContent())).toContain(
        'body ta!il',
      );
    },
  );

  // Enter in the middle of a head: the new item before takes the text before
  // the caret in the caret's own text node (see $splitBlockListItem), so the
  // split is a marker inserted at the caret, as for an inline item. A split
  // that gave that text to a copy of the node instead wrote it again, which
  // moved a collaborator's typing in it and, with a second split of the same
  // head at once, showed it twice (the block-items normalization fuzz,
  // seed 3).
  for (const [name, $other, want] of [
    [
      'a collaborator types before the caret',
      () => $type('alpha beta', 2),
      'list[bullet](listitem(paragraph("al!pha ")) listitem(paragraph("beta gamma")))',
    ],
    [
      'a collaborator splits the same head later in its text',
      () => {
        $textOf('alpha beta').select(11, 11);
        $handleListInsertParagraph();
      },
      'list[bullet](listitem(paragraph("alpha ")) listitem(paragraph("beta ")) listitem(paragraph("gamma")))',
    ],
  ] as const) {
    test.each(IDS)(
      `Enter in the middle of a head, while ${name}: the text before the caret is not written again (ids %o)`,
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append($li('alpha beta gamma')),
          ),
        );
        t.offline();
        t.a.update(() => {
          $textOf('alpha beta').select(6, 6);
          $handleListInsertParagraph();
        });
        t.b.update($other);
        await t.sync();
        await expectSame(t.peers);
        expect(t.a.describe()).toBe(want);
      },
    );
  }

  // A block moved to an earlier place is written again there (D48), and a
  // collaborator's concurrent typing stays where it was typed: kept once, in
  // a paragraph of its own (D153).
  test.each(IDS)(
    'a block moved from one item to another is copied: concurrent typing in it is kept once (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('first', $p('one body')),
            $li('head tail', $p('body tail')),
          ),
        ),
      );
      t.offline();
      t.a.update(() =>
        $item(0).append($textOf('body tail').getParentOrThrow()),
      );
      t.b.update(() => $type('body tail', 7));
      await t.sync();
      await expectSame(t.peers);
      const text = t.a.read(() => $getRoot().getTextContent());
      expect(count(text, 'body tail')).toBe(1);
      expect(canonicalOf(t.a)).toBe(
        'bullet:li["first" | paragraph("one body") paragraph("body tail")] li["head tail"] / paragraph("!")',
      );
    },
  );
});

describe('7. an item gains a block while an item that holds one is removed, in one update', () => {
  const VARIANTS: [string, () => void][] = [
    [
      'the removed item joined into the other: its text and its blocks',
      () => {
        const [x, y] = [$item(0), $item(1)];
        (x.getFirstChildOrThrow() as ElementNode).append(
          ...(y.getFirstChildOrThrow() as ElementNode).getChildren(),
        );
        x.append(...y.getChildren().slice(1));
        y.remove();
      },
    ],
    [
      'its block moved to the other',
      () => {
        const [x, y] = [$item(0), $item(1)];
        x.append(y.getChildAtIndex(1) as LexicalNode);
        y.remove();
      },
    ],
    [
      'a copy of its block given to the other',
      () => {
        $item(0).append($p('body para'));
        $item(1).remove();
      },
    ],
  ];
  for (const [name, $edit] of VARIANTS) {
    test.each(IDS)(`${name} (ids %o)`, async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('first'),
            $li('head tail', $p('body para')),
          ),
        ),
      );
      t.offline();
      t.a.update($edit);
      t.b.update(() => $type('first', 2));
      await t.sync();
      await expectSame(t.peers);
      expect(t.a.describe()).toMatch(
        /^list\[bullet\]\(listitem\(paragraph\("fi!rst(head tail)?"\) paragraph\("body para"\)\)\)$/,
      );
    });
  }
});

/** A Backspace (`backward`) or forward Delete, as the editor runs it. */
const $press = (backward: boolean) => {
  const editor = $getEditor();
  const unregister = registerList(editor);
  try {
    if (!editor.dispatchCommand(DELETE_CHARACTER_COMMAND, backward)) {
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.deleteCharacter(backward);
      }
    }
  } finally {
    unregister();
  }
};

/**
 * Two A′ clients: `$edit` by the first, and by the second at once either
 * `$other` or the same edit (`null`); the room converges, and every text of
 * `texts` (with what the second typed) shows exactly once.
 */
async function concurrently(
  ids: [number, number],
  init: () => void,
  $edit: () => void,
  $other: (() => void) | null,
  texts: string[],
): Promise<Peer[]> {
  const t = await room(ids, init);
  t.offline();
  t.a.update($edit);
  t.b.update($other ?? $edit);
  await t.sync();
  await expectSame(t.peers);
  const text = t.a.read(() => $getRoot().getTextContent());
  for (const s of texts) {
    expect([s, count(text, s)]).toEqual([s, 1]);
  }
  return t.peers;
}

// Joins and Backspace next to an item that holds blocks: marker writes, so
// what a collaborator types in either item is kept.
for (const withBlockIds of [false, true])
  describe(`8. joins and Backspace next to an item that holds blocks${withBlockIds ? ', with block ids' : ''}`, () => {
    beforeEach(() => {
      blockIdsInRooms = withBlockIds;
    });
    afterEach(() => {
      blockIdsInRooms = false;
    });
    const $start = (s: string) => () => {
      $textOf(s).select(0, 0);
      $press(true);
    };
    // (b): the previous item holds blocks, so the item joins it, its head a
    // paragraph after them.
    const $afterItemWithBlocks = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $li('first', $p('first body')),
          $li('head tail', $p('body tail')),
          $li('third'),
        ),
      );
    // (d): the previous item holds only its head, so the head alone leaves
    // the list, and the item keeps its blocks under a new empty head.
    const $afterItemWithHead = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $li('first'),
          $li('head tail', $p('body tail')),
          $li('third'),
        ),
      );
    for (const [name, init, want] of [
      [
        'joins it into the previous item, which holds blocks',
        $afterItemWithBlocks,
        'list[bullet](listitem(paragraph("first") paragraph("first body") paragraph("head tail") paragraph("body tail")) listitem(paragraph("third")))',
      ],
      [
        'takes its head out of the list when the previous item holds only its head',
        $afterItemWithHead,
        'list[bullet](listitem(paragraph("first"))) / paragraph("head tail") / list[bullet](listitem(paragraph() paragraph("body tail")) listitem(paragraph("third")))',
      ],
    ] as const) {
      describe(`Backspace at the start of an item that holds blocks ${name}`, () => {
        test.each(IDS)(
          'while a collaborator types in its blocks (ids %o)',
          async (...ids) => {
            const [a] = await concurrently(
              ids,
              init,
              $start('head tail'),
              () => $type('body tail', 4),
              ['head tail', 'body! tail'],
            );
            expect(a.describe()).toBe(want.replace('body tail', 'body! tail'));
          },
        );
        test.each(IDS)(
          'while a collaborator types in its head (ids %o)',
          async (...ids) => {
            const [a] = await concurrently(
              ids,
              init,
              $start('head tail'),
              () => $type('head tail', 4),
              ['head! tail', 'body tail'],
            );
            expect(a.describe()).toBe(want.replace('head tail', 'head! tail'));
          },
        );
        test.each(IDS)('by both at once (ids %o)', async (...ids) => {
          const [a] = await concurrently(ids, init, $start('head tail'), null, [
            'head tail',
            'body tail',
            'third',
          ]);
          // Taking the head out of the list, twice at once, leaves one extra
          // empty item after it (D153), as two Enters at one place do.
          expect(a.describe()).toBe(
            want.replace(
              '/ list[bullet](listitem(paragraph() ',
              '/ list[bullet](listitem(paragraph()) listitem(paragraph() ',
            ),
          );
        });
      });
    }

    test.each(IDS)(
      'Backspace at the start of an empty head of an item that holds blocks moves the caret and writes nothing (ids %o)',
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('first'),
              $createListItemNode().splice(0, 0, [
                $createParagraphNode(),
                $p('body tail'),
              ]),
            ),
          ),
        );
        const sv = Y.encodeStateVector(t.a.doc);
        t.a.update(() => {
          ($item(1).getFirstChildOrThrow() as ElementNode).selectStart();
          $press(true);
        });
        await t.sync();
        expect(Y.encodeStateVector(t.a.doc)).toEqual(sv);
        await expectSame(t.peers);
      },
    );

    // Forward Delete at the end of an item's last block: the next item's
    // head and blocks join the item after it.
    const $twoItems = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $li('first', $p('body one')),
          $li('second head', $p('second body')),
        ),
      );
    const $deleteAtEnd = () => {
      $textOf('body one').select(8, 8);
      $press(false);
    };
    const JOINED =
      'list[bullet](listitem(paragraph("first") paragraph("body one") paragraph("second head") paragraph("second body")))';
    test.each(IDS)(
      "forward Delete at the end of an item's last block, while a collaborator types in the next item's head (ids %o)",
      async (...ids) => {
        const [a] = await concurrently(
          ids,
          $twoItems,
          $deleteAtEnd,
          () => $type('second head', 6),
          ['second! head', 'second body'],
        );
        expect(a.describe()).toBe(
          JOINED.replace('second head', 'second! head'),
        );
      },
    );
    test.each(IDS)(
      "forward Delete at the end of an item's last block, while a collaborator types in the next item's blocks (ids %o)",
      async (...ids) => {
        const [a] = await concurrently(
          ids,
          $twoItems,
          $deleteAtEnd,
          () => $type('second body', 6),
          ['second head', 'second! body'],
        );
        expect(a.describe()).toBe(
          JOINED.replace('second body', 'second! body'),
        );
      },
    );
    test.each(IDS)(
      "forward Delete at the end of an item's last block, by both at once (ids %o)",
      async (...ids) => {
        const [a] = await concurrently(ids, $twoItems, $deleteAtEnd, null, [
          'second head',
          'second body',
        ]);
        expect(a.describe()).toBe(JOINED);
      },
    );

    test.each(IDS)(
      'Backspace at the start of a paragraph after a list whose last item holds blocks moves the caret, while a collaborator types in it (ids %o)',
      async (...ids) => {
        const $init = () =>
          $getRoot().append(
            $createListNode('bullet').append($li('first', $p('body one'))),
            $p('after para'),
          );
        const t = await room(ids, $init);
        const sv = Y.encodeStateVector(t.a.doc);
        t.offline();
        t.a.update($start('after para'));
        expect(Y.encodeStateVector(t.a.doc)).toEqual(sv);
        t.b.update(() => $type('after para', 5));
        await t.sync();
        await expectSame(t.peers);
        expect(t.a.describe()).toBe(
          'list[bullet](listitem(paragraph("first") paragraph("body one"))) / paragraph("after! para")',
        );
      },
    );

    // A limit (D153): a block a collaborator gives an item that is removed at
    // the same time names an item that is gone: it shows as a block of its
    // own, between the two lists. Nothing is lost, and the room converges.
    test.each(IDS)(
      'an item removed while a collaborator gives it a block: the block stays, as a paragraph between the lists (ids %o)',
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('first'),
              $li('second'),
              $li('third'),
            ),
          ),
        );
        t.offline();
        t.a.update(() => $item(1).remove());
        t.b.update(() => $item(1).append($p('new block')));
        await t.sync();
        await expectSame(t.peers);
        expect(t.a.describe()).toBe(
          'list[bullet](listitem(paragraph("first"))) / paragraph("new block") / list[bullet](listitem(paragraph("third")))',
        );
      },
    );
  });

// A range deletion from one head into another merges the two lines, as for
// items that hold only text: a marker delete. One into the head of an item
// that keeps blocks (from a head or another block) leaves the head's rest in
// the item, so nothing is copied.
describe('10. a range deletion across an item that holds blocks', () => {
  const $removeRange =
    (from: string, at: number, to: string, end: number) => () => {
      const s = $textOf(from).select(at, at);
      s.focus.set($textOf(to).getKey(), end, 'text');
      s.removeText();
    };
  // From a head into a block of the next item, past that item's head: the
  // item whose head the range removes keeps its blocks under a new empty
  // head, so its first block is not merged into the first item's head (a
  // copy, which lost a collaborator's typing in that block: the review of
  // meta/lexical#10153, round 3).
  for (const [name, $other, rest] of [
    ['after the range in the block', () => $type('ef', 2), 'f!'],
    ['inside the block, in the range', () => $type('ef', 1), '!f'],
  ] as const) {
    test.each(IDS)(
      `from a head into a block of the next item, past its head, while a collaborator types ${name} (ids %o)`,
      async (...ids) => {
        const [a] = await concurrently(
          ids,
          () =>
            $getRoot().append(
              $createListNode('bullet').append(
                $li('ab', $p('xy')),
                $li('cd', $p('ef')),
              ),
            ),
          $removeRange('ab', 1, 'ef', 1),
          $other,
          ['a', rest],
        );
        expect(a.describe()).toBe(
          `list[bullet](listitem(paragraph("a")) listitem(paragraph() paragraph(${JSON.stringify(rest)})))`,
        );
      },
    );
  }
  test.each(IDS)(
    'from one head into the next: a marker delete, while a collaborator types after the range (ids %o)',
    async (...ids) => {
      const [a] = await concurrently(
        ids,
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('one'),
              $li('two'),
              $li('three'),
            ),
          ),
        $removeRange('two', 1, 'three', 2),
        () => $type('three', 4),
        ['one', 'tre!e'],
      );
      expect(a.describe()).toBe(
        'list[bullet](listitem(paragraph("one")) listitem(paragraph("tre!e")))',
      );
    },
  );
  test.each(IDS)(
    'from one head into the next, by both at once (ids %o)',
    async (...ids) => {
      const [a] = await concurrently(
        ids,
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('one'),
              $li('two'),
              $li('three'),
            ),
          ),
        $removeRange('two', 1, 'three', 2),
        null,
        ['one', 'tree'],
      );
      expect(a.describe()).toBe(
        'list[bullet](listitem(paragraph("one")) listitem(paragraph("tree")))',
      );
    },
  );
  test.each(IDS)(
    "from one head into the head of an item that keeps blocks: the head's rest stays in the item, while a collaborator types in it and in the blocks (ids %o)",
    async (...ids) => {
      const [a] = await concurrently(
        ids,
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('one'),
              $li('head tail', $p('body')),
            ),
          ),
        $removeRange('one', 1, 'head tail', 4),
        () => {
          $type('head tail', 7);
          $type('body', 2);
        },
        [' ta!il', 'bo!dy'],
      );
      expect(a.describe()).toBe(
        'list[bullet](listitem(paragraph("o")) listitem(paragraph(" ta!il") paragraph("bo!dy")))',
      );
    },
  );
  // From a block that is not a head into the head of an item that keeps
  // blocks: only the selected text goes, the head's rest stays in the item
  // (no line is joined), so nothing is copied.
  test.each(IDS)(
    "from a paragraph into the head of an item that holds blocks, while a collaborator types in the head's rest and in the blocks (ids %o)",
    async (...ids) => {
      const [a] = await concurrently(
        ids,
        () =>
          $getRoot().append(
            $p('para'),
            $createListNode('bullet').append($li('head tail', $p('body'))),
          ),
        $removeRange('para', 2, 'head tail', 4),
        () => {
          $type('head tail', 7);
          $type('body', 2);
        },
        ['pa', ' ta!il', 'bo!dy'],
      );
      expect(a.describe()).toBe(
        'paragraph("pa") / list[bullet](listitem(paragraph(" ta!il") paragraph("bo!dy")))',
      );
    },
  );
});

// A range edge in the empty head of an item that holds blocks stays in it
// through a remote update elsewhere.
describe('11. a range edge in an empty head', () => {
  const $init = () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $li('demo'),
        $createListItemNode().splice(0, 0, [
          $createParagraphNode(),
          $p('block'),
        ]),
      ),
      $p('after'),
    );
  const $emptyHead = () => $item(1).getFirstChildOrThrow() as ElementNode;
  for (const [name, $select, want] of [
    [
      'the start of a range forward',
      () => {
        const s = $textOf('after').select(2, 2);
        s.anchor.set($emptyHead().getKey(), 0, 'element');
      },
      '\nblock\naf',
    ],
    [
      'the start of a range backward',
      () => {
        const s = $textOf('after').select(2, 2);
        s.focus.set($emptyHead().getKey(), 0, 'element');
      },
      '\nblock\naf',
    ],
    [
      'the end of a range forward',
      () => {
        const s = $textOf('demo').select(2, 2);
        s.focus.set($emptyHead().getKey(), 0, 'element');
      },
      'mo\n',
    ],
  ] as const) {
    test.each(IDS)(
      `${name} stays in the head through a remote update elsewhere (ids %o)`,
      async (...ids) => {
        const t = await room(ids, $init);
        t.b.update($select);
        expect(t.b.read(() => $getSelection()!.getTextContent())).toBe(want);
        t.a.update(() => $type('after', 5));
        await t.sync();
        await flush();
        expect(t.b.read(() => $getSelection()!.getTextContent())).toBe(want);
      },
    );
  }
});

// A list pasted into an item's head keeps the item, its key, the text after
// the caret and its blocks: a new item before it takes the text before the
// caret, the pasted items go between, and the last one's text goes before
// the head's rest. Every collaborator's concurrent typing is kept.
describe('12. a list pasted into the head of an item that holds blocks', () => {
  test.each(IDS)(
    'while a collaborator types before the caret, after it and in the blocks (ids %o)',
    async (...ids) => {
      const [a] = await concurrently(
        ids,
        () =>
          $getRoot().append(
            $createListNode('bullet').append($li('head tail', $p('body'))),
          ),
        () => {
          $textOf('head tail').select(4, 4);
          const s = $getSelection();
          if ($isRangeSelection(s)) {
            s.insertNodes([
              $createListNode('bullet').append($li('P1'), $li('P2')),
            ]);
          }
        },
        () => {
          $type('head tail', 7);
          $type('body', 2);
          $type('head ', 1, '?');
        },
        ['h?ead', 'P1', 'P2 ta!il', 'bo!dy'],
      );
      expect(a.describe()).toBe(
        'list[bullet](listitem(paragraph("h?ead")) listitem(paragraph("P1")) listitem(paragraph("P2 ta!il") paragraph("bo!dy")))',
      );
    },
  );
});

// A head that a join made a block of the item before it: the later edits of
// it leave no block id its author shows and readers do not (D35).
describe('13. a head joined into the item before it keeps the block id readers show', () => {
  const $init = () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $li('first', $p('first body')),
        $li('head tail', $p('body tail')),
        $li('third'),
      ),
    );
  const $join = () => {
    $textOf('head tail').select(0, 0);
    $press(true);
  };
  const FOLLOW_UPS: [string, (t: Awaited<ReturnType<typeof room>>) => void][] =
    [
      ['typing at its start', t => t.b.update(() => $type('head tail', 0))],
      [
        'deleting its first character',
        t =>
          t.b.update(() => {
            $textOf('head tail').select(0, 1).removeText();
          }),
      ],
      [
        'typing at its start, by its author',
        t => t.a.update(() => $type('head tail', 0)),
      ],
      [
        'moving it before the first body',
        t =>
          t.a.update(() => {
            const run = $textOf('head tail').getParentOrThrow();
            $item(0).getChildAtIndex(1)!.insertBefore(run);
          }),
      ],
      [
        'undoing the join, then typing at its start',
        t => {
          t.a.undo();
          t.a.update(() => $type('head tail', 0));
        },
      ],
      [
        'undoing and redoing the join, then typing at its start',
        t => {
          t.a.undo();
          t.a.binding.undoManager!.stopCapturing();
          t.a.binding.redo();
          t.a.update(() => $type('head tail', 0));
        },
      ],
    ];
  for (const [name, $follow] of FOLLOW_UPS) {
    test.each(IDS)(`after the join, ${name} (ids %o)`, async (...ids) => {
      const t = await room(ids, $init, {withBlockIds: true});
      t.a.update($join);
      await t.sync();
      $follow(t);
      await t.sync();
      await expectSame(t.peers);
      for (const p of t.peers) {
        expect(p.warnings.filter(w => w.includes('self-check'))).toEqual([]);
      }
    });
  }
});

// An item's last block removed while a collaborator types in it or adds
// another: what they typed is kept.
describe('14. the last block removed while a collaborator adds to the item', () => {
  const $headAndBlock = (text: string) => () =>
    $getRoot().append(
      $createListNode('bullet').append($li('first'), $li('head', $p(text))),
    );
  const $block = () => $item(1).getChildAtIndex(1) as ElementNode;
  const CASES: [string, () => void, () => void, () => void, string][] = [
    [
      'its last block removed, while the other adds a block',
      $headAndBlock('foobar'),
      () => $block().remove(),
      () => $item(1).append($h('PEER')),
      'bullet:li["first"] li["head" | heading[h2]("PEER")]',
    ],
    [
      'Enter in its empty last block (the item exited), while the other types in it',
      $headAndBlock(''),
      () => {
        $block().selectStart();
        $handleListInsertParagraph();
      },
      () => $block().append($createTextNode('!')),
      'bullet:li["first"] li["head"] li["!"]',
    ],
    [
      'Backspace in its empty last block, while the other types in it',
      $headAndBlock(''),
      () => {
        $block().selectStart();
        $press(true);
      },
      () => $block().append($createTextNode('!')),
      'bullet:li["first"] li["head"] / paragraph("!")',
    ],
  ];
  for (const withBlockIds of [false, true]) {
    for (const [name, $init, $a, $b, want] of CASES) {
      test.each(IDS)(
        `${name}${withBlockIds ? ', with block ids' : ''} (ids %o)`,
        async (...ids) => {
          const t = await room(ids, $init, {withBlockIds});
          t.offline();
          t.a.update($a);
          t.b.update($b);
          await t.sync();
          await expectSame(t.peers);
          expect(canonicalOf(t.a)).toBe(want);
          for (const p of t.peers) {
            expect(p.warnings.filter(w => w.includes('self-check'))).toEqual(
              [],
            );
          }
        },
      );
    }
  }
});

// Removing the list, or making the head a heading, takes the blocks out of
// the item: they keep their stored nodes, so what a collaborator types in
// them at the same time is kept.
describe('15. an item that holds blocks turned into a block', () => {
  const $init = () =>
    $getRoot().append(
      $createListNode('bullet').append($li('first'), $li('head', $p('foobar'))),
    );
  const $inHead = () => $textOf('head').select(2, 2);
  const $unlist = () => {
    $inHead();
    $removeList();
  };
  const $heading = () => {
    $inHead();
    $setBlocksType($getSelection(), () => $createHeadingNode('h1'));
  };
  const run = async (
    ids: [number, number],
    $a: () => void,
    $b: () => void,
    typed: string,
  ) => {
    const t = await room(ids, $init);
    t.offline();
    t.a.update($a);
    t.b.update($b);
    await t.sync();
    await expectSame(t.peers);
    const text = t.a.read(() => $getRoot().getTextContent());
    expect(count(text, typed)).toBe(1);
  };
  test.each(IDS)(
    'removing the list, while the other types in a block (ids %o)',
    (...ids) => run(ids, $unlist, () => $type('foobar', 3), 'foo!bar'),
  );
  test.each(IDS)(
    'the head made a heading, while the other types in a block (ids %o)',
    (...ids) => run(ids, $heading, () => $type('foobar', 3), 'foo!bar'),
  );
  test.each(IDS)(
    'removing the list, while the other types at the head start (ids %o)',
    (...ids) => run(ids, $unlist, () => $type('head', 0), '!head'),
  );
  test.each(IDS)(
    'the head made a heading, while the other types at the head start (ids %o)',
    (...ids) => run(ids, $heading, () => $type('head', 0), '!head'),
  );
});
