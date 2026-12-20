/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Two clients whose list items hold blocks in the two shapes (see
// listItemBlocks.ts) editing one room: A (meta/lexical#10141's body node)
// and A′ (`BlockListItemNode`, written B here). Each case has one client
// edit an item while the other types (or edits) concurrently, then syncs;
// the result is compared with the same edits by two clients of the editing
// client's shape. A client's edits use its own shape's paths: core's
// selection edits and the list item's own Enter, tree edits where a command
// is not part of this repository, and D147's rule at the boundary of an
// item's text and its blocks (the caret moves, no text crosses).

import {
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
  $isListNode,
  BlockListItemNode,
  type ListItemNode,
  type ListNode,
  registerList,
} from '@lexical/list';
import {$createHeadingNode} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  type ElementNode,
  type LexicalNode,
  type TextNode,
} from 'lexical';

import {
  describeNode,
  freshReader,
  type NodeEntry,
  type Peer,
  type Setup,
  setup,
} from './harness';
import {
  $createTestListItemBodyNode,
  $isTestListItemBodyNode,
  A_NODES,
  BLOCK_ITEM_NODES,
} from './listItemBlocks';
import {misLinkedItems} from './structure';

/** A: #10141's items (text, then a body node); B: A′ items (a head, then blocks). */
export type Shape = 'A' | 'B';

export const SHAPE_NODES: Record<Shape, readonly NodeEntry[]> = {
  A: A_NODES,
  B: BLOCK_ITEM_NODES,
};

export function shapeOf(peer: Peer): Shape {
  const info = peer.editor._nodes.get('listitem');
  return info !== undefined && info.klass === BlockListItemNode ? 'B' : 'A';
}

type BlockSpec = ['p' | 'h' | 'l', string];
export type ItemSpec = {text: string; blocks?: BlockSpec[]; indent?: number};
export type ListSpec = {
  type: 'bullet' | 'number' | 'check';
  items: ItemSpec[];
};

const $mk = ([k, s]: BlockSpec): ElementNode =>
  k === 'h'
    ? $createHeadingNode('h2').append($createTextNode(s))
    : k === 'l'
      ? $createListNode('bullet').append(
          $createListItemNode().append($createTextNode(s)),
        )
      : $createParagraphNode().append($createTextNode(s));

function $buildItem(shape: Shape, it: ItemSpec): ListItemNode {
  const li = $createListItemNode();
  const blocks = (it.blocks || []).map($mk);
  if (shape === 'A') {
    if (it.text) {
      li.append($createTextNode(it.text));
    }
    if (blocks.length) {
      li.append($createTestListItemBodyNode().append(...blocks));
    }
  } else {
    const head = $createParagraphNode();
    if (it.text) {
      head.append($createTextNode(it.text));
    }
    li.splice(0, li.getChildrenSize(), [head, ...blocks]);
  }
  return li;
}

/** Build `spec` as a list of `shape`'s items, as the root's only child. */
export function $buildList(shape: Shape, spec: ListSpec): void {
  const list = $createListNode(spec.type);
  $getRoot().append(list);
  for (const it of spec.items) {
    const li = $buildItem(shape, it);
    list.append(li);
    if (it.indent) {
      li.setIndent(it.indent);
    }
  }
}

const $list = () => $getRoot().getFirstChildOrThrow() as ListNode;

/** The list's items that are not only a nesting level, in order. */
export function $items(): ListItemNode[] {
  const out: ListItemNode[] = [];
  const walk = (l: ListNode) => {
    for (const c of l.getChildren()) {
      const li = c as ListItemNode;
      const f = li.getFirstChild();
      if ($isListNode(f)) {
        walk(f);
      } else {
        out.push(li);
      }
    }
  };
  walk($list());
  return out;
}

export function $textOf(s: string): TextNode {
  const t = $getRoot()
    .getAllTextNodes()
    .find(x => x.getTextContent().includes(s));
  if (!t) {
    throw new Error('no text ' + s);
  }
  return t;
}

/** The nodes of an item's own text: A: its inline children; B: its head's. */
export function $labelNodes(shape: Shape, li: ListItemNode): LexicalNode[] {
  if (shape === 'A') {
    const out: LexicalNode[] = [];
    for (const c of li.getChildren()) {
      if ($isTestListItemBodyNode(c) || $isListNode(c)) {
        break;
      }
      out.push(c);
    }
    return out;
  }
  const head = li.getFirstChild();
  return $isElementNode(head) && !$isListNode(head) ? head.getChildren() : [];
}

/** An item's blocks: A: its bodies' children; B: the children after its head. */
export function $blocks(shape: Shape, li: ListItemNode): ElementNode[] {
  if (shape === 'A') {
    return li
      .getChildren()
      .filter($isTestListItemBodyNode)
      .flatMap(b => b.getChildren()) as ElementNode[];
  }
  return li.getChildren().slice(1) as ElementNode[];
}

