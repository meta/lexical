/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// List items that hold blocks as `BlockListItemNode`s (A′: a head paragraph,
// then blocks) are stored as layout 4 stores meta/lexical#10141's items (A):
// the head's inline content is the item's line, and the blocks after it are
// in bodies (`i:listitem-body`, `c: 'b'`) inside the line (D149). These are
// the cases a first codec for them got wrong, each with two clients in both
// client-id orders, the self-check on, and a fresh reader that must show
// what both show (expectConverged). Rooms that hold a shape only A writes
// (text after a body, two bodies in one item) are made by an A client (a
// test-only stand-in for #10141's body node, see listItemBlocks.ts).

import {$getBlockId} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
  $isListItemNode,
  $isListNode,
  type ListItemNode,
  type ListNode,
  registerList,
} from '@lexical/list';
import {$createHeadingNode} from '@lexical/rich-text';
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
import {
  $createTestListItemBodyNode,
  A_NODES,
  BLOCK_ITEM_NODES,
} from '../../utils/listItemBlocks';
import {
  canonicalOf,
  openFresh,
  problemsOf,
  shapeOf,
  storedJSON,
} from '../../utils/listItemMix';

const IDS: [number, number][] = [
  [1, 2],
  [2, 1],
];

const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));
const $h = (text: string) =>
  $createHeadingNode('h2').append($createTextNode(text));
const $body = (...blocks: ElementNode[]) =>
  $createTestListItemBodyNode().append(...blocks);

/** An A′ item: a head holding `text`, then `blocks`. */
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

/** The stored content of the item lines of the root (names and text). */
function storedLine(peer: Peer, index: number): string[] {
  const out: string[][] = [[]];
  for (
    let it = (peer.doc.get('lexical-y') as unknown as {_start: Y.Item | null})
      ._start;
    it !== null;
    it = it.right
  ) {
    if (it.deleted) {
      continue;
    }
    const c = it.content as unknown as {
      str?: string;
      type?: {name: string; toJSON: () => unknown};
    };
    if (c.str !== undefined) {
      const line = out[out.length - 1];
      const last = line[line.length - 1];
      if (last !== undefined && last.startsWith('"')) {
        line[line.length - 1] = JSON.stringify(JSON.parse(last) + c.str);
      } else {
        line.push(JSON.stringify(c.str));
      }
    } else if (c.type !== undefined && c.type.name === '¶') {
      out.push([]);
    } else if (c.type !== undefined) {
      out[out.length - 1].push(
        c.type.name +
          JSON.stringify(c.type.toJSON()).replace(/"attrs":\{[^}]*\},?/g, ''),
      );
    }
  }
  return out[index];
}

/** How many `i:listitem-body` nodes each item line of the root holds. */
function bodiesPerLine(peer: Peer): number[] {
  const out = [0];
  for (
    let it = (peer.doc.get('lexical-y') as unknown as {_start: Y.Item | null})
      ._start;
    it !== null;
    it = it.right
  ) {
    const c = it.content as unknown as {type?: {name: string}};
    if (it.deleted || c.type === undefined) {
      continue;
    }
    if (c.type.name === '¶') {
      out.push(0);
    } else if (c.type.name === 'i:listitem-body') {
      out[out.length - 1]++;
    }
  }
  return out.slice(0, -1);
}

/** The Yjs id of each body of the root's item lines, in order. */
function bodyIds(peer: Peer): string[] {
  const out: string[] = [];
  for (
    let it = (peer.doc.get('lexical-y') as unknown as {_start: Y.Item | null})
      ._start;
    it !== null;
    it = it.right
  ) {
    const c = it.content as unknown as {type?: {name: string}};
    if (
      !it.deleted &&
      c.type !== undefined &&
      c.type.name === 'i:listitem-body'
    ) {
      out.push(`${it.id.client}:${it.id.clock}`);
    }
  }
  return out;
}

const count = (s: string, sub: string) => s.split(sub).length - 1;

