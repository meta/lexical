/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {$createCodeNode, CodeNode} from '@lexical/code';
import {
  $getBlockById,
  $getBlockId,
  BlockIdExtension,
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {$createLinkNode, LinkNode} from '@lexical/link';
import {
  $createListItemNode,
  $createListNode,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingNode,
  QuoteNode,
} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  TableCellHeaderStates,
  TableCellNode,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  configExtension,
  defineExtension,
  type InitialEditorStateType,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {createYDoc, YCollabExtension} from '../../..';
import {readYState, seedYState} from '../../../headless';

const MIXED_NODES: Klass<LexicalNode>[] = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
  CodeNode,
  TableNode,
  TableRowNode,
  TableCellNode,
];

const idle = async () => {
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

function $buildMixedSample(): void {
  const root = $getRoot();
  const h = $createHeadingNode('h2').append($createTextNode('Title'));
  const p = $createParagraphNode().append(
    $createTextNode('Lead '),
    $createTextNode('bold').setFormat('bold'),
    $createTextNode(' '),
    $createLinkNode('https://lexical.dev').append($createTextNode('link')),
  );
  const q = $createQuoteNode().append($createTextNode('Quote line'));
  const list = $createListNode('number', 2).append(
    $createListItemNode().append($createTextNode('One')),
    $createListItemNode().append(
      $createListNode('bullet', 1).append(
        $createListItemNode().append($createTextNode('Nested')),
      ),
    ),
  );
  const code = $createCodeNode('ts').append($createTextNode('const x = 1;'));
  const table = $createTableNode().append(
    $createTableRowNode().append(
      $createTableCellNode(TableCellHeaderStates.ROW).append(
        $createParagraphNode().append($createTextNode('Header')),
      ),
      $createTableCellNode(TableCellHeaderStates.NO_STATUS).append(
        $createListNode('check', 1).append(
          $createListItemNode(true).append($createTextNode('Cell task')),
        ),
      ),
    ),
  );
  root.append(h, p, q, list, code, table);
}

function collectBlockSummary(
  editor: LexicalEditor,
): [string, string | null, string][] {
  return editor.read(() => {
    const out: [string, string | null, string][] = [];
    const $visit = (node: LexicalNode) => {
      if ($isElementNode(node)) {
        const id = $getBlockId(node);
        if (id !== null) {
          expect($getBlockById(id)?.getKey()).toBe(node.getKey());
          const domTag =
            editor.getElementByKey(node.getKey())?.tagName ?? 'NONE';
          out.push([node.getType(), id, domTag]);
        }
        for (const child of node.getChildren()) {
          $visit(child);
        }
      }
    };
    $visit($getRoot());
    return out;
  });
}

function bindDomPeer(options: {
  id: number;
  state: Uint8Array;
  $initialEditorState?: InitialEditorStateType | null;
  selfCheck?: boolean;
}) {
  const {$initialEditorState = null, id, selfCheck = true, state} = options;
  const doc = createYDoc(state, {gc: true});
  doc.clientID = id;
  let seq = 0;
  const writes: number[] = [];
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'net') {
      writes.push(update.length);
    }
  });
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState,
      dependencies: [
        configExtension(BlockIdExtension, {
          generateId: () => `dom_${id}_${++seq}`,
          repairTransforms: false,
        }),
        configExtension(YCollabExtension, {
          doc,
          onYStatus: null,
          schemaVersion: 1,
          selfCheck,
        }),
      ],
      name: `first-load-dom-${id}`,
      nodes: () => MIXED_NODES,
      onError: e => {
        throw e;
      },
      onWarn: () => {},
    }),
  );
  const rootEl = document.createElement('div');
  editor.setRootElement(rootEl);
  const binding = getExtensionDependencyFromEditor(editor, YCollabExtension)
    .output.binding;
  onTestFinished(() => {
    editor.setRootElement(null);
    binding.dispose();
    doc.destroy();
  });
  return {binding, doc, editor, rootEl, writes};
}

