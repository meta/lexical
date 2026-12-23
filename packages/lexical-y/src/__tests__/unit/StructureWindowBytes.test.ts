/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A structural write of only the part of a container an update changed
// (Writer#$structureWindow) stores the same bytes as a write of the whole
// container: random sessions of two clients (Enter, joins, pastes, moves,
// removals, range deletes, typing, formats, undo, concurrent edits and
// syncs) over paragraphs, headings, lists, a quote, a table and a box, and
// in every other session the node shapes of the catalog, are run with the
// window and without it, and every update either document emits is
// compared byte for byte, as are the documents and editors at the end.
// Then a client that loads the stored document makes structural edits (its
// first structural write after the load is whole, the next ones take the
// window), and every update it emits is compared too.
// Seeds: LEXICAL_Y_WINDOW_SEEDS (default 60) from LEXICAL_Y_WINDOW_FIRST
// (default 1); LEXICAL_Y_GC=1 and LEXICAL_Y_BLOCK_ID=1 as for the harness.

import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
} from '@lexical/list';
import {$createHeadingNode, $createQuoteNode} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {expect, test, vi} from 'vitest';

import {STRUCTURE_WINDOW, Writer} from '../../internal/Write';
import {CATALOG_NODES, NODE_SHAPES, shapeDocs} from '../catalog';
import {
  $createBoxNode,
  $p,
  freshReader,
  NODES,
  type Peer,
  setup,
} from '../utils/harness';
import {BLOCK_ITEM_NODES} from '../utils/listItemBlocks';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function $doc(r: () => number) {
  const root = $getRoot();
  const blocks = 12 + Math.floor(r() * 30);
  for (let i = 0; i < blocks; i++) {
    const k = r();
    if (k < 0.55) {
      const p = $p(`p${i} alpha beta`);
      if (r() < 0.3) {
        (p.getFirstChild() as TextNode).toggleFormat('bold');
      }
      root.append(p);
    } else if (k < 0.65) {
      root.append($createHeadingNode('h2').append($createTextNode(`h${i}`)));
    } else if (k < 0.8) {
      const list = $createListNode(r() < 0.5 ? 'bullet' : 'number');
      for (let j = 0; j < 1 + Math.floor(r() * 3); j++) {
        list.append(
          $createListItemNode().append($createTextNode(`li${i}.${j}`)),
        );
      }
      if (r() < 0.4) {
        list.append(
          $createListItemNode().append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode(`nested${i}`)),
            ),
          ),
        );
      }
      root.append(list);
    } else if (k < 0.87) {
      root.append($createQuoteNode().append($createTextNode(`q${i}`)));
    } else if (k < 0.94) {
      root.append(
        $createTableNode().append(
          $createTableRowNode().append(
            $createTableCellNode().append($p(`c${i}a`)),
            $createTableCellNode().append($p(`c${i}b`)),
          ),
        ),
      );
    } else {
      root.append($createBoxNode().append($p(`box${i}`)));
    }
  }
}

const pick = <T>(r: () => number, xs: readonly T[]): T | undefined =>
  xs.length === 0 ? undefined : xs[Math.floor(r() * xs.length)];

function $texts(): TextNode[] {
  const out: TextNode[] = [];
  const walk = (n: LexicalNode) => {
    if ($isTextNode(n) && n.isSimpleText()) {
      out.push(n);
    } else if ($isElementNode(n)) {
      n.getChildren().forEach(walk);
    }
  };
  walk($getRoot());
  return out;
}

const $range = () => {
  const s = $getSelection();
  return $isRangeSelection(s) ? s : null;
};

function $at(r: () => number): TextNode | null {
  const t = pick(r, $texts());
  if (t === undefined) {
    return null;
  }
  const at = Math.floor(r() * (t.getTextContentSize() + 1));
  t.select(at, at);
  return t;
}

