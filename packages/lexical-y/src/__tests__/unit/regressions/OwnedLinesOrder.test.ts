/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Blocks of a list item that other items are stored between (D150), names an
// undo takes away, and random sessions of three people that neither lose nor
// repeat text. LEXICAL_Y_OWNED_SEEDS and LEXICAL_Y_OWNED_FIRST choose seeds.

import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {$createHeadingNode} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  ElementNode,
  ParagraphNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {
  expectConverged,
  freshReader,
  NODES,
  type Peer,
  setup,
} from '../../utils/harness';
import {BLOCK_ITEM_NODES} from '../../utils/listItemBlocks';
import {$textOf} from '../../utils/listItemOps';

const IDS: [number, number][] = [
  [11, 22],
  [22, 11],
];
const $p = (s: string) => $createParagraphNode().append($createTextNode(s));
const $li = (s: string, ...blocks: ElementNode[]) =>
  $createListItemNode().splice(0, 0, [$p(s), ...blocks]);
const $itemOf = (s: string) =>
  $textOf(s).getParentOrThrow().getParentOrThrow() as ListItemNode;
const $enterAtStart = (s: string) => {
  $textOf(s).select(0, 0);
  const sel = $getSelection();
  if ($isRangeSelection(sel)) {
    sel.insertParagraph();
  }
};
const $joinFirst = (item: ElementNode) => {
  const head = item.getFirstChildOrThrow() as ElementNode;
  const next = head.getNextSibling();
  if ($isElementNode(next)) {
    head.append(...next.getChildren());
    next.remove();
  }
};
const textOf = (p: Peer) => p.read(() => $getRoot().getTextContent());
const count = (s: string, w: string) => s.split(w).length - 1;

