/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A commit the binding does not write (SKIP_COLLAB_TAG) changes nodes the
// stored units still describe as they were. A later line write settles a
// line it types in by the line's own fields, not by its place, so once the
// neighbours of a block such a commit moved or removed were typed in, a
// windowed structural write (Writer#$structureWindow) looked only at the
// edit's own range: it dropped a moved paragraph from the document for
// every peer (a range around its old place held nothing, and nothing wrote
// it at its new one), left a removed one stored, and left swapped blocks in
// their stored order, while the author's editor showed otherwise. The whole
// write, which compares every child, repairs all three at the next
// structural write, as it did before the window. Now every container such a
// commit changed is written whole at its next structural write
// (State#wholeNext). Found reviewing #10109.

import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import * as Y from '@y/y';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  type LexicalNode,
  SKIP_COLLAB_TAG,
  type TextNode,
} from 'lexical';
import {expect, test, vi} from 'vitest';

import {STRUCTURE_WINDOW} from '../../../internal/Write';
import {$p, freshReader, setup} from '../../utils/harness';

/** The block (or the cell's paragraph) whose text starts with `name`. */
function $find(name: string): ElementNode {
  const found: ElementNode[] = [];
  const walk = (n: LexicalNode) => {
    const text = n.getTextContent();
    if (
      n.getType() === 'paragraph' &&
      (text === name || text.startsWith(name + '!'))
    ) {
      found.push(n as ElementNode);
    }
    if (n.getType() !== 'paragraph' && 'getChildren' in n) {
      (n as ElementNode).getChildren().forEach(walk);
    }
  };
  walk($getRoot());
  return found[0];
}

const $typeAtEnd = (name: string) => {
  $find(name).selectEnd();
  $getSelection()?.insertText('!');
};

const $enterAtStartOf = (block: ElementNode) => {
  (block.getFirstChild() as TextNode).select(1, 1);
  const s = $getSelection();
  if ($isRangeSelection(s)) {
    s.insertParagraph();
  }
};

const $cell = (): ElementNode => {
  const table = $getRoot()
    .getChildren()
    .find(n => n.getType() === 'table') as ElementNode;
  return (table.getFirstChild() as ElementNode).getFirstChild() as ElementNode;
};

type Case = {
  /** The update tagged SKIP_COLLAB_TAG. */
  skip: () => void;
  /** The blocks typed in after it (line writes). */
  type: string[];
  /** The structural edits: the one before the skipped commit, then after. */
  $edit: () => void;
  /** Whether the document holds a table cell of 12 paragraphs. */
  table?: boolean;
};

let farEnters = 0;
const $farEnter = () =>
  $enterAtStartOf(
    $getRoot().getChildAtIndex(farEnters++ === 0 ? 29 : 27) as ElementNode,
  );

const CASES: Record<string, Case> = {
  'a paragraph moved far down, it and its neighbours typed in': {
    $edit: $farEnter,
    skip: () => {
      const k = $getRoot().getChildren();
      k[20].insertAfter(k[5]);
    },
    type: ['p4', 'p5', 'p6', 'p20', 'p21'],
  },
  'a paragraph moved far down, its neighbours typed in': {
    $edit: $farEnter,
    skip: () => {
      const k = $getRoot().getChildren();
      k[20].insertAfter(k[5]);
    },
    type: ['p4', 'p6', 'p20', 'p21'],
  },
  'a paragraph removed, its neighbours typed in': {
    $edit: $farEnter,
    skip: () => {
      $getRoot().getChildren()[5].remove();
    },
    type: ['p4', 'p6'],
  },
  'two paragraphs of a table cell swapped, all typed in': {
    $edit: () => {
      const cell = $cell();
      $enterAtStartOf(cell.getLastChild() as ElementNode);
    },
    skip: () => {
      const cell = $cell();
      const k = cell.getChildren();
      k[2].insertAfter(k[1]);
    },
    table: true,
    type: ['c0', 'c1', 'c2', 'c3'],
  },
  'two paragraphs swapped, all typed in': {
    $edit: $farEnter,
    skip: () => {
      const k = $getRoot().getChildren();
      k[2].insertAfter(k[1]);
    },
    type: ['p0', 'p1', 'p2', 'p3'],
  },
};

async function run(windowed: boolean, c: Case) {
  STRUCTURE_WINDOW.enabled = windowed;
  farEnters = 0;
  // The same block ids in both runs (LEXICAL_Y_BLOCK_ID=1).
  let seed = 12345;
  const random = vi
    .spyOn(globalThis.crypto, 'getRandomValues')
    .mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      const bytes = new Uint8Array(array!.buffer);
      for (let i = 0; i < bytes.length; i++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        bytes[i] = seed >>> 24;
      }
      return array;
    });
  try {
    const t = await setup(() => {
      for (let i = 0; i < 30; i++) {
        $getRoot().append($p(`p${i}`));
        if (c.table === true && i === 15) {
          const cell = $createTableCellNode();
          for (let j = 0; j < 12; j++) {
            cell.append($p(`c${j}`));
          }
          $getRoot().append(
            $createTableNode().append($createTableRowNode().append(cell)),
          );
        }
      }
    });
    // A structural write settles the container first.
    t.a.update(c.$edit);
    t.a.editor.update(c.skip, {discrete: true, tag: SKIP_COLLAB_TAG});
    for (const name of c.type) {
      t.a.update(() => $typeAtEnd(name));
    }
    t.a.update(c.$edit);
    await t.sync();
    const reader = await freshReader(t.a);
    return {
      a: t.a.describe(),
      b: t.b.describe(),
      fresh: reader.describe(),
      state: Buffer.from(Y.encodeStateAsUpdate(t.a.doc)).toString('hex'),
      warnings: [...t.a.warnings, ...t.b.warnings, ...reader.warnings],
    };
  } finally {
    STRUCTURE_WINDOW.enabled = true;
    random.mockRestore();
  }
}

for (const [name, c] of Object.entries(CASES)) {
  test(`${name}: the next structural write writes what the skipped commit changed`, async () => {
    const whole = await run(false, c);
    const windowed = await run(true, c);
    // The peers and a client that loads the document show the author's.
    expect(windowed.b).toBe(windowed.a);
    expect(windowed.fresh).toBe(windowed.a);
    expect(windowed.warnings).toEqual([]);
    // And the document holds what the whole write stores.
    expect(windowed.b).toBe(whole.b);
    expect(windowed.state).toBe(whole.state);
  }, 60_000);
}