function $addBlock(shape: Shape, li: ListItemNode, b: ElementNode): void {
  if (shape === 'A') {
    const bodies = li.getChildren().filter($isTestListItemBodyNode);
    const body = bodies[bodies.length - 1];
    if (body !== undefined) {
      body.append(b);
    } else {
      li.append($createTestListItemBodyNode().append(b));
    }
  } else {
    li.append(b);
  }
}

/**
 * A reading of the document that does not depend on the shape:
 * `li[text | blocks]`. Inline content after an A body reads as the
 * paragraph an A′ reader makes of it.
 */
export function $canonical(shape: Shape): string {
  const item = (li: ListItemNode): string => {
    const f = li.getFirstChild();
    if ($isListNode(f) && f.getNextSibling() === null) {
      return 'nest(' + list(f) + ')';
    }
    const chk =
      li.getChecked() === undefined ? '' : li.getChecked() ? '[x]' : '[ ]';
    let text: string;
    const bl: string[] = [];
    const show = (n: LexicalNode) =>
      $isTextNode(n) ? n.getTextContent() : describeNode(n);
    if (shape === 'A') {
      const kids = li.getChildren();
      let i = 0;
      const run: LexicalNode[] = [];
      for (
        ;
        i < kids.length &&
        !$isTestListItemBodyNode(kids[i]) &&
        !$isListNode(kids[i]);
        i++
      ) {
        run.push(kids[i]);
      }
      text = run.map(show).join('');
      let later: LexicalNode[] = [];
      const flush = () => {
        if (later.length) {
          bl.push(`paragraph(${later.map(describeNode).join(' ')})`);
        }
        later = [];
      };
      for (; i < kids.length; i++) {
        const k = kids[i];
        if ($isTestListItemBodyNode(k)) {
          flush();
          bl.push(...k.getChildren().map(block));
        } else if ($isListNode(k)) {
          flush();
          bl.push(list(k));
        } else {
          later.push(k);
        }
      }
      flush();
    } else {
      text = $labelNodes(shape, li).map(show).join('');
      bl.push(...$blocks(shape, li).map(block));
    }
    return `li${chk}[${JSON.stringify(text)}${
      bl.length ? ' | ' + bl.join(' ') : ''
    }]`;
  };
  // A list in an item's blocks reads as the same list in either shape.
  const block = (n: LexicalNode): string =>
    $isListNode(n) ? `[${list(n)}]` : describeNode(n);
  const list = (l: ListNode): string =>
    `${l.getListType()}:` +
    l
      .getChildren()
      .map(c => item(c as ListItemNode))
      .join(' ');
  return $getRoot()
    .getChildren()
    .map(c => ($isListNode(c) ? list(c) : describeNode(c)))
    .join(' / ');
}

/** Put the caret at `node`'s end (a text node, or the end of an element). */
function $caretAtEnd(node: LexicalNode): void {
  if ($isTextNode(node)) {
    node.selectEnd();
  } else if ($isElementNode(node)) {
    node.selectEnd();
  }
}

/**
 * The edits of the cases, by name, for a client of `shape`. Each runs in an
 * update of that client.
 */