/**
 * expectConverged for a room whose clients may be of either shape: the same
 * bytes, the same document read the same way (see $canonical), and a fresh
 * client of each shape that writes nothing and reads the same.
 */
async function expectSame(peers: Peer[]): Promise<string> {
  const shapes = peers.map(p => shapeOf(p));
  if (shapes.every(s => s === shapes[0])) {
    await expectConverged(peers);
  }
  const want = canonicalOf(peers[0]);
  for (const p of peers) {
    expect(problemsOf(p)).toEqual([]);
    expect(canonicalOf(p)).toBe(want);
    expect(storedJSON(p)).toBe(storedJSON(peers[0]));
  }
  for (const shape of ['A', 'B'] as const) {
    expect(await openFresh(peers[0], shape)).toEqual({
      canonical: want,
      problems: [],
      writes: 0,
    });
  }
  return want;
}

/**
 * Whether the rooms of a section have BlockIdExtension (see section 8,
 * which runs with and without it).
 */
let blockIdsInRooms = false;

/** A room of two A′ clients. */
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

/** An A room: an item whose text is followed by a body and then more text. */
const $textAfterBody = () =>
  $getRoot().append(
    $createListNode('bullet').append(
      $createListItemNode().append($createTextNode('first')),
      $createListItemNode().append(
        $createTextNode('head'),
        $body($h('BLOCK')),
        $createTextNode('after text'),
      ),
    ),
  );

/** Open the state of `from` in A′ clients (`ids`), as a room they share. */
function aPrimeRoom(from: Peer, ids: [number, number]) {
  return setup(() => {}, {
    ids,
    peerNodes: [BLOCK_ITEM_NODES, BLOCK_ITEM_NODES],
    state: Y.encodeStateAsUpdate(from.doc),
  });
}

