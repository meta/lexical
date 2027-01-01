/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Two clients editing list items that hold blocks (`BlockListItemNode`): the
// lists, the edits and the readings of ListItemBlocksRaces.test.ts.

import {
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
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
  type Peer,
  type Setup,
  setup,
} from './harness';
import {BLOCK_ITEM_NODES} from './listItemBlocks';
import {misLinkedItems} from './structure';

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

function $buildItem(it: ItemSpec): ListItemNode {
  const li = $createListItemNode();
  const head = $createParagraphNode();
  if (it.text) {
    head.append($createTextNode(it.text));
  }
  li.splice(0, li.getChildrenSize(), [head, ...(it.blocks || []).map($mk)]);
  return li;
}

/** Build `spec` as a list, as the root's only child. */
export function $buildList(spec: ListSpec): void {
  const list = $createListNode(spec.type);
  $getRoot().append(list);
  for (const it of spec.items) {
    const li = $buildItem(it);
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

/** The nodes of an item's own text: its head's. */
export function $labelNodes(li: ListItemNode): LexicalNode[] {
  const head = li.getFirstChild();
  return $isElementNode(head) && !$isListNode(head) ? head.getChildren() : [];
}

/** An item's blocks: the children after its head. */
export function $blocks(li: ListItemNode): ElementNode[] {
  return li.getChildren().slice(1) as ElementNode[];
}

/** A short reading of the document: `li[text | blocks]`. */
export function $canonical(): string {
  const item = (li: ListItemNode): string => {
    const f = li.getFirstChild();
    if ($isListNode(f) && f.getNextSibling() === null) {
      return 'nest(' + list(f) + ')';
    }
    const chk =
      li.getChecked() === undefined ? '' : li.getChecked() ? '[x]' : '[ ]';
    const text = $labelNodes(li)
      .map(n => ($isTextNode(n) ? n.getTextContent() : describeNode(n)))
      .join('');
    const bl = $blocks(li).map(block);
    return `li${chk}[${JSON.stringify(text)}${
      bl.length ? ' | ' + bl.join(' ') : ''
    }]`;
  };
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

/** The edits of the cases, by name. Each runs in an update of a client. */
export const OPS: Record<string, () => void> = {
  'add-block': () => $items()[1].append($mk(['h', 'BLOCK'])),
  'body-enter': () => {
    $textOf('body tail').select(4, 4);
    const s = $getSelection();
    if ($isRangeSelection(s)) {
      s.insertParagraph();
    }
  },
  'body-join': () => {
    const [p1, p2] = $blocks($items()[1]);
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
    (x.getFirstChild() as ElementNode).append(...$labelNodes(y));
    y.remove();
  },
  outdent: () => $items()[1].setIndent(0),
  'remove-last-block': () => $blocks($items()[1]).at(-1)!.remove(),
  // Backspace at the start of the first block, and forward Delete at the
  // end of the head: core joins the two paragraphs (D152).
  'seam-back': () => {
    $blocks($items()[1])[0].selectStart();
    const s = $getSelection();
    if ($isRangeSelection(s)) {
      s.deleteCharacter(true);
    }
  },
  'seam-del': () => {
    ($items()[1].getFirstChild() as ElementNode).selectEnd();
    const s = $getSelection();
    if ($isRangeSelection(s)) {
      s.deleteCharacter(false);
    }
  },
  tab: () => $items()[1].setIndent(1),
  'touch-last': () => {
    const its = $items();
    const t = its[its.length - 1].getAllTextNodes().at(-1)!;
    t.select(t.getTextContentSize(), t.getTextContentSize()).insertText('#');
  },
  'type-change': () => $list().setListType('number'),
};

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

/** Two peers, peer 0 seeding `spec`. */
export function pair(
  ids: [number, number],
  spec: ListSpec,
  config: Config = 'default',
): Promise<Setup> {
  return setup(() => $buildList(spec), {
    gc: config === 'gc' ? true : undefined,
    ids,
    nodes: BLOCK_ITEM_NODES,
    prepare:
      config === 'registerList'
        ? editor => {
            registerList(editor);
          }
        : undefined,
    withBlockIds: config === 'blockIds' ? true : undefined,
  });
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

/** Open `from`'s document in a fresh client. */
export async function openFresh(
  from: Peer,
): Promise<{canonical: string; writes: number; problems: string[]}> {
  const sv = stateVectorOf(from);
  const fresh = await freshReader(from, BLOCK_ITEM_NODES);
  const writes = stateVectorOf(fresh) === sv ? 0 : 1;
  const canonical = canonicalOf(fresh);
  const problems = problemsOf(fresh);
  fresh.stop();
  return {canonical, problems, writes};
}

export function canonicalOf(peer: Peer): string {
  return peer.read(() => $canonical());
}