describe.each(IDS)('blocks stored apart from their item (ids %o)', (...ids) => {
  test('a block shown before an item added after its own is not written again', async () => {
    const t = await setup(
      () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('First'),
            $li(
              'Head',
              $p('Body'),
              $createHeadingNode('h2').append($createTextNode('Heading')),
            ),
            $li('Last'),
          ),
        ),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    const both = async (a: () => void, b: () => void) => {
      t.offline();
      t.a.update(a);
      t.b.update(b);
      await t.sync();
      await expectConverged(t.peers);
    };
    await both(
      () => $itemOf('Head').append($p('Tail')),
      () => $itemOf('Head').insertAfter($li('X')),
    );
    await both(
      () =>
        ($itemOf('Head').getParentOrThrow() as ListNode).setListType('number'),
      () => $enterAtStart('X'),
    );
    await both(
      () => $joinFirst($itemOf('Head')),
      () => $enterAtStart('Body'),
    );
    expect(count(textOf(t.a), 'Tail')).toBe(1);
  });
  for (const before of [true, false]) {
    test(`undoing an earlier step keeps the name of a restored item (delivered before: ${before})`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $li('First'),
              $li('Head'),
              $li('Last'),
            ),
          ),
        {ids, nodes: BLOCK_ITEM_NODES},
      );
      t.a.update(() => $itemOf('Head').append($p('A')));
      t.a.binding.undoManager!.stopCapturing();
      await t.sync();
      t.offline();
      t.a.update(() => $itemOf('Head').remove());
      t.b.update(() => $itemOf('Head').append($p('B')));
      if (before) {
        await t.sync();
        t.offline();
      }
      t.a.undo();
      await t.sync();
      t.a.undo();
      await t.sync();
      await expectConverged(
        t.peers,
        'list[bullet](listitem(paragraph("First")) listitem(paragraph("Head") paragraph("B")) listitem(paragraph("Last")))',
      );
    });
  }
  test('a block added while a collaborator puts another list right after its item stays in the item', async () => {
    const t = await setup(
      () => $getRoot().append($createListNode('bullet').append($li('Head'))),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    t.offline();
    t.a.update(() => $itemOf('Head').append($p('Body')));
    t.b.update(() =>
      $getRoot().append($createListNode('number').append($li('Number'))),
    );
    await t.sync();
    await expectConverged(
      t.peers,
      'list[bullet](listitem(paragraph("Head") paragraph("Body"))) / list[number](listitem(paragraph("Number")))',
    );
    t.a.update(() => $textOf('Body').select(4, 4).insertText('!'));
    await t.sync();
    await expectConverged(t.peers);
  });

  // `Between` was added after `Head` while `Cell` was added to it, so `Cell`
  // is stored after `Between`.
  const displacedRoom = async () => {
    const t = await setup(
      () =>
        $getRoot().append(
          $p('Before'),
          $createListNode('bullet').append($li('Head', $p('Own')), $li('Last')),
        ),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    t.offline();
    t.a.update(() => $itemOf('Head').append($p('Cell')));
    t.b.update(() => $itemOf('Head').insertAfter($li('Between')));
    await t.sync();
    await expectConverged(t.peers);
    t.offline();
    return t;
  };
  for (const target of ['Cell', 'Between']) {
    test(`moving a paragraph past the list writes nothing of the list again, while a collaborator types in ${target}`, async () => {
      const t = await displacedRoom();
      t.a.update(() => $getRoot().append($getRoot().getFirstChildOrThrow()));
      t.b.update(() => $textOf(target).select(2, 2).insertText('!'));
      await t.sync();
      const typed = target.slice(0, 2) + '!' + target.slice(2);
      await expectConverged(
        t.peers,
        'list[bullet](listitem(paragraph("Head") paragraph("Own") paragraph("Cell")) listitem(paragraph("Between")) listitem(paragraph("Last"))) / paragraph("Before")'.replace(
          target,
          typed,
        ),
      );
    });
  }
  test('moving a block within its item keeps the item stored between, and what a collaborator types in it', async () => {
    const t = await displacedRoom();
    t.a.update(() => {
      const own = $textOf('Own').getParentOrThrow();
      own.insertBefore($textOf('Cell').getParentOrThrow());
    });
    t.b.update(() => $textOf('Between').select(2, 2).insertText('!'));
    await t.sync();
    await expectConverged(t.peers);
    expect(count(textOf(t.a), 'Be!tween')).toBe(1);
    expect(t.a.describe()).toContain(
      'listitem(paragraph("Head") paragraph("Cell") paragraph("Own"))',
    );
  });

  test('a block replaced by a new one that starts with new text keeps its place, and what a collaborator types in it', async () => {
    const t = await displacedRoom();
    t.a.update(() => {
      const cell = $textOf('Cell').getParentOrThrow();
      const children = cell.getChildren();
      const heading = $createHeadingNode('h2').append(
        $createTextNode('NEW').setFormat('italic'),
        ...children,
      );
      cell.replace(heading);
    });
    t.b.update(() => $textOf('Cell').select(2, 2).insertText('!'));
    await t.sync();
    await expectConverged(t.peers);
    expect(textOf(t.a)).toContain('NEWCe!ll');
  });

  test('a block replaced by a new one that also takes the text of a paragraph outside keeps its place', async () => {
    const t = await displacedRoom();
    t.a.update(() => {
      const before = $textOf('Before').setFormat('italic').getParentOrThrow();
      const cell = $textOf('Cell').getParentOrThrow();
      const children = [...before.getChildren(), ...cell.getChildren()];
      cell.replace($createHeadingNode('h2').append(...children));
      before.remove();
    });
    t.b.update(() => $textOf('Cell').select(2, 2).insertText('!'));
    await t.sync();
    await expectConverged(t.peers);
    expect(textOf(t.a)).toContain('BeforeCe!ll');
  });

  // Known limit (D153, 7): the paragraph is stored after the item added
  // between, so each join writes it again.
  test('two people join the same paragraph at once, an item stored between: its text shows twice', async () => {
    const t = await setup(
      () => $getRoot().append($createListNode('bullet').append($li('Head'))),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    t.offline();
    t.a.update(() => $itemOf('Head').append($p('Body')));
    t.b.update(() => $itemOf('Head').insertAfter($li('Between')));
    await t.sync();
    await expectConverged(t.peers);
    t.offline();
    for (const p of t.peers) {
      p.update(() => $joinFirst($itemOf('Head')));
    }
    await t.sync();
    await expectConverged(t.peers);
    expect([1, 2]).toContain(count(textOf(t.a), 'Body'));
    expect(count(textOf(t.a), 'Between')).toBe(1);
  });
});

class CardNode extends ElementNode {
  $config() {
    return this.config('owned-lines-card', {
      children: 'block',
      extends: ElementNode,
      head: {klass: ParagraphNode},
    });
  }
  isShadowRoot(): true {
    return true;
  }
}
test('another class with a head does not open the document to an editor whose items hold no blocks', async () => {
  const t = await setup(
    () =>
      $getRoot().append(
        $createListNode('bullet').append($li('Head', $p('Body'))),
      ),
    {nodes: BLOCK_ITEM_NODES},
  );
  const r = await freshReader(t.a, [...NODES, CardNode]);
  const bytes = Y.encodeStateAsUpdate(r.doc);
  expect(r.binding.status).toBe('readonly');
  r.update(() => $getRoot().append($p('more')));
  expect(Y.encodeStateAsUpdate(r.doc)).toEqual(bytes);
});
class NoteNode extends ElementNode {
  $config() {
    return this.config('owned-lines-note', {
      children: 'inline',
      extends: ElementNode,
    });
  }
}
class BlockNoteNode extends NoteNode {
  $config() {
    return this.config('owned-lines-note', {
      children: 'block',
      extends: NoteNode,
      head: {klass: ParagraphNode},
    });
  }
  isShadowRoot(): true {
    return true;
  }
}
class NotesNode extends ElementNode {
  $config() {
    return this.config('owned-lines-notes', {
      children: [NoteNode],
      extends: ElementNode,
      mergeAdjacent: {by: ['format']},
    });
  }
}
test('nor does another group whose items hold blocks', async () => {
  const t = await setup(
    () =>
      $getRoot().append(
        $createListNode('bullet').append($li('Head', $p('Body'))),
      ),
    {nodes: BLOCK_ITEM_NODES},
  );
  const r = await freshReader(t.a, [
    ...NODES,
    NoteNode,
    {
      replace: NoteNode,
      with: () => new BlockNoteNode(),
      withKlass: BlockNoteNode,
    },
    NotesNode,
  ]);
  const bytes = Y.encodeStateAsUpdate(r.doc);
  expect(r.binding.status).toBe('readonly');
  r.update(() => $getRoot().append($p('more')));
  expect(Y.encodeStateAsUpdate(r.doc)).toEqual(bytes);
});
test('a document whose first list item already holds a block stays open, and its undo works', async () => {
  for (const gc of [true, false]) {
    const t = await setup(() => $getRoot().append($p('Top')), {
      gc,
      nodes: BLOCK_ITEM_NODES,
    });
    t.a.update(() =>
      $getRoot().append(
        $createListNode('bullet').append($li('Head', $p('Body'))),
      ),
    );
    await t.sync();
    await expectConverged(t.peers);
    for (const p of [...t.peers, await freshReader(t.a)]) {
      expect(p.binding.status).toBe('active');
    }
    t.b.update(() => $textOf('Body').select(4, 4).insertText('!'));
    await t.sync();
    await expectConverged(t.peers);
    expect(t.a.describe()).toContain('paragraph("Body!")');
    t.b.undo();
    t.a.undo();
    await t.sync();
    await expectConverged(t.peers, 'paragraph("Top")');
  }
});
test('an editor that holds blocks in items of one type only opens a document with both read only', async () => {
  const NOTES = [
    NoteNode,
    {
      replace: NoteNode,
      with: () => new BlockNoteNode(),
      withKlass: BlockNoteNode,
    },
    NotesNode,
  ];
  const t = await setup(
    () =>
      $getRoot().append(
        $create(NotesNode).append(
          $create(NoteNode).splice(0, 0, [$p('Note'), $p('Note body')]),
        ),
        $createListNode('bullet').append($li('Head', $p('Body'))),
      ),
    {nodes: [...BLOCK_ITEM_NODES, ...NOTES]},
  );
  expect((await freshReader(t.a)).binding.status).toBe('active');
  for (const nodes of [
    [...NODES, ...NOTES],
    [...BLOCK_ITEM_NODES, NoteNode, NotesNode],
  ]) {
    const r = await freshReader(t.a, nodes);
    const bytes = Y.encodeStateAsUpdate(r.doc);
    expect(r.binding.status).toBe('readonly');
    r.update(() => $getRoot().append($p('more')));
    expect(Y.encodeStateAsUpdate(r.doc)).toEqual(bytes);
  }
});
test('a document that does not say which items hold blocks opens read only', async () => {
  const t = await setup(
    () =>
      $getRoot().append(
        $createListNode('bullet').append($li('Head', $p('Body'))),
      ),
    {nodes: BLOCK_ITEM_NODES},
  );
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(t.a.doc));
  const root = doc.get('lexical-y');
  expect(root.getAttr('lexical-y-owned-lines:listitem')).toBe(true);
  root.deleteAttr('lexical-y-owned-lines:listitem');
  t.a.doc.transact(
    () => Y.applyUpdate(t.a.doc, Y.encodeStateAsUpdate(doc)),
    'load',
  );
  const r = await freshReader(t.a);
  const bytes = Y.encodeStateAsUpdate(r.doc);
  expect(r.binding.status).toBe('readonly');
  r.update(() => $getRoot().append($p('more')));
  expect(Y.encodeStateAsUpdate(r.doc)).toEqual(bytes);
});
test('a stored name that is no string reads as none', async () => {
  for (const bad of [null, 42, false]) {
    const t = await setup(
      () =>
        $getRoot().append(
          $createListNode('bullet').append($li('Head', $p('Body'))),
        ),
      {nodes: BLOCK_ITEM_NODES},
    );
    const doc = new Y.Doc({gc: false});
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(t.a.doc));
    let it = (doc.get('lexical-y') as unknown as {_start: Y.Item | null})
      ._start;
    let name = '';
    for (; it !== null; it = it.right) {
      const y = (it.content as unknown as {type?: Y.Node}).type;
      if (y !== undefined && y.getAttr('g') !== undefined) {
        name = `${it.id.client}:${it.id.clock}`;
        y.setAttr('headId', bad as never);
      } else if (y !== undefined && y.getAttr('owner') !== undefined) {
        y.setAttr('owner', name as never);
      }
    }
    const r = await setup(() => {}, {
      nodes: BLOCK_ITEM_NODES,
      state: Y.encodeStateAsUpdate(doc),
    });
    expect(r.a.describe()).toBe(
      'list[bullet](listitem(paragraph("Head") paragraph("Body")))',
    );
  }
});

