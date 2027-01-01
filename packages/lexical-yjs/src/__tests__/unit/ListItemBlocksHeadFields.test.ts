/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// What an item's line carries (alignment, direction, NodeState, text format)
// set on its head again and again, in collab v1 and v2: the head is stored
// as the item's own content (it has no shared type of its own), so the item
// must take each value, and a peer and a fresh client (a reload) must read
// the item with the latest value and the head with defaults, writing nothing.

import {
  $createListItemNode,
  $createListNode,
  $getListItemHead,
  $isListItemNode,
  type ListItemNode,
} from '@lexical/list';
import {$createQuoteNode} from '@lexical/rich-text';
import {allowListItemBlocks__EXPERIMENTAL} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $isElementNode,
  $setState,
  createState,
  type ElementFormatType,
  FORMAT_ELEMENT_COMMAND,
  type TextFormatType,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {Network, type Peer} from './utils/listItemBlocksPeers';

const mark = createState('listItemBlocksHeadFieldsMark', {
  parse: v => (typeof v === 'string' ? v : ''),
});

let network: Network | null = null;
afterEach(() => {
  if (network !== null) {
    network.dispose();
    network = null;
  }
});

function $item(): ListItemNode {
  const list = $getRoot().getFirstChild();
  const item = $isElementNode(list) ? list.getFirstChild() : null;
  if (!$isListItemNode(item)) {
    throw new Error('Expected an item');
  }
  return item;
}

interface LineFields {
  format: ElementFormatType;
  dir: string | null;
  mark: string;
  textFormat: number;
}

/** The item's line fields, and its head's. */
function fieldsOf(peer: Peer): {head: LineFields; item: LineFields} {
  peer.flush();
  return peer.editor.read(() => {
    const item = $item();
    const head = $getListItemHead(item);
    if (head === null) {
      throw new Error('Expected a head');
    }
    const of = (node: typeof item | typeof head): LineFields => ({
      dir: node.getDirection(),
      format: node.getFormatType(),
      mark: $getState(node, mark),
      textFormat: node.getTextFormat(),
    });
    return {head: of(head), item: of(item)};
  });
}

type Step = {
  name: string;
  $run?: () => void;
  run?: (peer: Peer) => void;
  item: Partial<LineFields>;
};

const SEQUENCES: Record<string, {emptyHead?: boolean; steps: Step[]}> = {
  'FORMAT_ELEMENT_COMMAND center, right, left, then none': {
    steps: (['center', 'right', 'left', ''] as const).map(format => ({
      item: {format},
      name: `format ${format || "''"}`,
      run: (peer: Peer) => {
        peer.update(() => {
          $getListItemHead($item())!.selectEnd();
        });
        peer.editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, format);
        peer.flush();
      },
    })),
  },
  'a NodeState key x, then y, on the head': {
    steps: ['x', 'y'].map(value => ({
      $run: () => {
        $setState($getListItemHead($item())!, mark, value);
      },
      item: {mark: value},
      name: `state ${value}`,
    })),
  },
  'direction rtl, ltr, rtl on the head': {
    steps: (['rtl', 'ltr', 'rtl'] as const).map(dir => ({
      $run: () => {
        $getListItemHead($item())!.setDirection(dir);
      },
      item: {dir},
      name: `direction ${dir}`,
    })),
  },
  'text format set twice on an empty head': {
    emptyHead: true,
    steps: (['bold', 'italic'] as TextFormatType[]).map((format, i) => ({
      $run: () => {
        $getListItemHead($item())!.setTextFormat(i === 0 ? 1 : 2);
      },
      item: {textFormat: i === 0 ? 1 : 2},
      name: `text format ${format}`,
    })),
  },
};

const DEFAULT_HEAD = {dir: null, format: '', mark: ''};

for (const version of [1, 2] as const) {
  for (const marked of [false, true]) {
    describe(`collab v${version}, ${marked ? 'marked' : 'unmarked'} document: an item's line fields set on its head again`, () => {
      for (const [name, {emptyHead, steps}] of Object.entries(SEQUENCES)) {
        for (const ids of [
          [1, 2],
          [2, 1],
        ]) {
          test(`${name} (ids ${ids})`, () => {
            network = new Network(version);
            const net = network;
            const a = net.add('a', {blocks: true, clientID: ids[0]});
            if (marked) {
              allowListItemBlocks__EXPERIMENTAL(a.sharedRoot);
            }
            a.update(() => {
              const head = $createParagraphNode();
              if (!emptyHead) {
                head.append($createTextNode('a'));
              }
              $getRoot()
                .clear()
                .append(
                  $createListNode('bullet').append(
                    $createListItemNode().splice(0, 0, [
                      head,
                      ...(marked
                        ? [$createQuoteNode().append($createTextNode('q'))]
                        : []),
                    ]),
                    $createListItemNode().append(
                      $createParagraphNode().append($createTextNode('b')),
                    ),
                  ),
                );
            });
            const b = net.add('b', {blocks: true, clientID: ids[1]});
            net.sync();
            let expected: LineFields = fieldsOf(a).item;
            for (const [n, step] of steps.entries()) {
              if (step.run !== undefined) {
                step.run(a);
              } else {
                a.update(step.$run!);
              }
              net.sync();
              expected = {...expected, ...step.item};
              const fresh = net.add(`f${n}`, {blocks: true});
              net.sync();
              for (const [who, peer] of [
                ['a', a],
                ['b', b],
                ['fresh', fresh],
              ] as const) {
                const {item, head} = fieldsOf(peer);
                expect({item, step: step.name, who}).toEqual({
                  item: expected,
                  step: step.name,
                  who,
                });
                // The head has defaults; its text format is the item's.
                expect({head, step: step.name, who}).toEqual({
                  head: {...DEFAULT_HEAD, textFormat: expected.textFormat},
                  step: step.name,
                  who,
                });
              }
              expect(fresh.localYjsUpdates).toBe(0);
              expect(b.reactiveYjsUpdates).toBe(0);
            }
          });
        }
      }
    });
  }
}