const OPS: ((r: () => number) => void)[] = [
  // Enter
  r => {
    if ($at(r) !== null) {
      $range()?.insertParagraph();
    }
  },
  // Backspace at the start of a block (it joins the block before)
  r => {
    const t = pick(r, $texts());
    const block = t === undefined ? null : t.getParent();
    if (
      $isElementNode(block) &&
      block.getParent()?.getKey() === 'root' &&
      $isElementNode(block.getPreviousSibling()) &&
      !$isElementNode(block.getFirstChild())
    ) {
      block.selectStart();
      $range()?.deleteCharacter(true);
    }
  },
  // A join of a block into the one before, as a Delete at its end does
  r => {
    const t = pick(r, $texts());
    const block = t === undefined ? null : t.getParent();
    const prev = block === null ? null : block.getPreviousSibling();
    if ($isElementNode(block) && $isElementNode(prev) && !prev.isShadowRoot()) {
      const last = prev.getLastDescendant();
      if ($isTextNode(last) && $isElementNode(last.getParent())) {
        last.getParentOrThrow().append(...block.getChildren());
        block.remove();
      }
    }
  },
  // Paste of blocks
  r => {
    if ($at(r) !== null) {
      const nodes: LexicalNode[] = [];
      for (let i = 0; i < 1 + Math.floor(r() * 3); i++) {
        nodes.push(
          r() < 0.7
            ? $p(`paste${i}`)
            : $createListNode('bullet').append(
                $createListItemNode().append($createTextNode(`pl${i}`)),
              ),
        );
      }
      $range()?.insertNodes(nodes);
    }
  },
  // A range delete across blocks
  r => {
    const ts = $texts();
    const a = pick(r, ts);
    const b = pick(r, ts);
    if (a !== undefined && b !== undefined && a !== b) {
      const s = $createRangeSelection();
      s.anchor.set(
        a.getKey(),
        Math.floor(r() * a.getTextContentSize()),
        'text',
      );
      s.focus.set(b.getKey(), Math.floor(r() * b.getTextContentSize()), 'text');
      $setSelection(s);
      $range()?.removeText();
    }
  },
  // Typing
  r => {
    if ($at(r) !== null) {
      $range()?.insertText('xyz'[Math.floor(r() * 3)]);
    }
  },
  // Bold over a range
  r => {
    const ts = $texts();
    const a = pick(r, ts);
    const b = pick(r, ts);
    if (a !== undefined && b !== undefined) {
      const s = $createRangeSelection();
      s.anchor.set(a.getKey(), 0, 'text');
      s.focus.set(b.getKey(), b.getTextContentSize(), 'text');
      $setSelection(s);
      $range()?.formatText('bold');
    }
  },
  // Move a top-level block
  r => {
    const kids = $getRoot().getChildren();
    const a = pick(r, kids);
    const b = pick(r, kids);
    if (a !== undefined && b !== undefined && !a.is(b)) {
      if (r() < 0.5) {
        b.insertAfter(a);
      } else {
        b.insertBefore(a);
      }
    }
  },
  // Remove a top-level block
  r => {
    const kids = $getRoot().getChildren();
    if (kids.length > 3) {
      pick(r, kids)!.remove();
    }
  },
  // Turn a paragraph into a list item, or a list item's text into a
  // paragraph after its list
  r => {
    const t = pick(r, $texts());
    const block = t === undefined ? null : t.getParent();
    if ($isElementNode(block) && block.getParent()?.getKey() === 'root') {
      const list = $createListNode('bullet').append(
        $createListItemNode().append(...block.getChildren()),
      );
      block.replace(list);
    } else if ($isListItemNode(block)) {
      const p = $createParagraphNode().append(...block.getChildren());
      block.getTopLevelElementOrThrow().insertAfter(p);
      if (block.getChildrenSize() === 0) {
        block.remove();
      }
    }
  },
];

// The shapes an editor without the catalog's app extension can hold.
const PLAIN_SHAPES = NODE_SHAPES.filter(
  s =>
    !s.tags.includes('slots') &&
    !s.tags.includes('nested-editor') &&
    !s.tags.includes('shadow-root'),
);
const CATALOG_DOCS = shapeDocs(
  Math.ceil(PLAIN_SHAPES.length / 4),
  4,
  1,
  PLAIN_SHAPES,
);

