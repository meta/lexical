/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A structural edit (Enter, a Backspace that joins two blocks, a paste of
// blocks) writes only the part of its container it changed: the writer
// describes as many lines, and asks as many nodes for their role, in a
// document of 5,000 blocks as in one of 200, once the container has had
// one structural write since it was read. Before, each such edit described
// every top-level block (Writer#$desiredUnits), so the work grew with the
// document. Counts, not time.

import {$createListItemNode, $createListNode} from '@lexical/list';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableCellNode,
  type TableCellNode,
} from '@lexical/table';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type TextNode,
} from 'lexical';
import {afterEach, expect, test, vi} from 'vitest';

import {Roles} from '../../internal/State';
import {Writer} from '../../internal/Write';
import {$createBoxNode, $p, setup} from '../utils/harness';

type Method = (this: Writer, ...args: unknown[]) => unknown;
const proto = Writer.prototype as unknown as Record<string, Method>;

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A document of `blocks` top-level blocks: paragraphs and a list every 50
 * blocks, and with `nested`, a table (a container of its own in every
 * cell) every 10 blocks and a box every 10 blocks between them.
 */
function $doc(blocks: number, nested = false) {
  const root = $getRoot();
  for (let i = 0; i < blocks; i++) {
    if (nested && i % 10 === 3) {
      root.append(
        $createTableNode().append(
          $createTableRowNode().append(
            $createTableCellNode().append($p(`cell ${i} a`)),
            $createTableCellNode().append($p(`cell ${i} b`)),
          ),
        ),
      );
    } else if (nested && i % 10 === 8) {
      root.append($createBoxNode().append($p(`box ${i}`)));
    } else if (i % 50 === 25) {
      root.append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode(`item ${i} a`)),
          $createListItemNode().append($createTextNode(`item ${i} b`)),
        ),
      );
    } else {
      root.append($p(`line ${i} of text`));
    }
  }
}

const $middle = (blocks: number) =>
  $getRoot().getChildAtIndex(Math.floor(blocks / 2) + 1) as ElementNode;

const $enterAt = (text: TextNode, offset: number) => {
  text.select(offset, offset);
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertParagraph();
  }
};

const EDITS: [string, (blocks: number) => void][] = [
  [
    'Enter in the middle of a block',
    blocks => {
      const text = $middle(blocks).getFirstChild() as TextNode;
      text.select(4, 4);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertParagraph();
      }
    },
  ],
  [
    'Backspace at the start of a block (joins it to the one before)',
    blocks => {
      $middle(blocks).selectStart();
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.deleteCharacter(true);
      }
    },
  ],
  [
    'paste of three blocks',
    blocks => {
      const text = $middle(blocks).getFirstChild() as TextNode;
      text.select(2, 2);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertNodes([
          $createParagraphNode().append($createTextNode('pasted one')),
          $createParagraphNode().append($createTextNode('pasted two')),
          $createListNode('number').append(
            $createListItemNode().append($createTextNode('pasted three')),
          ),
        ]);
      }
    },
  ],
];

const NESTED_EDITS: [string, (blocks: number) => void][] = [
  [
    'Enter in a paragraph of a document with a table and a box every 10 blocks',
    blocks => {
      const at = Math.floor(blocks / 2) + 1;
      // A paragraph (block 10k of the document, one in after the edit near
      // the top).
      const paragraph = $getRoot().getChildAtIndex(at) as ElementNode;
      $enterAt(paragraph.getFirstDescendant() as TextNode, 4);
    },
  ],
  [
    'Enter in a table cell of a document with a table and a box every 10 blocks',
    blocks => {
      const table = $getRoot().getChildAtIndex(
        // One block in, as the edit near the top added one.
        Math.floor(blocks / 20) * 10 + 3 + 1,
      ) as ElementNode;
      const cell = table
        .getFirstDescendant()!
        .getParents()
        .find((n): n is TableCellNode => $isTableCellNode(n))!;
      $enterAt(cell.getFirstDescendant() as TextNode, 3);
    },
  ],
];

async function count(
  blocks: number,
  edit: (size: number) => void,
  remote = false,
  nested = false,
) {
  const t = await setup(() => $doc(blocks, nested));
  // The first structural write after a load describes the whole container
  // once (its units were read, see State#unsettled): an edit near the top.
  t.a.update(() => {
    ($getRoot().getFirstChild() as ElementNode).selectEnd();
    $getSelection()?.insertText('.');
    const s = $getSelection();
    if ($isRangeSelection(s)) {
      s.insertParagraph();
    }
  });
  if (remote) {
    // A collaborator's Enter near the end, read by this client: its write
    // describes that place too, not what lies between.
    t.b.update(() => {
      const block = $getRoot().getChildAtIndex(blocks - 3) as ElementNode;
      const text = block.getFirstChild() as TextNode;
      text.select(3, 3);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertParagraph();
      }
    });
    await t.sync();
  }
  const counts = {desired: 0, lines: 0, ranges: 0, roles: 0};
  const role = Roles.prototype.$role;
  vi.spyOn(Roles.prototype, '$role').mockImplementation(function (
    this: Roles,
    ...args: Parameters<Roles['$role']>
  ) {
    counts.roles++;
    return role.apply(this, args);
  });
  // The ranges a structural write writes (one for a whole write).
  const writeRange = proto.$writeStructureRange;
  if (writeRange !== undefined) {
    vi.spyOn(proto, '$writeStructureRange').mockImplementation(function (
      this: Writer,
      ...args: unknown[]
    ) {
      counts.ranges++;
      return writeRange.apply(this, args);
    });
  }
  const lineDesired = proto.$lineDesired;
  vi.spyOn(proto, '$lineDesired').mockImplementation(function (
    this: Writer,
    ...args: unknown[]
  ) {
    counts.lines++;
    return lineDesired.apply(this, args);
  });
  const desiredUnits = proto.$desiredUnits;
  vi.spyOn(proto, '$desiredUnits').mockImplementation(function (
    this: Writer,
    ...args: unknown[]
  ) {
    const out = desiredUnits.apply(this, args) as unknown[];
    counts.desired += out.length;
    return out;
  });
  const before = t.a.read(() => $getRoot().getChildrenSize());
  t.a.update(() => edit(blocks));
  vi.restoreAllMocks();
  // The edit changed the document's blocks (or a cell's).
  if (!nested) {
    expect(t.a.read(() => $getRoot().getChildrenSize())).not.toBe(before);
  }
  expect(t.b.describe()).toBe(t.a.describe());
  expect(t.a.warnings).toEqual([]);
  expect(t.b.warnings).toEqual([]);
  return counts;
}

for (const [name, edit, nested] of [
  ...EDITS.map(([n, e]) => [n, e, false] as const),
  ...NESTED_EDITS.map(([n, e]) => [n, e, true] as const),
]) {
  for (const remote of [false, true]) {
    test(`${name}${remote ? ', after a collaborator edited elsewhere' : ''}: the writer's work does not grow with the document`, async () => {
      const small = await count(200, edit, remote, nested);
      const big = await count(5000, edit, remote, nested);
      expect(small.lines).toBeGreaterThan(0);
      expect(big).toEqual(small);
      // A handful of blocks around the edits, not the document.
      expect(big.desired).toBeLessThan(20);
    }, 120_000);
  }
}