describe('storage: the same kinds and records as inline items', () => {
  test('describeStorage shows a list item as a line and its list as a group, and no type of its own for a body', async () => {
    const t = await room([1, 2], () =>
      $getRoot().append($createListNode('bullet').append($li('a', $p('b')))),
    );
    const kinds = describeStorage(t.a.editor, t.a.binding);
    expect(kinds.listitem).toBe('line');
    expect(kinds.list).toBe('group');
    expect(kinds['listitem-body']).toBe(undefined);
    expect(t.a.doc.get('lexical-y').getAttr('k:listitem-body')).toBe('nested');
  });

  for (const [name, $init] of [
    [
      'a room of inline items',
      () =>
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
    ],
    ['an A room with text after a body', $textAfterBody],
    ['an A room with two bodies in an item', () => $twoBodies()],
  ] as const) {
    test(`${name} opens in an A′ client with no write`, async () => {
      const seed = await setup($init, {
        nodes: name.startsWith('a room of inline') ? undefined : A_NODES,
      });
      const sv = Y.encodeStateVector(seed.a.doc);
      const t = await aPrimeRoom(seed.a, [3, 4]);
      for (const p of t.peers) {
        expect(Y.encodeStateVector(p.doc)).toEqual(sv);
        expect(problemsOf(p)).toEqual([]);
      }
      await expectSame(t.peers);
    });
  }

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

describe('1. text after a body', () => {
  test.each(IDS)(
    'a race of a first block and typing at the end of the text leaves text after the body, edited in place (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append($li('first'), $li('head tail')),
        ),
      );
      t.offline();
      t.a.update(() => $item(1).append($h('BLOCK')));
      t.b.update(() => $type('head tail', 9));
      await t.sync();
      await expectSame(t.peers);
      const desc = t.a.describe();
      // Whichever order the race leaves, a paragraph, never text in the item.
      expect(desc).toMatch(
        /listitem\(paragraph\("head tail!?"\) heading\[h2\]\("BLOCK"\)( paragraph\("!"\))?\)/,
      );
      for (const [peer, ch] of [
        [t.a, '1'],
        [t.b, '2'],
      ] as const) {
        peer.update(() => {
          const li = $item(1);
          const last = li.getLastChildOrThrow() as ElementNode;
          last.selectEnd();
          const s = $getSelection();
          if ($isRangeSelection(s)) {
            s.insertText(ch);
          }
        });
        await t.sync();
        await expectSame(t.peers);
      }
      const text = t.a.read(() => $getRoot().getTextContent());
      expect(count(text, '!')).toBe(1);
      expect(count(text, '1')).toBe(1);
      expect(count(text, '2')).toBe(1);
      // The run is still the line's own text (no body was given it).
      expect(bodiesPerLine(t.a)).toEqual([0, 1]);
    },
  );

  for (const mixed of [false, true]) {
    const who = mixed ? 'A and A′ clients' : 'two A′ clients';
    test.each(IDS)(
      `${who}: typing in the text after a body, by both at once, edits it in place (ids %o)`,
      async (...ids) => {
        const seed = await setup($textAfterBody, {ids, nodes: A_NODES});
        const t = mixed
          ? await setup($textAfterBody, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
            })
          : await aPrimeRoom(seed.a, ids);
        const before = storedLine(t.a, 1);
        expect(before).toEqual([
          '"head"',
          expect.stringMatching(/^i:listitem-body/),
          '"after text"',
        ]);
        t.offline();
        t.a.update(() => $type('after text', 5, 'X'));
        t.b.update(() => $type('after text', 6, 'Y'));
        await t.sync();
        await expectSame(t.peers);
        expect(storedLine(t.a, 1)).toEqual([
          '"head"',
          expect.stringMatching(/^i:listitem-body/),
          '"afterX Ytext"',
        ]);
        for (const p of t.peers) {
          if (p.nodes === BLOCK_ITEM_NODES) {
            expect(p.describe()).toBe(
              'list[bullet](listitem(paragraph("first")) listitem(paragraph("head") heading[h2]("BLOCK") paragraph("afterX Ytext")))',
            );
          }
        }
      },
    );

    test.each(IDS)(
      `${who}: a block added after the text after a body gets a body of its own there, the text not moved (ids %o)`,
      async (...ids) => {
        const seed = await setup($textAfterBody, {ids, nodes: A_NODES});
        const t = mixed
          ? await setup($textAfterBody, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
            })
          : await aPrimeRoom(seed.a, ids);
        const editor = mixed ? t.b : t.a;
        const other = mixed ? t.a : t.b;
        t.offline();
        editor.update(() => $item(1).append($p('NEW')));
        other.update(() => $type('after text', 5, 'X'));
        await t.sync();
        await expectSame(t.peers);
        expect(storedLine(t.a, 1)).toEqual([
          '"head"',
          expect.stringMatching(/^i:listitem-body/),
          '"afterX text"',
          expect.stringMatching(/^i:listitem-body.*NEW/),
        ]);
        const text = t.a.read(() => $getRoot().getTextContent());
        expect(count(text, 'after')).toBe(1);
        expect(count(text, 'NEW')).toBe(1);
      },
    );

    test.each(IDS)(
      `${who}: Enter in the text after a body, while the other types in it (ids %o)`,
      async (...ids) => {
        const seed = await setup($textAfterBody, {ids, nodes: A_NODES});
        const t = mixed
          ? await setup($textAfterBody, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
            })
          : await aPrimeRoom(seed.a, ids);
        const editor = mixed ? t.b : t.a;
        const other = mixed ? t.a : t.b;
        t.offline();
        editor.update(() => {
          $textOf('after text').select(5, 5);
          const s = $getSelection();
          if ($isRangeSelection(s)) {
            s.insertParagraph();
          }
        });
        other.update(() => $type('after text', 2, 'X'));
        await t.sync();
        await expectSame(t.peers);
        const text = t.a.read(() => $getRoot().getTextContent());
        // The text before the caret stays where it is stored, with the
        // typing in it; the text after it is a new block in a new body.
        expect(count(text, 'afXter')).toBe(1);
        expect(count(text, ' text')).toBe(1);
      },
    );

    test.each(IDS)(
      `${who}: removing the body before the text, while the other types in the text (ids %o)`,
      async (...ids) => {
        const seed = await setup($textAfterBody, {ids, nodes: A_NODES});
        const t = mixed
          ? await setup($textAfterBody, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
            })
          : await aPrimeRoom(seed.a, ids);
        const editor = mixed ? t.b : t.a;
        const other = mixed ? t.a : t.b;
        t.offline();
        editor.update(() => $textOf('BLOCK').getParentOrThrow().remove());
        other.update(() => $type('after text', 2, 'X'));
        await t.sync();
        await expectSame(t.peers);
        const text = t.a.read(() => $getRoot().getTextContent());
        expect(count(text, 'after') + count(text, 'afXter')).toBe(1);
      },
    );

    test.each(IDS)(
      `${who}: aligning the paragraph of the text after a body keeps the text once (ids %o)`,
      async (...ids) => {
        const seed = await setup($textAfterBody, {ids, nodes: A_NODES});
        const t = mixed
          ? await setup($textAfterBody, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
            })
          : await aPrimeRoom(seed.a, ids);
        const editor = mixed ? t.b : t.a;
        t.offline();
        editor.update(() =>
          ($textOf('after text').getParentOrThrow() as ElementNode).setFormat(
            'center',
          ),
        );
        await t.sync();
        await expectSame(t.peers);
        const text = t.a.read(() => $getRoot().getTextContent());
        expect(count(text, 'after text')).toBe(1);
        expect(
          editor.read(() =>
            (
              $textOf('after text').getParentOrThrow() as ElementNode
            ).getFormatType(),
          ),
        ).toBe('center');
      },
    );
  }
});