// Three people, overlapping edits with late delivery. Every text is unique and
// no edit deletes text, so a loss or a copy shows.
const SEEDS = Number(process.env.LEXICAL_Y_OWNED_SEEDS ?? 60);
const FIRST = Number(process.env.LEXICAL_Y_OWNED_FIRST ?? 1);
const rng = (seed: number) => {
  let s = (seed * 2654435761) >>> 0;
  return (n: number) => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0;
    return s % n;
  };
};
test('random sessions neither lose nor copy text', async () => {
  const bad: string[] = [];
  for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
    const r = rng(seed);
    const ids = [
      [11, 22, 33],
      [33, 11, 22],
      [22, 33, 11],
    ][seed % 3];
    const t = await setup(
      () =>
        $getRoot().append(
          $createListNode('bullet').append(
            $li('<a>'),
            $li(
              '<b>',
              $p('<c>'),
              $createHeadingNode('h2').append($createTextNode('<d>')),
            ),
            $li('<e>'),
          ),
          $p('<f>'),
        ),
      {ids, nodes: BLOCK_ITEM_NODES},
    );
    const typed = ['<a>', '<b>', '<c>', '<d>', '<e>', '<f>'];
    const log: string[] = [];
    let n = 0;
    const $items = () => {
      const out: ListItemNode[] = [];
      const w = (l: ListNode) =>
        l.getChildren().forEach(c => {
          if ($isListItemNode(c)) {
            const f = c.getFirstChild();
            if ($isListNode(f)) {
              w(f);
            } else {
              out.push(c);
            }
          }
        });
      $getRoot()
        .getChildren()
        .forEach(c => {
          if ($isListNode(c)) {
            w(c);
          }
        });
      return out;
    };
    try {
      for (let round = 0; round < 10; round++) {
        t.offline();
        let joined = false;
        for (const [i, peer] of t.peers.entries()) {
          const drawn = r(12);
          // One join a round: two of the same at once are the limit above.
          const k: number = (drawn === 5 || drawn === 6) && joined ? 0 : drawn;
          joined = joined || k === 5 || k === 6;
          const pick = r(97);
          const w = `<${seed % 10}${n++}>`;
          peer.update(() => {
            const items = $items();
            const texts = $getRoot().getAllTextNodes();
            const item = items.length > 0 ? items[pick % items.length] : null;
            const tx = texts[pick % texts.length];
            const line = tx.getParentOrThrow();
            log.push(
              `${'ABC'[i]}:${k}@${item === null ? '-' : item.getTextContent().slice(0, 12)}|${tx.getTextContent()}`,
            );
            if (item !== null && (k === 0 || k === 1)) {
              item.append($p(w));
              typed.push(w);
            } else if (item !== null && k === 2) {
              item.insertAfter($li(w));
              typed.push(w);
            } else if (item !== null && k === 3) {
              const l = item.getParentOrThrow() as ListNode;
              l.setListType(l.getListType() === 'number' ? 'bullet' : 'number');
            } else if (k === 4) {
              tx.select(0, 0);
              const s = $getSelection();
              if ($isRangeSelection(s)) {
                s.insertParagraph();
              }
            } else if (item !== null && k === 5) {
              $joinFirst(item);
            } else if (item !== null && k === 6) {
              const prev = item.getPreviousSibling();
              if ($isListItemNode(prev) && !$isListNode(prev.getFirstChild())) {
                prev.append(...item.getChildren());
                item.remove();
              }
            } else if (item !== null && k === 7) {
              item.setIndent(item.getIndent() === 0 ? 1 : 0);
            } else if (k === 8) {
              const sz = tx.getTextContentSize();
              tx.select(sz, sz).insertText(w);
              typed.push(w);
            } else if (k === 9) {
              const sz = tx.getTextContentSize();
              tx.select(sz, sz);
              const s = $getSelection();
              if ($isRangeSelection(s)) {
                s.insertParagraph();
              }
            } else if (k === 10) {
              line.insertAfter($p(w));
              typed.push(w);
            } else if (item !== null) {
              item.append($createHeadingNode('h2').append($createTextNode(w)));
              typed.push(w);
            }
          });
        }
        log.push('/');
        await t.sync();
        await expectConverged(t.peers);
        const s = textOf(t.a);
        const wrong = typed.filter(x => count(s, x) !== 1);
        if (wrong.length > 0) {
          throw new Error(
            `round ${round} ${wrong.map(x => `${x} x${count(s, x)}`).join(' ')}\n   ${t.a.describe().slice(0, 700)}`,
          );
        }
      }
    } catch (e) {
      bad.push(
        `seed ${seed} ${log.join(' ').slice(-420)}\n   ${String(e).slice(0, 900)}`,
      );
    }
    for (const p of t.peers) {
      p.stop();
    }
  }
  expect(bad).toEqual([]);
}, 900_000);