describe('FirstLoadBlockIdDOM', () => {
  test('first load with a DOM root and pre-existing initial template converges cleanly with zero Yjs writes', async () => {
    let n = 0;
    const state = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            generateId: () => `seed_${++n}`,
            repairTransforms: false,
          }),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $buildMixedSample,
    );

    const freshSummary = readYState(
      state,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const out: [string, string | null][] = [];
        const $visit = (node: LexicalNode) => {
          if ($isElementNode(node)) {
            const id = $getBlockId(node);
            if (id !== null) {
              out.push([node.getType(), id]);
            }
            for (const child of node.getChildren()) {
              $visit(child);
            }
          }
        };
        $visit($getRoot());
        return out;
      },
    );

    const pBlank = bindDomPeer({id: 1, state});
    pBlank.binding.initialize();
    const pTemplate = bindDomPeer({
      $initialEditorState: () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createTextNode('template placeholder'),
          ),
        );
      },
      id: 2,
      state,
    });
    pTemplate.binding.initialize();
    await idle();

    expect(pBlank.writes).toEqual([]);
    expect(pTemplate.writes).toEqual([]);
    expect(pBlank.rootEl.innerHTML).toBe(pTemplate.rootEl.innerHTML);
    expect(pBlank.editor.getEditorState().toJSON()).toEqual(
      pTemplate.editor.getEditorState().toJSON(),
    );

    const blankSummary = collectBlockSummary(pBlank.editor);
    const templateSummary = collectBlockSummary(pTemplate.editor);
    expect(blankSummary).toEqual(templateSummary);
    expect(blankSummary.map(([type, blockId]) => [type, blockId])).toEqual(
      freshSummary,
    );

    // Follow-up live DOM edit replicates to collaborator and updates DOM cleanly.
    pBlank.editor.update(() => {
      const nextP = $createParagraphNode().append($createTextNode('Edited'));
      $getRoot().append(nextP);
    });
    await idle();

    Y.applyUpdate(
      pTemplate.doc,
      Y.encodeStateAsUpdate(pBlank.doc, Y.encodeStateVector(pTemplate.doc)),
      'net',
    );
    await idle();

    expect(pTemplate.rootEl.innerHTML).toBe(pBlank.rootEl.innerHTML);
    expect(collectBlockSummary(pTemplate.editor)).toEqual(
      collectBlockSummary(pBlank.editor),
    );
  });

  test('first load with a DOM root resolves duplicate stored ids identically to fresh readYState', async () => {
    let seq = 0;
    const initial = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            generateId: () => `seed_dup_${++seq}`,
            repairTransforms: false,
          }),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $buildMixedSample,
    );
    const doc = createYDoc(initial, {gc: true});
    const root = doc.get('lexical-y') as unknown as {
      toArray: () => Y.Node[];
    };
    const markers: Y.Node[] = [];
    for (const item of root.toArray()) {
      if (item instanceof Y.Node && item.name === '\u00b6') {
        markers.push(item);
      }
    }
    doc.transact(() => {
      markers[0].setAttr('s:blockId', 'dup_dom_id');
      markers[2].setAttr('s:blockId', 'dup_dom_id');
    }, 'net');

    const encoded = Y.encodeStateAsUpdate(doc);
    doc.destroy();

    const freshIds = readYState(
      encoded,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const out: (string | null)[] = [];
        for (const child of $getRoot().getChildren()) {
          out.push($getBlockId(child));
        }
        return out;
      },
    );

    const domPeerA = bindDomPeer({id: 21, state: encoded});
    const domPeerB = bindDomPeer({id: 22, state: encoded});
    domPeerA.binding.initialize();
    domPeerB.binding.initialize();
    await idle();

    const idsA = domPeerA.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map(c => $getBlockId(c)),
    );
    expect(idsA).toEqual(freshIds);
    expect(domPeerA.rootEl.innerHTML).toBe(domPeerB.rootEl.innerHTML);
    expect(collectBlockSummary(domPeerA.editor)).toEqual(
      collectBlockSummary(domPeerB.editor),
    );
  });
});