/** An A room: an item with two bodies (two clients each gave it one). */
const $twoBodies = () =>
  $getRoot().append(
    $createListNode('bullet').append(
      $createListItemNode().append($createTextNode('first')),
      $createListItemNode().append(
        $createTextNode('head'),
        $body($p('one body')),
        $body($p('two body')),
      ),
    ),
  );

const STRUCTURAL: [string, () => void][] = [
  ['a block added at its end', () => $item(1).append($h('NEW'))],
  [
    'a block added between its bodies',
    () => $textOf('one body').getParentOrThrow().insertAfter($h('NEW')),
  ],
  ['Tab', () => $item(1).setIndent(1)],
  ['the list type changed', () => $list().setListType('number')],
  [
    'Enter at the end of its text',
    () => {
      $textOf('head').select(4, 4);
      $handleListInsertParagraph();
    },
  ],
  [
    'Enter in the middle of its text',
    () => {
      $textOf('head').select(2, 2);
      $handleListInsertParagraph();
    },
  ],
  [
    'Enter in the first body',
    () => {
      $textOf('one body').select(6, 6);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertParagraph();
      }
    },
  ],
];

describe('2. two bodies in one item', () => {
  for (const mixed of [false, true]) {
    for (const [name, $edit] of STRUCTURAL) {
      for (const target of ['one body', 'two body']) {
        test.each(IDS)(
          `${mixed ? 'A and A′ clients' : 'two A′ clients'}: ${name} by the A′ client, while the other types in "${target}" (ids %o)`,
          async (...ids) => {
            const seed = await setup($twoBodies, {ids, nodes: A_NODES});
            const t = mixed
              ? await setup($twoBodies, {
                  ids,
                  peerNodes: [A_NODES, BLOCK_ITEM_NODES],
                })
              : await aPrimeRoom(seed.a, ids);
            const editor = mixed ? t.b : t.a;
            const other = mixed ? t.a : t.b;
            const before = bodyIds(t.a);
            expect(before.length).toBe(2);
            t.offline();
            editor.update($edit);
            other.update(() => $type(target, 3, '!'));
            await t.sync();
            await expectSame(t.peers);
            const text = t.a.read(() => $getRoot().getTextContent());
            expect(count(text, '!')).toBe(1);
            expect(text.replace(/\n/g, '')).toContain(
              target.slice(0, 3) + '!' + target.slice(3, 6),
            );
            // Neither body was rewritten.
            expect(bodyIds(t.a)).toEqual(before);
          },
        );
      }
    }
  }
});