export function shapeOps(shape: Shape): Record<string, () => void> {
  return {
    'add-block': () => $addBlock(shape, $items()[1], $mk(['h', 'BLOCK'])),
    'body-enter': () => {
      $textOf('body tail').select(4, 4);
      const s = $getSelection();
      if ($isRangeSelection(s)) {
        s.insertParagraph();
      }
    },
    'body-join': () => {
      const [p1, p2] = $blocks(shape, $items()[1]);
      p1.append(...p2.getChildren());
      p2.remove();
    },
    // Enter in the item's text: the list's own Enter.
    enter: () => {
      $textOf('head tail').select(4, 4);
      $handleListInsertParagraph();
    },
    join: () => {
      // Backspace at the start of item 2's text: its text joins item 1's.
      const [x, y] = $items();
      const label = $labelNodes(shape, y);
      if (shape === 'A') {
        const body = x.getChildren().find($isTestListItemBodyNode);
        for (const n of label) {
          if (body) {
            body.insertBefore(n);
          } else {
            x.append(n);
          }
        }
      } else {
        (x.getFirstChild() as ElementNode).append(...label);
      }
      y.remove();
    },
    // An edit of the item itself (its transform runs).
    'mark-item': () => {
      $items()[1].markDirty();
    },
    outdent: () => $items()[1].setIndent(0),
    'remove-last-block': () => $blocks(shape, $items()[1]).at(-1)!.remove(),
    // Backspace at the start of the first block (D147): the caret moves to
    // the end of the item's text, nothing is written.
    'seam-back': () => {
      if (shape === 'B') {
        // Core's own Backspace, which keeps D147 at a head's boundary.
        $blocks(shape, $items()[1])[0].selectStart();
        const s = $getSelection();
        if ($isRangeSelection(s)) {
          s.deleteCharacter(true);
        }
        return;
      }
      const li = $items()[1];
      const label = $labelNodes(shape, li);
      const last = label[label.length - 1];
      if (last !== undefined) {
        $caretAtEnd(last);
      }
    },
    // Forward Delete at the end of the item's text (D147): the caret moves
    // to the start of the first block, nothing is written.
    'seam-del': () => {
      if (shape === 'B') {
        // Core's own forward Delete (see seam-back).
        ($items()[1].getFirstChild() as ElementNode).selectEnd();
        const s = $getSelection();
        if ($isRangeSelection(s)) {
          s.deleteCharacter(false);
        }
        return;
      }
      const first = $blocks(shape, $items()[1])[0];
      first.selectStart();
    },
    // A client that merges across the boundary instead (not D147): the
    // first block's text joins the item's text.
    'seam-merge': () => {
      const li = $items()[1];
      const first = $blocks(shape, li)[0];
      const children = first.getChildren();
      if (shape === 'A') {
        const body = li.getChildren().find($isTestListItemBodyNode)!;
        for (const c of children) {
          body.insertBefore(c);
        }
        first.remove();
        if (body.isEmpty()) {
          body.remove();
        }
      } else {
        (li.getFirstChild() as ElementNode).append(...children);
        first.remove();
      }
    },
    tab: () => $items()[1].setIndent(1),
    'touch-body1': () => {
      const t = $items()[1].getAllTextNodes()[1];
      t.select(2, 2).insertText('1');
    },
    'touch-body2': () => {
      const t = $items()[1].getAllTextNodes().at(-1)!;
      t.select(2, 2).insertText('2');
    },
    'touch-last': () => {
      const its = $items();
      const t = its[its.length - 1].getAllTextNodes().at(-1)!;
      t.select(t.getTextContentSize(), t.getTextContentSize()).insertText('#');
    },
    'type-change': () => $list().setListType('number'),
  };
}

export function $type(target: string, at = 7, text = '!'): void {
  $textOf(target).select(at, at).insertText(text);
}

export type Config = 'default' | 'registerList' | 'blockIds' | 'gc';

export const CONFIGS: readonly Config[] = [
  'default',
  'registerList',
  'blockIds',
  'gc',
];

/** Two peers of `shapes`, peer 0 seeding `spec` in its own shape. */
export async function mixedPair(
  shapes: [Shape, Shape],
  ids: [number, number],
  spec: ListSpec,
  config: Config = 'default',
): Promise<Setup> {
  const t = await setup(() => $buildList(shapes[0], spec), {
    gc: config === 'gc' ? true : undefined,
    ids,
    peerNodes: shapes.map(s => SHAPE_NODES[s]),
    prepare:
      config === 'registerList'
        ? editor => {
            registerList(editor);
          }
        : undefined,
    withBlockIds: config === 'blockIds' ? true : undefined,
  });
  return t;
}

/** Writes a peer makes that are not a remote update's (counted from now). */
export function countLocalWrites(peer: Peer): () => number {
  let n = 0;
  const off = (update: Uint8Array, origin: unknown) => {
    if (origin !== peer.net && origin !== 'load') {
      n++;
    }
    void update;
  };
  peer.doc.on('update', off);
  return () => {
    peer.doc.off('update', off);
    return n;
  };
}

export function storedJSON(peer: Peer): string {
  return JSON.stringify(peer.doc.get('lexical-y').toJSON(), (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

export function stateVectorOf(peer: Peer): string {
  return JSON.stringify(
    [...Y.decodeStateVector(Y.encodeStateVector(peer.doc)).entries()].sort(),
  );
}

export function problemsOf(peer: Peer): string[] {
  return [
    ...peer.errors.map(e => 'error: ' + String(e)),
    ...peer.warnings
      .filter(
        w => w.includes('self-check') || w.includes('could not be written'),
      )
      .map(w => 'warning: ' + w),
    ...misLinkedItems(peer.doc).map(m => 'mislinked: ' + JSON.stringify(m)),
  ];
}

/** Open `from`'s document in a fresh client of `shape`. */
export async function openFresh(
  from: Peer,
  shape: Shape,
): Promise<{canonical: string; writes: number; problems: string[]}> {
  const sv = stateVectorOf(from);
  const fresh = await freshReader(from, SHAPE_NODES[shape]);
  const writes = stateVectorOf(fresh) === sv ? 0 : 1;
  const canonical = fresh.read(() => $canonical(shape));
  const problems = problemsOf(fresh);
  fresh.stop();
  return {canonical, problems, writes};
}

export function canonicalOf(peer: Peer): string {
  return peer.read(() => $canonical(shapeOf(peer)));
}