async function session(
  seed: number,
  windowed: boolean,
  blockItems = false,
): Promise<string[]> {
  STRUCTURE_WINDOW.enabled = windowed;
  // The same block ids in both runs (LEXICAL_Y_BLOCK_ID=1).
  const ids = rng(seed * 31 + 7);
  const random = vi
    .spyOn(globalThis.crypto, 'getRandomValues')
    .mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      const bytes = new Uint8Array(array!.buffer);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(ids() * 256);
      }
      return array;
    });
  try {
    const init = rng(seed);
    // Every other session also holds node shapes of the catalog.
    const shapes =
      seed % 2 === 0 ? CATALOG_DOCS[(seed / 2) % CATALOG_DOCS.length] : [];
    const t = await setup(
      () => {
        $doc(init);
        const kids = $getRoot().getChildren();
        shapes.forEach((shape, i) => {
          kids[(i * 5) % kids.length].insertAfter(shape.$block());
        });
      },
      {
        ids: [11, 22],
        nodes: blockItems
          ? [
              ...new Set([
                ...BLOCK_ITEM_NODES,
                ...(shapes.length > 0 ? CATALOG_NODES : []),
              ]),
            ]
          : shapes.length > 0
            ? [...new Set([...NODES, ...CATALOG_NODES])]
            : undefined,
      },
    );
    const out: string[] = [];
    const record = (peer: Peer) =>
      peer.doc.on('update', (u: Uint8Array) => {
        out.push(`${peer.doc.clientID}:${Buffer.from(u).toString('hex')}`);
      });
    record(t.a);
    record(t.b);
    const r = rng(seed * 7919 + 1);
    for (let step = 0; step < 30; step++) {
      const k = r();
      if (k < 0.08) {
        t.offline();
      } else if (k < 0.16) {
        await t.sync();
      } else if (k < 0.21) {
        (r() < 0.5 ? t.a : t.b).undo();
      } else {
        const peer = r() < 0.75 ? t.a : t.b;
        const op = OPS[Math.floor(r() * OPS.length)];
        peer.update(() => op(r));
      }
    }
    await t.sync();
    out.push(t.a.describe(), t.b.describe());
    out.push(
      Buffer.from(Y.encodeStateAsUpdate(t.a.doc)).toString('hex'),
      Buffer.from(Y.encodeStateAsUpdate(t.b.doc)).toString('hex'),
    );
    out.push(...t.a.warnings, ...t.b.warnings);
    // A client that loads the stored document, then makes structural edits
    // (Enter, joins, pastes, range deletes).
    const loaded = await freshReader(t.a);
    loaded.doc.on('update', (u: Uint8Array) => {
      out.push(`loaded:${Buffer.from(u).toString('hex')}`);
    });
    for (let i = 0; i < 4; i++) {
      const op = OPS[Math.floor(r() * 5)];
      loaded.update(() => op(r));
    }
    out.push(loaded.describe(), ...loaded.warnings);
    return out;
  } finally {
    STRUCTURE_WINDOW.enabled = true;
    random.mockRestore();
  }
}

test('a windowed structural write stores the same bytes as a whole one', async () => {
  const proto = Writer.prototype as unknown as Record<
    string,
    (this: Writer, ...args: unknown[]) => unknown
  >;
  const original = proto.$structureWindow;
  let windows = 0;
  let writes = 0;
  vi.spyOn(proto, '$structureWindow').mockImplementation(function (
    this: Writer,
    ...args: unknown[]
  ) {
    const w = original.apply(this, args);
    if (STRUCTURE_WINDOW.enabled) {
      writes++;
    }
    if (w !== null) {
      windows++;
    }
    return w;
  });
  const seeds = Number(process.env.LEXICAL_Y_WINDOW_SEEDS ?? 60);
  const first = Number(process.env.LEXICAL_Y_WINDOW_FIRST ?? 1);
  for (let seed = first; seed < first + seeds; seed++) {
    const whole = await session(seed, false);
    const windowed = await session(seed, true);
    expect(windowed, `seed ${seed}`).toEqual(whole);
  }
  vi.restoreAllMocks();
  // Many structural writes of these sessions take the window (the others
  // follow a collaborator's change, or change much of a short document).
  expect(windows * 5).toBeGreaterThan(writes);
}, 600_000);

// The same sessions with list items that hold blocks (BlockListItemNode,
// D149): the same bytes, and no self-check disagreement.
test('with list items that hold blocks, a windowed structural write stores the same bytes as a whole one', async () => {
  const seeds = Number(process.env.LEXICAL_Y_WINDOW_SEEDS ?? 60);
  const first = Number(process.env.LEXICAL_Y_WINDOW_FIRST ?? 1);
  for (let seed = first; seed < first + seeds; seed++) {
    const whole = await session(seed, false, true);
    const windowed = await session(seed, true, true);
    expect(
      whole.filter(w => w.startsWith('self-check')),
      `seed ${seed}`,
    ).toEqual([]);
    expect(windowed, `seed ${seed}`).toEqual(whole);
  }
}, 600_000);