describe('2. a block of a body replaced by a new node keeps its body', () => {
  // Enter at the start of a block makes a new node for its content, so the
  // block no body stores any more sits where the body that stored it was:
  // it stays in that body, never in the next one (a copy of it into the
  // other body, which a collaborator making the same edit at once also
  // makes, showed it twice). Found by the normalization fuzz (block items,
  // seed 412).
  for (const mixed of [false, true]) {
    test.each(IDS)(
      `${mixed ? 'A and A′ clients' : 'two A′ clients'}: Enter at the start of a block of the first of two bodies, by both at once (ids %o)`,
      async (...ids) => {
        const seed = await setup(
          () =>
            $getRoot().append(
              $createListNode('bullet').append(
                $createListItemNode().append($body($h('X')), $body($p('one'))),
              ),
            ),
          {ids, nodes: A_NODES},
        );
        const t = mixed
          ? await setup(() => {}, {
              ids,
              peerNodes: [A_NODES, BLOCK_ITEM_NODES],
              state: Y.encodeStateAsUpdate(seed.a.doc),
            })
          : await aPrimeRoom(seed.a, ids);
        const before = bodyIds(t.a);
        expect(before.length).toBe(2);
        const $enterAtX = () => {
          $textOf('X').select(0, 0);
          const s = $getSelection();
          if ($isRangeSelection(s)) {
            s.insertParagraph();
          }
        };
        t.offline();
        for (const p of t.peers) {
          if (p.nodes === BLOCK_ITEM_NODES) {
            p.update($enterAtX);
          }
        }
        t.b.update(() => $item(0).splice(1, 0, [$p('NEW')]));
        await t.sync();
        await expectSame(t.peers);
        const text = t.a.read(() => $getRoot().getTextContent());
        expect(count(text, 'X')).toBe(1);
        expect(count(text, 'NEW')).toBe(1);
        expect(count(text, 'one')).toBe(1);
        expect(bodiesPerLine(t.a)).toEqual([2]);
      },
    );
  }
});

describe('3. the boundary of the head and the first block', () => {
  for (const [name, backward] of [
    ['Backspace at the start of the first block', true],
    ['forward Delete at the end of the head', false],
  ] as const) {
    test.each(IDS)(
      `${name} moves the caret and writes nothing (ids %o)`,
      async (...ids) => {
        const t = await room(ids, () =>
          $getRoot().append(
            $createListNode('bullet').append($li('head tail', $p('body'))),
          ),
        );
        const sv = Y.encodeStateVector(t.a.doc);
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
        expect(Y.encodeStateVector(t.a.doc)).toEqual(sv);
        await expectSame(t.peers);
      },
    );
  }

  // A client that merges the first block into the item's text anyway (an
  // app's own command, or another editor) moves that block's text: a delete
  // and a copy (D48), as any join of two containers is.
  for (const mixed of [false, true]) {
    for (const target of ['head tail', 'body tail']) {
      test.each(IDS)(
        `${mixed ? 'A and A′ clients' : 'two A′ clients'}: a merge of the first block into the text, while the other types in "${target}" (ids %o)`,
        async (...ids) => {
          const t = await setup(
            mixed
              ? () =>
                  $getRoot().append(
                    $createListNode('bullet').append(
                      $createListItemNode().append(
                        $createTextNode('head tail'),
                        $body($p('body tail')),
                      ),
                    ),
                  )
              : () =>
                  $getRoot().append(
                    $createListNode('bullet').append(
                      $li('head tail', $p('body tail')),
                    ),
                  ),
            {
              ids,
              peerNodes: mixed
                ? [A_NODES, BLOCK_ITEM_NODES]
                : [BLOCK_ITEM_NODES, BLOCK_ITEM_NODES],
            },
          );
          const editor = t.b;
          const other = t.a;
          t.offline();
          editor.update(() => {
            const li = $item(0);
            const head = li.getFirstChildOrThrow() as ElementNode;
            const first = head.getNextSibling() as ElementNode;
            head.append(...first.getChildren());
            first.remove();
          });
          other.update(() => $type(target, 7));
          await t.sync();
          await expectSame(t.peers);
          const text = t.a.read(() => $getRoot().getTextContent());
          expect(count(text, 'body tail') + count(text, 'body ta!il')).toBe(1);
          if (target === 'head tail') {
            // Typing in the text it kept is kept.
            expect(text).toContain('head ta!il');
          }
        },
      );
    }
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

describe('6. a body keeps its stored node through a split and a join', () => {
  test.each(IDS)(
    'Enter in the middle of the text of an item with a body: the item before takes the text, the body stays (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append($li('head tail', $p('body tail'))),
        ),
      );
      const before = bodyIds(t.a);
      t.offline();
      t.a.update(() => {
        $textOf('head tail').select(4, 4);
        $handleListInsertParagraph();
      });
      t.b.update(() => $type('body tail', 7));
      await t.sync();
      await expectSame(t.peers);
      expect(bodyIds(t.a)).toEqual(before);
      expect(t.a.read(() => $getRoot().getTextContent())).toContain(
        'body ta!il',
      );
    },
  );

  test.each(IDS)(
    'a join of an item with a body into the item before: both bodies keep their nodes, and typing in the joined one is kept (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('first', $p('one body')),
            $li('head tail', $p('body tail')),
          ),
        ),
      );
      const before = bodyIds(t.a);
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
      expect(bodyIds(t.a)).toEqual(before);
      expect(bodiesPerLine(t.a)).toEqual([2]);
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

  // A block moved into another item's body is a move between two stored
  // containers (D48): it is copied, and a collaborator's concurrent typing in
  // it is lost (D153).
  test.each(IDS)(
    'a block moved from one item to another is copied: concurrent typing in it is lost (ids %o)',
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
      expect(text).not.toContain('!');
    },
  );
});

describe('7. an item gains a body while an item that holds one is removed, in one update', () => {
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

// A′ has one representation of a list inside an item: a nested list after
// the head is lifted into a D31 wrapper item of its own after the item, the
// blocks after it into an item of their own (the item's transform). An A
// room whose body holds a list reads, under A′, as the item's head, its
// blocks and the list; nothing is written until a client edits the item,
// whose transform then lifts the list: a move to another stored container,
// so the list's content is copied (D48).
describe('a list in an A body', () => {
  const $aRoom = () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $createListItemNode().append($createTextNode('first')),
        $createListItemNode().append(
          $createTextNode('head'),
          $body(
            $p('body'),
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('inner')),
            ),
          ),
        ),
      ),
    );
  test.each(IDS)(
    'an A′ client opens it with no write, and its edit of the item lifts the list, the content kept (ids %o)',
    async (...ids) => {
      const t = await setup($aRoom, {
        ids,
        peerNodes: [A_NODES, BLOCK_ITEM_NODES],
      });
      // The A′ client wrote nothing on open.
      const sv = Y.encodeStateVector(t.a.doc);
      expect(Y.encodeStateVector(t.b.doc)).toEqual(sv);
      expect(t.b.describe()).toBe(
        'list[bullet](listitem(paragraph("first")) listitem(paragraph("head") paragraph("body") list[bullet](listitem(paragraph("inner")))))',
      );
      await expectSame(t.peers);
      t.offline();
      t.b.update(() => $item(1).setIndent(0).markDirty());
      t.a.update(() => $type('body', 2, '!'));
      await t.sync();
      await expectSame(t.peers);
      expect(t.b.describe()).toBe(
        'list[bullet](listitem(paragraph("first")) listitem(paragraph("head") paragraph("bo!dy")) listitem(list[bullet](listitem(paragraph("inner")))))',
      );
      const text = t.a.read(() => $getRoot().getTextContent());
      expect(count(text, 'inner')).toBe(1);
    },
  );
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

// Joins and Backspace next to an item that holds blocks (the review of
// meta/lexical#10153, round 1). None moves a block out of its body or text
// into one: a moved head is stored as a run after the body it joins
// (State#heads), so a join is the deletion of a marker.
// With BlockIdExtension, the moved head, a run now, shows the id its first
// item derives (State#movedRuns): its author reads its line again.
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
          // empty paragraph after it (D153), as two Enters at one place do.
          expect(a.describe()).toBe(
            want.includes(' / paragraph("head tail") / ')
              ? want.replace(
                  ' / paragraph("head tail") / ',
                  ' / paragraph("head tail") / paragraph() / ',
                )
              : want,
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
    // the same time is inserted in the removed item's line, before its
    // deleted marker, so it ends up at the start of the next item's line,
    // which shows it as its blocks after an empty head and its own text as a
    // paragraph after them. Text typed into a removed line does the same, in
    // a list of any items (D48). Nothing is lost, and the room converges.
    test.each(IDS)(
      'an item removed while a collaborator gives it a block: the block goes to the start of the next item (ids %o)',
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
          'list[bullet](listitem(paragraph("first")) listitem(paragraph() paragraph("new block") paragraph("third")))',
        );
      },
    );
  });

// The binding's maps of bodies forget a block once it is in no body: they
// held one entry per block ever placed in a body, for the life of the
// binding (the review of meta/lexical#10153, round 1).
describe('9. the maps of bodies forget what is gone', () => {
  const sizes = (peer: Peer) => {
    const state = (
      peer.binding as unknown as {
        state: {
          bodyOf: Map<string, string>;
          bodyOwner: Map<string, string>;
          heads: Map<string, string>;
          runParas: Set<string>;
        };
      }
    ).state;
    return {
      bodyOf: state.bodyOf.size,
      bodyOwner: state.bodyOwner.size,
      heads: state.heads.size,
      runParas: state.runParas.size,
    };
  };
  test.each(IDS)(
    'items with blocks added by one client and removed by the other, 20 times (ids %o)',
    async (...ids) => {
      const t = await room(ids, () =>
        $getRoot().append($createListNode('bullet').append($li('first'))),
      );
      const before = [sizes(t.a), sizes(t.b)];
      for (let i = 0; i < 20; i++) {
        t.a.update(() => $list().append($li(`x${i}`, $p('one'), $h('two'))));
        await t.sync();
        t.b.update(() => $item(1).remove());
        await t.sync();
        t.b.update(() => $item(0).append($p(`b${i}`)));
        await t.sync();
        t.a.update(() =>
          ($item(0).getLastChildOrThrow() as ElementNode).remove(),
        );
        await t.sync();
      }
      await expectSame(t.peers);
      expect([sizes(t.a), sizes(t.b)]).toEqual(before);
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

// A range edge in the empty head of an item that holds blocks is stored at
// its line's start (before its first body), not at its marker, which is
// after its blocks: a remote update elsewhere left the range shrunk to the
// text after them (the review of meta/lexical#10153, round 2).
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

// A run paragraph's block id is derived from the run's first item (D35,
// D150). An edit that changes that item (text typed at the run's start, its
// first character deleted, the run moved, an undo or redo of the join that
// made it, then typing) made readers derive a new id, while the author kept
// the old one: its author now reads the line again (the review of
// meta/lexical#10153, round 3).
describe('13. a run keeps the derived block id readers show', () => {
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
    test.each(IDS)(
      `after a join that keeps a head as a run, ${name} (ids %o)`,
      async (...ids) => {
        const t = await room(ids, $init, {withBlockIds: true});
        t.a.update($join);
        await t.sync();
        $follow(t);
        await t.sync();
        await expectSame(t.peers);
        for (const p of t.peers) {
          expect(p.warnings.filter(w => w.includes('self-check'))).toEqual([]);
        }
      },
    );
  }
});
