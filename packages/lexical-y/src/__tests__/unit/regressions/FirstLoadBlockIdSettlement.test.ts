/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// First-load and incremental settlement invariants for BlockIdSettler with
// @lexical/y: clean stored documents load without mutating Yjs and converge
// with readYState; missing, malformed, duplicate, derived-colliding, nested,
// moved-repeated, disabled, and no-BlockIdExtension cases all settle identically
// across fresh readers and peers in any delivery order.

import {$createCodeNode, CodeNode} from '@lexical/code';
import {
  $defaultIsIdentifiedBlock,
  $getBlockById,
  $getBlockId,
  BlockIdExtension,
  type BlockIdOutput,
  blockIdState,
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
  $create,
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  $isParagraphNode,
  $isTextNode,
  $setCompositionKey,
  $setState,
  configExtension,
  defineExtension,
  ElementNode,
  type InitialEditorStateType,
  type Klass,
  type LexicalEditor,
  type LexicalNode,
  type LexicalUpdateJSON,
  ParagraphNode,
  type SerializedElementNode,
  TextNode,
} from 'lexical';
import {describe, expect, onTestFinished, test, vi} from 'vitest';

import {createYDoc, YCollabExtension, type YDoc, type YStatus} from '../../..';
import {readYState, seedYState} from '../../../headless';
import {
  BlockIdIndex,
  derivedBlockId,
  groupSuffix,
  wrapperSuffix,
} from '../../../internal/BlockIds';
import {
  $createBoxNode,
  $createEquation,
  BoxNode,
  EquationNode,
  NODES as HARNESS_NODES,
  WidgetNode,
} from '../../utils/harness';

const NET = Symbol('net');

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
  BoxNode,
  WidgetNode,
  EquationNode,
];

const idle = async () => {
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    const mixed = t ^ (t >>> 14);
    return (mixed >>> 0) / 4294967296;
  };
}

function $collectTypedIds(): string[] {
  const out: string[] = [];
  const walk = (node: LexicalNode) => {
    if (node.getType() !== 'root') {
      const id = $getBlockId(node);
      if (id !== null) {
        out.push(`${node.getType()}:${id}`);
      }
    }
    if ($isElementNode(node)) {
      for (const child of node.getChildren()) {
        walk(child);
      }
    }
  };
  walk($getRoot());
  return out;
}

function collectTypedIds(editor: LexicalEditor): string[] {
  return editor.getEditorState().read($collectTypedIds);
}

function bindPeer(
  id: number,
  options: {
    $initialEditorState?: InitialEditorStateType | null;
    $isIdentifiedBlock?: (node: LexicalNode) => boolean;
    blockIds?: boolean;
    disabled?: boolean;
    doc?: YDoc;
    gc?: boolean;
    generateId?: () => string;
    nodes?: Klass<LexicalNode>[];
    onBlockIdOutput?: (output: BlockIdOutput) => void;
    repairTransforms?: boolean;
    rethrowOnError?: boolean;
    selfCheck?: boolean;
    state?: Uint8Array;
  } = {},
) {
  const {
    $initialEditorState = null,
    $isIdentifiedBlock,
    blockIds = true,
    disabled = false,
    gc = false,
    nodes = HARNESS_NODES,
    onBlockIdOutput,
    repairTransforms = false,
    rethrowOnError = true,
    selfCheck = true,
    state,
  } = options;
  const doc = options.doc ?? createYDoc(state ?? null, {gc});
  doc.clientID = id;
  let seq = 0;
  const gen = options.generateId ?? (() => `p${id}_${++seq}`);
  const writes: number[] = [];
  const statuses: YStatus[] = [];
  const warnings: unknown[] = [];
  const errors: unknown[] = [];
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== NET) {
      writes.push(update.length);
    }
  });
  const editor = buildEditorFromExtensions(
    defineExtension({
      $initialEditorState,
      dependencies: [
        ...(blockIds
          ? [
              configExtension(BlockIdExtension, {
                ...($isIdentifiedBlock ? {$isIdentifiedBlock} : {}),
                disabled,
                generateId: gen,
                repairTransforms,
              }),
            ]
          : []),
        configExtension(YCollabExtension, {
          doc,
          onYStatus: s => {
            statuses.push(s);
          },
          schemaVersion: 1,
          selfCheck,
        }),
      ],
      name: `first-load-peer-${id}`,
      nodes: () => nodes,
      onError: e => {
        errors.push(e);
        if (rethrowOnError) {
          throw e;
        }
      },
      onWarn: w => {
        warnings.push(w);
      },
      register: ed => {
        // Runs before YCollabExtension.afterRegistration calls binding.start(),
        // so spies attached here observe initial-load settlement calls.
        if (blockIds && onBlockIdOutput) {
          onBlockIdOutput(
            getExtensionDependencyFromEditor(ed, BlockIdExtension).output,
          );
        }
        return () => {};
      },
    }),
  );
  const collabOutput = getExtensionDependencyFromEditor(
    editor,
    YCollabExtension,
  ).output;
  const binding = collabOutput.binding;
  const collab = collabOutput.collab;
  const blockIdsOutput = blockIds
    ? getExtensionDependencyFromEditor(editor, BlockIdExtension).output
    : null;
  onTestFinished(() => {
    binding.dispose();
    doc.destroy();
  });
  return {
    binding,
    blockIdsOutput,
    collab,
    doc,
    editor,
    errors,
    statuses,
    warnings,
    writes,
  };
}

function deliver(from: {doc: Y.Doc}, to: {doc: Y.Doc}): void {
  Y.applyUpdate(
    to.doc,
    Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)),
    NET,
  );
}

function rootMarkers(doc: Y.Doc): Y.Node[] {
  return (doc.get('lexical-y') as unknown as {toArray: () => Y.Node[]})
    .toArray()
    .filter((x): x is Y.Node => x instanceof Y.Node && x.name === '\u00b6');
}

function $buildMixedDocument(blocks: number): void {
  const root = $getRoot();
  for (let i = 0; i < blocks; i++) {
    const mod = i % 20;
    if (mod === 0) {
      root.append($createHeadingNode('h2').append($createTextNode(`H ${i}`)));
    } else if (mod === 5) {
      const list = $createListNode(i % 40 === 5 ? 'number' : 'bullet', 1);
      list.append(
        $createListItemNode().append($createTextNode(`item ${i}.0`)),
        $createListItemNode().append($createTextNode(`item ${i}.1`)),
        $createListItemNode().append(
          $createListNode('check', 1).append(
            $createListItemNode(true).append($createTextNode(`nested ${i}`)),
          ),
        ),
      );
      root.append(list);
    } else if (mod === 10) {
      root.append(
        $createCodeNode('ts').append($createTextNode(`const v${i} = ${i};`)),
      );
    } else if (mod === 15) {
      const table = $createTableNode();
      for (let r = 0; r < 2; r++) {
        const row = $createTableRowNode();
        for (let c = 0; c < 3; c++) {
          const cell = $createTableCellNode(
            r === 0
              ? TableCellHeaderStates.ROW
              : TableCellHeaderStates.NO_STATUS,
          );
          if (r === 1 && c === 2) {
            cell.append(
              $createListNode('number', 2).append(
                $createListItemNode().append($createTextNode(`cell list ${i}`)),
              ),
            );
          } else {
            cell.append(
              $createParagraphNode().append(
                $createTextNode(`c ${i}:${r},${c}`),
              ),
            );
          }
          row.append(cell);
        }
        table.append(row);
      }
      root.append(table);
    } else if (mod === 18) {
      if (i % 60 === 18) {
        const q = $createQuoteNode({shadowRoot: true});
        q.append($createParagraphNode().append($createTextNode(`quote ${i}`)));
        root.append(q);
      } else {
        const q = $createQuoteNode();
        q.append($createTextNode(`quote ${i}`));
        root.append(q);
      }
    } else {
      root.append(
        $createParagraphNode().append(
          $createTextNode(`p ${i} `),
          $createTextNode(`b${i}`).toggleFormat('bold'),
          $createTextNode(` c${i}`).toggleFormat('italic').toggleFormat('code'),
          $createLinkNode(`https://example.com/${i}`).append(
            $createTextNode(`link${i}`),
          ),
          ...(i % 25 === 1 ? [$createEquation(`x_${i}`)] : []),
        ),
      );
    }
  }
}

describe('FirstLoadBlockIdSettlement', () => {
  test.each([false, true])(
    'clean large mixed document loads with zero writes, indexes every block, and matches readYState (gc=%s)',
    async gc => {
      let seq = 0;
      const state = seedYState(
        {
          extensions: [
            configExtension(BlockIdExtension, {
              generateId: () => `b_${String(++seq).padStart(19, '0')}`,
              repairTransforms: false,
            }),
          ],
          nodes: MIXED_NODES,
          onWarn: null,
          schemaVersion: 1,
        },
        () => $buildMixedDocument(300),
      );

      let getBlockByIdSpy!: ReturnType<typeof vi.spyOn>;
      const loaded = bindPeer(1, {
        gc,
        nodes: MIXED_NODES,
        onBlockIdOutput: out => {
          getBlockByIdSpy = vi.spyOn(out, '$getBlockById');
        },
        state,
      });
      loaded.binding.initialize();
      await idle();

      expect(getBlockByIdSpy).not.toHaveBeenCalled();
      getBlockByIdSpy.mockRestore();

      expect(loaded.errors).toEqual([]);
      expect(loaded.warnings).toEqual([]);
      expect(loaded.writes).toEqual([]);

      const freshIds = readYState(
        state,
        {
          extensions: [
            configExtension(BlockIdExtension, {repairTransforms: false}),
          ],
          nodes: MIXED_NODES,
          onWarn: null,
          schemaVersion: 1,
        },
        $collectTypedIds,
      );

      const loadedIds = collectTypedIds(loaded.editor);
      expect(loadedIds).toEqual(freshIds);
      expect(loadedIds).toHaveLength(seq + 1);
      expect(loadedIds.slice(0, 3)).toEqual([
        'heading:yV2Q4QYdu_-lckETHqioD',
        'paragraph:b_0000000000000000001',
        'paragraph:b_0000000000000000002',
      ]);
      const uniqueLoaded = loadedIds.map(x => x.split(':')[1]);
      expect(new Set(uniqueLoaded).size).toBe(uniqueLoaded.length);
      expect(uniqueLoaded.slice(1).every(id => /^b_\d{19}$/.test(id))).toBe(
        true,
      );

      loaded.editor.read(() => {
        for (const id of uniqueLoaded) {
          const found = $getBlockById(id);
          expect(found).not.toBeNull();
          expect($getBlockId(found!)).toBe(id);
        }
      });
    },
  );

  test('partial missing ids, nested lists, and non-identified lists storing ids settle identically to readYState with zero writes', async () => {
    const base = seedYState(
      {extensions: [], nodes: MIXED_NODES, onWarn: null, schemaVersion: 1},
      () => $buildMixedDocument(25),
    );
    const doc = createYDoc(base, {gc: false});
    onTestFinished(() => doc.destroy());
    const markers = rootMarkers(doc);
    // Give only some lines stored ids while leaving others unnamed (and duplicate one).
    doc.transact(() => {
      markers[0].setAttr('s:blockId', 'explicit_0');
      markers[2].setAttr('s:blockId', 'explicit_dup');
      markers[4].setAttr('s:blockId', 'explicit_dup');
    });
    const bytes = Y.encodeStateAsUpdate(doc);

    const p = bindPeer(11, {nodes: MIXED_NODES, state: bytes});
    p.binding.initialize();
    await idle();

    const expected = readYState(
      bytes,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    const got = collectTypedIds(p.editor);
    expect(got).toEqual(expected);
    expect(new Set(got.map(x => x.split(':')[1])).size).toBe(got.length);
    expect(p.writes).toEqual([]);
    expect(p.warnings).toEqual([]);

    p.editor.read(() => {
      const kids = $getRoot().getChildren();
      expect($getBlockId(kids[0])).toBe('explicit_0');
      expect($getBlockId(kids[1])).toMatch(/^y/);
      expect($getBlockId(kids[2])).toBe('explicit_dup');
      expect($getBlockId(kids[3])).toMatch(/^y/);
      expect($getBlockId(kids[4])).toMatch(/^y/);
      expect($getBlockId(kids[4])).not.toBe('explicit_dup');
    });

    // Store an explicit s:blockId on a non-identified nested list while a later
    // identified root paragraph stores the same id: the nested list keeps no
    // block id ($placeGroupIds clears it), and the root paragraph claims it.
    const nestedState = seedYState(
      {extensions: [], nodes: MIXED_NODES, onWarn: null, schemaVersion: 1},
      () => {
        const outerList = $createListNode('bullet', 1);
        const outerItem1 = $createListItemNode().append(
          $createTextNode('outer item'),
        );
        const nestedList = $createListNode('check', 1);
        $setState(nestedList, blockIdState, 'non_identified_list_id');
        nestedList.append(
          $createListItemNode(true).append($createTextNode('nested check')),
        );
        const outerItem2 = $createListItemNode().append(nestedList);
        outerList.append(outerItem1, outerItem2);

        const claimingPara = $createParagraphNode().append(
          $createTextNode('claiming root para'),
        );
        $setState(claimingPara, blockIdState, 'non_identified_list_id');

        $getRoot().append(outerList, claimingPara);
      },
    );

    const nestedPeer = bindPeer(12, {nodes: MIXED_NODES, state: nestedState});
    nestedPeer.binding.initialize();
    await idle();

    expect(nestedPeer.writes).toEqual([]);
    expect(nestedPeer.warnings).toEqual([]);
    const nestedExpected = readYState(
      nestedState,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(nestedPeer.editor)).toEqual(nestedExpected);
    nestedPeer.editor.read(() => {
      const [outerList, claimingPara] = $getRoot().getChildren() as [
        ListNode,
        ParagraphNode,
      ];
      const [outerItem1, outerItem2] = outerList.getChildren() as [
        ListItemNode,
        ListItemNode,
      ];
      const nestedList = outerItem2.getFirstChild() as ListNode;
      expect($getBlockId(outerList)).toMatch(/^y/);
      expect($getBlockId(outerItem1)).toMatch(/^y/);
      expect($getBlockId(outerItem2)).toMatch(/^y/);
      expect($getBlockId(nestedList)).toBeNull();
      expect($getBlockId(claimingPara)).toBe('non_identified_list_id');
      expect($getBlockById('non_identified_list_id')).toBe(claimingPara);
    });
  });

  test('stored derived id colliding with a deriving block before or after it on first load and incremental read', async () => {
    const baseState = seedYState(
      {extensions: [], nodes: HARNESS_NODES, onWarn: null, schemaVersion: 1},
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('first')),
          $createParagraphNode().append($createTextNode('second')),
        );
      },
    );

    const derived = readYState(
      baseState,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () =>
        $getRoot()
          .getChildren()
          .map(n => $getBlockId(n)),
    );
    expect(derived[0]).toMatch(/^y/);
    expect(derived[1]).toMatch(/^y/);

    // Case 1: Block 0 derives `derived[0]`, Block 1 (LATER) stores `derived[0]`.
    const docLater = createYDoc(baseState, {gc: false});
    onTestFinished(() => docLater.destroy());
    const markers = rootMarkers(docLater);
    expect(markers.length).toBe(2);
    docLater.transact(() => {
      markers[1].setAttr('s:blockId', derived[0]);
    });
    const bytesLater = Y.encodeStateAsUpdate(docLater);
    const readerLater = bindPeer(2, {
      nodes: HARNESS_NODES,
      state: bytesLater,
    });
    readerLater.binding.initialize();
    await idle();
    const expectedLater = readYState(
      bytesLater,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () =>
        $getRoot()
          .getChildren()
          .map(n => $getBlockId(n)),
    );
    const gotLater = readerLater.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map(n => $getBlockId(n)),
    );
    expect(gotLater).toEqual(expectedLater);
    expect(new Set(gotLater).size).toBe(2);
    expect(gotLater[0]).toBe(derived[0]);
    expect(gotLater[1]).not.toBe(derived[0]);
    expect(readerLater.writes).toEqual([]);

    // Case 2: Incremental read where existing block 1 already derived `derived[1]`,
    // and remote update writes `derived[1]` onto block 0 BEFORE it.
    const incPeer = bindPeer(3, {nodes: HARNESS_NODES, state: baseState});
    incPeer.binding.initialize();
    await idle();
    const beforeInc = incPeer.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map(n => $getBlockId(n)),
    );
    expect(beforeInc).toEqual(derived);

    const writerDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => writerDoc.destroy());
    const writerMarkers = rootMarkers(writerDoc);
    const sv = Y.encodeStateVector(incPeer.doc);
    writerDoc.transact(() => {
      writerMarkers[0].setAttr('s:blockId', derived[1]);
    });
    Y.applyUpdate(incPeer.doc, Y.encodeStateAsUpdate(writerDoc, sv), NET);
    await idle();

    const fullState = Y.encodeStateAsUpdate(incPeer.doc);
    const expectedInc = readYState(
      fullState,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () =>
        $getRoot()
          .getChildren()
          .map(n => $getBlockId(n)),
    );
    const gotInc = incPeer.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map(n => $getBlockId(n)),
    );
    expect(gotInc).toEqual(expectedInc);
    expect(gotInc[0]).toBe(derived[1]);
    expect(gotInc[1]).toBe(`${derived[1]}_d`);
    expect(incPeer.writes).toEqual([]);
  });

  test('malformed stored ids (single and duplicated) settle consistently with readYState', async () => {
    const baseState = seedYState(
      {extensions: [], nodes: HARNESS_NODES, onWarn: null, schemaVersion: 1},
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('valid')),
          $createParagraphNode().append($createTextNode('bad space')),
          $createParagraphNode().append($createTextNode('bad long')),
          $createParagraphNode().append($createTextNode('bad dup 1')),
          $createParagraphNode().append($createTextNode('bad dup 2')),
        );
      },
    );

    const doc = createYDoc(baseState, {gc: false});
    onTestFinished(() => doc.destroy());
    const markers = rootMarkers(doc);
    expect(markers.length).toBe(5);
    doc.transact(() => {
      markers[0].setAttr('s:blockId', 'valid_id_1');
      markers[1].setAttr('s:blockId', 'bad id!');
      markers[2].setAttr('s:blockId', 'a'.repeat(65));
      markers[3].setAttr('s:blockId', 'bad:colon');
      markers[4].setAttr('s:blockId', 'bad:colon');
    });
    const bytes = Y.encodeStateAsUpdate(doc);

    let malformedSpy!: ReturnType<typeof vi.spyOn>;
    const p = bindPeer(4, {
      nodes: HARNESS_NODES,
      onBlockIdOutput: out => {
        malformedSpy = vi.spyOn(out, '$getBlockById');
      },
      state: bytes,
    });
    p.binding.initialize();
    await idle();

    expect(malformedSpy).toHaveBeenCalledWith('bad id!');
    expect(malformedSpy).toHaveBeenCalledWith('a'.repeat(65));
    expect(malformedSpy).toHaveBeenCalledWith('bad:colon');
    expect(malformedSpy).not.toHaveBeenCalledWith('valid_id_1');
    malformedSpy.mockRestore();

    const pIds = p.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map(n => $getBlockId(n)),
    );
    const expected = readYState(
      bytes,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () =>
        $getRoot()
          .getChildren()
          .map(n => $getBlockId(n)),
    );
    expect(pIds).toEqual(expected);
    expect(pIds).toEqual([
      'valid_id_1',
      '7OCBqSxy8VmTDKaosaarh',
      'pOQiyB1E7cgFkZtBULnhs',
      'lhHLzjY1C8Q2CiL0_9dEd',
      'vrZYeWkx7T7jQykiRd43j',
    ]);
    expect(p.errors).toEqual([]);
  });

  test('deleting first claimant lets second claimant reclaim original stored id', async () => {
    const baseState = seedYState(
      {extensions: [], nodes: HARNESS_NODES, onWarn: null, schemaVersion: 1},
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('first holder')),
          $createParagraphNode().append($createTextNode('middle')),
          $createBoxNode('second').append(
            $createParagraphNode().append($createTextNode('second inner')),
          ),
        );
      },
    );
    const seedDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => seedDoc.destroy());
    const markers = rootMarkers(seedDoc);
    // Assign the same id to paragraph 0 (first) and the BoxNode (second).
    const root = seedDoc.get('lexical-y') as unknown as {
      toArray: () => unknown[];
    };
    const boxY = root
      .toArray()
      .find(
        (x): x is Y.Node => x instanceof Y.Node && x.name === 'b:test_box',
      )!;
    seedDoc.transact(() => {
      markers[0].setAttr('s:blockId', 'shared_block_id');
      boxY.setAttr('s:blockId', 'shared_block_id');
    });
    const dupState = Y.encodeStateAsUpdate(seedDoc);

    let dupSpy!: ReturnType<typeof vi.spyOn>;
    const p1 = bindPeer(1, {
      nodes: HARNESS_NODES,
      onBlockIdOutput: out => {
        dupSpy = vi.spyOn(out, '$getBlockById');
      },
      selfCheck: false,
      state: dupState,
    });
    const p2 = bindPeer(2, {
      nodes: HARNESS_NODES,
      selfCheck: false,
      state: dupState,
    });
    p1.binding.initialize();
    p2.binding.initialize();
    await idle();

    expect(dupSpy).toHaveBeenCalledWith('shared_block_id');
    dupSpy.mockRestore();

    const before1 = p1.editor
      .getEditorState()
      .read(() => [
        $getBlockId($getRoot().getChildAtIndex(0)!),
        $getBlockId($getRoot().getChildAtIndex(2)!),
      ]);
    expect(before1[0]).toBe('shared_block_id');
    expect(before1[1]).not.toBe('shared_block_id');

    // Remove the first claimant on p1 and sync to p2: remaining BoxNode holder must reclaim `shared_block_id`.
    p1.editor.update(() => {
      $getRoot().getFirstChild()!.remove();
    });
    await idle();
    deliver(p1, p2);
    await idle();

    const after1 = p1.editor
      .getEditorState()
      .read(() => $getBlockId($getRoot().getChildAtIndex(1)!));
    const after2 = p2.editor
      .getEditorState()
      .read(() => $getBlockId($getRoot().getChildAtIndex(1)!));
    const fresh = readYState(
      Y.encodeStateAsUpdate(p2.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () => $getBlockId($getRoot().getChildAtIndex(1)!),
    );
    expect(after1).toBe('shared_block_id');
    expect(after2).toBe('shared_block_id');
    expect(fresh).toBe('shared_block_id');

    // Clean sibling stored alongside a duplicate avoids settlement while the duplicate is repaired.
    const mixedDupSeed = seedYState(
      {extensions: [], nodes: HARNESS_NODES, onWarn: null, schemaVersion: 1},
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('clean sib')),
          $createParagraphNode().append($createTextNode('dup 1')),
          $createParagraphNode().append($createTextNode('dup 2')),
        );
      },
    );
    const dMix = createYDoc(mixedDupSeed, {gc: false});
    onTestFinished(() => dMix.destroy());
    const mixMarkers = rootMarkers(dMix);
    dMix.transact(() => {
      mixMarkers[0].setAttr('s:blockId', 'clean_sib_id');
      mixMarkers[1].setAttr('s:blockId', 'dup_pair_id');
      mixMarkers[2].setAttr('s:blockId', 'dup_pair_id');
    });
    let mixDupSpy!: ReturnType<typeof vi.spyOn>;
    const mixPeer = bindPeer(12, {
      nodes: HARNESS_NODES,
      onBlockIdOutput: out => {
        mixDupSpy = vi.spyOn(out, '$getBlockById');
      },
      state: Y.encodeStateAsUpdate(dMix),
    });
    mixPeer.binding.initialize();
    await idle();
    expect(mixDupSpy).toHaveBeenCalledWith('dup_pair_id');
    expect(mixDupSpy).not.toHaveBeenCalledWith('clean_sib_id');
    mixDupSpy.mockRestore();
    const mixExpected = readYState(
      Y.encodeStateAsUpdate(dMix),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: HARNESS_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(mixPeer.editor)).toEqual(mixExpected);
  });

  test('moving a nested subtree with a repeated id re-settles document order accurately', async () => {
    const a = bindPeer(1, {gc: false, nodes: HARNESS_NODES});
    a.binding.initialize();
    const b = bindPeer(2, {
      gc: false,
      nodes: HARNESS_NODES,
      state: Y.encodeStateAsUpdate(a.doc),
    });
    b.binding.initialize();
    a.editor.update(() => {
      const box1 = $createBoxNode('one');
      const inner1 = $createParagraphNode().append($createTextNode('inner1'));
      $setState(inner1, blockIdState, 'dup_nested');
      box1.append(inner1);

      const cleanPara = $createParagraphNode().append(
        $createTextNode('middle clean'),
      );
      const box2 = $createBoxNode('two');
      const inner2 = $createParagraphNode().append($createTextNode('inner2'));
      $setState(inner2, blockIdState, 'later_clean');
      box2.append(inner2);

      $getRoot().append(box1, cleanPara, box2);
    });
    await idle();

    // Introduce duplicate stored id on inner2 without BlockIdExtension rewriting it.
    const c = createYDoc(Y.encodeStateAsUpdate(a.doc), {gc: false});
    const noIdsPeer = bindPeer(9, {
      blockIds: false,
      doc: c,
      nodes: HARNESS_NODES,
    });
    noIdsPeer.binding.initialize();
    await idle();
    noIdsPeer.editor.update(() => {
      const children = $getRoot().getChildren();
      const box2 = children[2];
      if ($isElementNode(box2)) {
        const inner2 = box2.getFirstChild()!;
        $setState(inner2, blockIdState, 'dup_nested');
      }
    });
    await idle();
    deliver(noIdsPeer, a);
    deliver(noIdsPeer, b);
    await idle();

    // Move box2 BEFORE box1 on peer A while box1 & inner1 keep dup_nested.
    a.editor.update(() => {
      const children = $getRoot().getChildren();
      children[0].insertBefore(children[2]);
    });
    await idle();
    deliver(a, b);
    await idle();

    const fresh = readYState(
      Y.encodeStateAsUpdate(b.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(a.editor)).toEqual(fresh);
    expect(collectTypedIds(b.editor)).toEqual(fresh);
    expect(new Set(fresh.map(x => x.split(':')[1])).size).toBe(fresh.length);
    b.editor.read(() => {
      const kids = $getRoot().getChildren() as ElementNode[];
      expect($getBlockId(kids[0].getFirstChild()!)).toMatch(/^y/);
      expect($getBlockId(kids[0].getFirstChild()!)).not.toBe('dup_nested');
      expect($getBlockId(kids[1].getFirstChild()!)).toBe('dup_nested');
      expect(kids[2].getTextContent()).toBe('middle clean');
    });
  });

  test.each([1, 2, 3, 7, 13])(
    'multi-peer offline edits settle identically in both delivery orders and match readYState (seed=%i)',
    async seed => {
      const rng = mulberry32(seed);
      const initial = seedYState(
        {
          extensions: [
            configExtension(BlockIdExtension, {
              generateId: () => `s${seed}_${Math.floor(rng() * 1e6)}`,
              repairTransforms: false,
            }),
          ],
          nodes: MIXED_NODES,
          onWarn: null,
          schemaVersion: 1,
        },
        () => $buildMixedDocument(45),
      );

      const p1 = bindPeer(10 + seed, {nodes: MIXED_NODES, state: initial});
      const p2 = bindPeer(20 + seed, {nodes: MIXED_NODES, state: initial});
      const observerAB = bindPeer(30 + seed, {
        nodes: MIXED_NODES,
        state: initial,
      });
      const observerBA = bindPeer(40 + seed, {
        nodes: MIXED_NODES,
        state: initial,
      });
      p1.binding.initialize();
      p2.binding.initialize();
      observerAB.binding.initialize();
      observerBA.binding.initialize();
      await idle();

      p1.editor.update(() => {
        const kids = $getRoot().getChildren();
        const extra = $createParagraphNode().append(
          $createTextNode(`p1 added ${seed}`),
        );
        kids[Math.floor(rng() * 10)].insertBefore(extra);
        if (kids.length > 12) {
          kids[kids.length - 1].remove();
        }
        $getRoot().append(
          $createHeadingNode('h3').append($createTextNode(`p1 end ${seed}`)),
        );
      });

      p2.editor.update(() => {
        const kids = $getRoot().getChildren();
        if (kids.length > 3) {
          kids[1].remove();
        }
        $getRoot().append(
          $createListNode('number', 1).append(
            $createListItemNode().append($createTextNode(`p2 li1 ${seed}`)),
            $createListItemNode().append($createTextNode(`p2 li2 ${seed}`)),
          ),
        );
      });
      await idle();

      deliver(p1, observerAB);
      deliver(p2, observerAB);

      deliver(p2, observerBA);
      deliver(p1, observerBA);
      await idle();

      deliver(p2, p1);
      deliver(p1, p2);
      await idle();

      const freshFromAB = readYState(
        Y.encodeStateAsUpdate(observerAB.doc),
        {
          extensions: [
            configExtension(BlockIdExtension, {repairTransforms: false}),
          ],
          nodes: MIXED_NODES,
          onWarn: null,
          schemaVersion: 1,
        },
        $collectTypedIds,
      );

      const ids1 = collectTypedIds(p1.editor);
      const ids2 = collectTypedIds(p2.editor);
      const idsAB = collectTypedIds(observerAB.editor);
      const idsBA = collectTypedIds(observerBA.editor);
      expect(ids1).toEqual(freshFromAB);
      expect(ids2).toEqual(freshFromAB);
      expect(idsAB).toEqual(freshFromAB);
      expect(idsBA).toEqual(freshFromAB);
      expect(new Set(ids1.map(x => x.split(':')[1])).size).toBe(ids1.length);

      const freshLoaded = bindPeer(50 + seed, {
        nodes: MIXED_NODES,
        state: Y.encodeStateAsUpdate(observerAB.doc),
      });
      freshLoaded.binding.initialize();
      await idle();
      expect(collectTypedIds(freshLoaded.editor)).toEqual(freshFromAB);
    },
  );

  test('BlockIdExtension disabled and editor without BlockIdExtension keep expected read semantics', async () => {
    const state = seedYState(
      {
        extensions: [],
        nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const storedPara = $createParagraphNode().append(
          $createTextNode('stored hello'),
        );
        $setState(storedPara, blockIdState, 'stored_p1');
        const unnamedPara = $createParagraphNode().append(
          $createTextNode('unnamed hello'),
        );
        const list = $createListNode('bullet', 1).append(
          $createListItemNode().append($createTextNode('li')),
        );
        $setState(list, blockIdState, 'stored_list');
        $getRoot().append(storedPara, unnamedPara, list);
      },
    );

    const enabledIds = readYState(
      state,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(enabledIds).toHaveLength(4);
    expect(enabledIds[0]).toBe('paragraph:stored_p1');
    expect(enabledIds[1]).toMatch(/^paragraph:y/);
    expect(enabledIds[2]).toBe('list:stored_list');
    expect(enabledIds[3]).toMatch(/^listitem:y/);

    // 1. Disabled BlockIdExtension: Binding sets state.blockIds to a predicate
    // returning false while disabled is true (and state.blockIdHolder to
    // () => null), so lines keep stored s:blockId NodeState, unnamed blocks
    // do not receive derived y... ids, $placeGroupIds clears un-identified group
    // ids, Yjs is not mutated, and the read matches fresh readYState.
    const disabledFreshIds = readYState(
      state,
      {
        extensions: [
          configExtension(BlockIdExtension, {
            disabled: true,
            repairTransforms: false,
          }),
        ],
        nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(disabledFreshIds).toEqual(['paragraph:stored_p1']);

    const disabledPeer = bindPeer(60, {
      disabled: true,
      nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
      state,
    });
    disabledPeer.binding.initialize();
    await idle();
    expect(disabledPeer.writes).toEqual([]);
    expect(disabledPeer.errors).toEqual([]);
    expect(
      disabledPeer.editor
        .getEditorState()
        .read(() => $getRoot().getChildrenSize()),
    ).toBe(3);
    expect(collectTypedIds(disabledPeer.editor)).toEqual(disabledFreshIds);

    // 2. Editor without BlockIdExtension in its dependencies (state.blockIds and
    // state.blockIdHolder are null) reads stored ids only as plain NodeState
    // without deriving y... ids and matches fresh readYState.
    const noExtFreshIds = readYState(
      state,
      {
        extensions: [],
        nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(noExtFreshIds).toEqual(['paragraph:stored_p1', 'list:stored_list']);

    const noExtPeer = bindPeer(61, {
      blockIds: false,
      nodes: [ParagraphNode, TextNode, ListNode, ListItemNode],
      state,
    });
    noExtPeer.binding.initialize();
    await idle();
    expect(noExtPeer.writes).toEqual([]);
    expect(noExtPeer.errors).toEqual([]);
    expect(collectTypedIds(noExtPeer.editor)).toEqual(noExtFreshIds);
  });

  test('group and wrapper explicit stored ids whose derived ids are claimed by other blocks converge in both delivery orders and match readYState', async () => {
    const LIST_NODES = [ParagraphNode, TextNode, ListNode, ListItemNode];
    let n = 0;
    const baseState = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            generateId: () => `gw_${++n}`,
            repairTransforms: false,
          }),
        ],
        nodes: LIST_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const p0 = $createParagraphNode().append($createTextNode('p0 before'));
        const p1 = $createParagraphNode().append($createTextNode('p1 before'));
        const p2 = $createParagraphNode().append($createTextNode('p2 before'));
        const list = $createListNode('bullet', 1).append(
          $createListItemNode().append($createTextNode('li_first')),
          $createListItemNode().append(
            $createListNode('number', 1).append(
              $createListItemNode().append($createTextNode('nested_first')),
            ),
          ),
        );
        const p4 = $createParagraphNode().append($createTextNode('p4 after'));
        $setState(list, blockIdState, 'g_explicit');
        const wrapperItem = list.getChildAtIndex(1) as ListItemNode;
        $setState(wrapperItem, blockIdState, 'w_explicit');
        $getRoot().append(p0, p1, p2, list, p4);
      },
    );

    const probeDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => probeDoc.destroy());
    const markers = rootMarkers(probeDoc);
    // Markers: p0(0), p1(1), p2(2), li_first(3), nested_first(4), p4(5)
    expect(markers.length).toBe(6);
    const groupDerivedId =
      derivedBlockId((markers[3] as unknown as {_item: Y.Item})._item) +
      groupSuffix(0);
    const wrapperDerivedId =
      derivedBlockId((markers[4] as unknown as {_item: Y.Item})._item) +
      wrapperSuffix(0);
    const p4OwnDerivedId = derivedBlockId(
      (markers[5] as unknown as {_item: Y.Item})._item,
    );

    // 1. First load where p0 duplicates g_explicit, p1 claims groupDerivedId BEFORE the group,
    // p2 duplicates w_explicit, and p4 claims wrapperDerivedId AFTER the wrapper.
    const conflictDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => conflictDoc.destroy());
    const cm = rootMarkers(conflictDoc);
    conflictDoc.transact(() => {
      cm[0].setAttr('s:blockId', 'g_explicit');
      cm[1].setAttr('s:blockId', groupDerivedId);
      cm[2].setAttr('s:blockId', 'w_explicit');
      cm[5].setAttr('s:blockId', wrapperDerivedId);
    });
    const conflictBytes = Y.encodeStateAsUpdate(conflictDoc);

    const freshConflict = readYState(
      conflictBytes,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: LIST_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    const loadedConflict = bindPeer(70, {
      nodes: LIST_NODES,
      selfCheck: false,
      state: conflictBytes,
    });
    loadedConflict.binding.initialize();
    await idle();
    const loadedIds = collectTypedIds(loadedConflict.editor);
    expect(loadedIds).toEqual(freshConflict);
    // List lost g_explicit to p0, derived groupDerivedId, saw p1 claim groupDerivedId before it,
    // and settled to groupDerivedId_d; wrapper kept wrapperDerivedId while p4 after it fell back
    // to its own derived id p4OwnDerivedId.
    expect(new Set(loadedIds.map(x => x.split(':')[1])).size).toBe(
      loadedIds.length,
    );
    loadedConflict.editor.read(() => {
      const children = $getRoot().getChildren();
      const list = children[3] as ListNode;
      const wrapper = list.getChildAtIndex(1) as ListItemNode;
      expect($getBlockId(children[1])).toBe(groupDerivedId);
      expect($getBlockId(list)).toBe(`${groupDerivedId}_d`);
      expect($getBlockId(wrapper)).toBe(wrapperDerivedId);
      expect($getBlockId(children[4])).toBe(p4OwnDerivedId);
    });

    // 1b. Flipped document ordering: p4 (AFTER list) claims groupDerivedId while p0 duplicates
    // g_explicit, so list wins groupDerivedId; p1 (BEFORE wrapper) claims wrapperDerivedId while
    // p2 duplicates w_explicit, so wrapper gets wrapperDerivedId_d.
    const flippedDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => flippedDoc.destroy());
    const fm = rootMarkers(flippedDoc);
    flippedDoc.transact(() => {
      fm[0].setAttr('s:blockId', 'g_explicit');
      fm[5].setAttr('s:blockId', groupDerivedId);
      fm[2].setAttr('s:blockId', 'w_explicit');
      fm[1].setAttr('s:blockId', wrapperDerivedId);
    });
    const flippedBytes = Y.encodeStateAsUpdate(flippedDoc);
    const freshFlipped = readYState(
      flippedBytes,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: LIST_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    const loadedFlipped = bindPeer(75, {
      nodes: LIST_NODES,
      selfCheck: false,
      state: flippedBytes,
    });
    loadedFlipped.binding.initialize();
    await idle();
    expect(collectTypedIds(loadedFlipped.editor)).toEqual(freshFlipped);
    loadedFlipped.editor.read(() => {
      const children = $getRoot().getChildren();
      const list = children[3] as ListNode;
      const wrapper = list.getChildAtIndex(1) as ListItemNode;
      expect($getBlockId(list)).toBe(groupDerivedId);
      expect($getBlockId(children[4])).toBe(p4OwnDerivedId);
      expect($getBlockId(children[1])).toBe(wrapperDerivedId);
      expect($getBlockId(wrapper)).toBe(`${wrapperDerivedId}_d`);
    });

    // 1c. Unique explicit group/wrapper ids (g_explicit, w_explicit) stay intact when earlier/later
    // blocks store groupDerivedId / wrapperDerivedId.
    const uniqueDoc = createYDoc(baseState, {gc: false});
    onTestFinished(() => uniqueDoc.destroy());
    const um = rootMarkers(uniqueDoc);
    uniqueDoc.transact(() => {
      um[1].setAttr('s:blockId', groupDerivedId);
      um[5].setAttr('s:blockId', wrapperDerivedId);
    });
    const uniqueBytes = Y.encodeStateAsUpdate(uniqueDoc);
    const freshUnique = readYState(
      uniqueBytes,
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: LIST_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    const loadedUnique = bindPeer(76, {
      nodes: LIST_NODES,
      selfCheck: false,
      state: uniqueBytes,
    });
    loadedUnique.binding.initialize();
    await idle();
    expect(collectTypedIds(loadedUnique.editor)).toEqual(freshUnique);
    loadedUnique.editor.read(() => {
      const children = $getRoot().getChildren();
      const list = children[3] as ListNode;
      const wrapper = list.getChildAtIndex(1) as ListItemNode;
      expect($getBlockId(list)).toBe('g_explicit');
      expect($getBlockId(wrapper)).toBe('w_explicit');
      expect($getBlockId(children[1])).toBe(groupDerivedId);
      expect($getBlockId(children[4])).toBe(wrapperDerivedId);
    });

    // 2. Concurrent multi-peer delivery in both orders (A->B vs B->A) starting from baseState.
    const pA = bindPeer(71, {nodes: LIST_NODES, state: baseState});
    const pB = bindPeer(72, {nodes: LIST_NODES, state: baseState});
    const obsAB = bindPeer(73, {nodes: LIST_NODES, state: baseState});
    const obsBA = bindPeer(74, {nodes: LIST_NODES, state: baseState});
    pA.binding.initialize();
    pB.binding.initialize();
    obsAB.binding.initialize();
    obsBA.binding.initialize();
    await idle();

    pA.editor.update(() => {
      const kids = $getRoot().getChildren();
      $setState(kids[0], blockIdState, 'g_explicit');
      $setState(kids[1], blockIdState, groupDerivedId);
    });
    pB.editor.update(() => {
      const kids = $getRoot().getChildren();
      $setState(kids[2], blockIdState, 'w_explicit');
      $setState(kids[4], blockIdState, wrapperDerivedId);
    });
    await idle();

    deliver(pA, obsAB);
    deliver(pB, obsAB);
    deliver(pB, obsBA);
    deliver(pA, obsBA);
    deliver(pB, pA);
    deliver(pA, pB);
    await idle();

    const freshSynced = readYState(
      Y.encodeStateAsUpdate(obsAB.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: LIST_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(pA.editor)).toEqual(freshSynced);
    expect(collectTypedIds(pB.editor)).toEqual(freshSynced);
    expect(collectTypedIds(obsAB.editor)).toEqual(freshSynced);
    expect(collectTypedIds(obsBA.editor)).toEqual(freshSynced);
  });

  test('custom $isIdentifiedBlock identifying TextNodes and repeated blockIdState on TextNodes converge identically with readYState', async () => {
    const $withTextIdentified = (n: LexicalNode) =>
      $defaultIsIdentifiedBlock(n) || $isTextNode(n);
    let seq = 0;
    const state = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            $isIdentifiedBlock: $withTextIdentified,
            generateId: () => `txt_${++seq}`,
            repairTransforms: false,
          }),
        ],
        nodes: [ParagraphNode, TextNode],
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const p1 = $createParagraphNode().append($createTextNode('alpha'));
        const p2 = $createParagraphNode().append($createTextNode('beta'));
        $setState(p1, blockIdState, 'dup_text_id');
        $setState(p2, blockIdState, 'dup_text_id');
        // Set blockIdState directly on a TextNode to exercise holds() child traversal when repeatedIds > 0.
        const innerText = $createTextNode('carried');
        $setState(innerText, blockIdState, 'dup_text_id');
        const p3 = $createParagraphNode().append(innerText);
        $getRoot().append(p1, p2, p3);
      },
    );

    const p1 = bindPeer(81, {
      $isIdentifiedBlock: $withTextIdentified,
      nodes: [ParagraphNode, TextNode],
      state,
    });
    const p2 = bindPeer(82, {
      $isIdentifiedBlock: $withTextIdentified,
      nodes: [ParagraphNode, TextNode],
      state,
    });
    p1.binding.initialize();
    p2.binding.initialize();
    await idle();

    // Move p3 (whose TextNode carries dup_text_id while repeatedIds contains dup_text_id)
    // before p1 cleanly, then replicate to p2 and verify readYState equivalence.
    p1.editor.update(() => {
      const kids = $getRoot().getChildren();
      kids[0].insertBefore(kids[2]);
    });
    await idle();
    deliver(p1, p2);
    await idle();

    const fresh = readYState(
      Y.encodeStateAsUpdate(p2.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {
            $isIdentifiedBlock: $withTextIdentified,
            repairTransforms: false,
          }),
        ],
        nodes: [ParagraphNode, TextNode],
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(p1.editor)).toEqual(fresh);
    expect(collectTypedIds(p2.editor)).toEqual(fresh);
    expect(fresh).toEqual([
      'paragraph:txt_2',
      'text:dup_text_id',
      'paragraph:dup_text_id',
      'paragraph:txt_1',
    ]);
    expect(p1.errors).toEqual([]);
    expect(p2.errors).toEqual([]);
    p2.editor.read(() => {
      const [movedP3, movedP1, keptP2] =
        $getRoot().getChildren() as ParagraphNode[];
      expect($getBlockId(movedP3)).toBe('txt_2');
      expect($getBlockId(movedP3.getFirstChild()!)).toBe('dup_text_id');
      expect($getBlockId(movedP1)).toBe('dup_text_id');
      expect($getBlockId(keptP2)).toBe('txt_1');
    });
  });

  test('skipExternalHolders replaces pre-populated $initialEditorState colliding ids, restores on mid-read failure, and catches incremental external holders', async () => {
    const BASIC = [ParagraphNode, TextNode];
    let n = 0;
    const storedBytes = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            generateId: () => `doc_${++n}`,
            repairTransforms: false,
          }),
        ],
        nodes: BASIC,
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const clean = $createParagraphNode().append(
          $createTextNode('clean stored yjs doc'),
        );
        const p = $createParagraphNode().append(
          $createTextNode('from stored yjs doc'),
        );
        $setState(clean, blockIdState, 'stored_clean_id');
        $setState(p, blockIdState, 'dup_with_template');
        $getRoot().append(clean, p);
      },
    );

    // 1. Pre-populated committed $initialEditorState holding BOTH a distinct template id
    // and an id colliding with storedBytes: template nodes are replaced cleanly without
    // probing blockIdHolder on clean stored blocks during the initial full read.
    const templateEditor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [BlockIdExtension],
        name: 'template-source-1',
        nodes: () => BASIC,
      }),
    );
    onTestFinished(() => templateEditor.dispose());
    templateEditor.update(
      () => {
        const t1 = $createParagraphNode().append(
          $createTextNode('template only'),
        );
        const t2 = $createParagraphNode().append(
          $createTextNode('template colliding'),
        );
        $setState(t1, blockIdState, 'template_only');
        $setState(t2, blockIdState, 'dup_with_template');
        $getRoot().append(t1, t2);
      },
      {discrete: true},
    );
    let templateLookupSpy!: ReturnType<typeof vi.spyOn>;
    const templatedPeer = bindPeer(90, {
      $initialEditorState: templateEditor.getEditorState(),
      nodes: BASIC,
      onBlockIdOutput: out => {
        templateLookupSpy = vi.spyOn(out, '$getBlockById');
      },
      state: storedBytes,
    });
    templatedPeer.binding.initialize();
    await idle();

    expect(templatedPeer.writes).toEqual([]);
    expect(templatedPeer.errors).toEqual([]);
    expect(templateLookupSpy).not.toHaveBeenCalledWith('stored_clean_id');
    templateLookupSpy.mockRestore();
    templatedPeer.editor.read(() => {
      expect($getBlockById('template_only')).toBeNull();
      const keptClean = $getBlockById('stored_clean_id');
      expect(keptClean).not.toBeNull();
      expect(keptClean!.getTextContent()).toBe('clean stored yjs doc');
      const kept = $getBlockById('dup_with_template');
      expect(kept).not.toBeNull();
      expect(kept!.getTextContent()).toBe('from stored yjs doc');
    });

    // 2. Seeding an empty doc via initialize() with a pre-populated $initialEditorState
    // leaves external holder checking active for subsequent incremental reads.
    const emptySeedPeer = bindPeer(91, {
      $initialEditorState: () => {
        const p = $createParagraphNode().append($createTextNode('seed init'));
        $setState(p, blockIdState, 'seed_init_id');
        $getRoot().append(p);
      },
      nodes: BASIC,
    });
    emptySeedPeer.binding.initialize();
    await idle();
    emptySeedPeer.editor.read(() => {
      expect($getBlockById('seed_init_id')?.getTextContent()).toBe('seed init');
    });

    const collidingSeedPeer = bindPeer(95, {nodes: BASIC});
    collidingSeedPeer.binding.initialize();
    await idle();
    collidingSeedPeer.editor.update(() => {
      const p = $createParagraphNode().append(
        $createTextNode('remote seed collision'),
      );
      $setState(p, blockIdState, 'seed_init_id');
      $getRoot().append(p);
    });
    await idle();
    const seedLookupSpy = vi.spyOn(
      emptySeedPeer.blockIdsOutput!,
      '$getBlockById',
    );
    deliver(collidingSeedPeer, emptySeedPeer);
    await idle();
    expect(seedLookupSpy).toHaveBeenCalledWith('seed_init_id');
    seedLookupSpy.mockRestore();
    emptySeedPeer.editor.read(() => {
      const children = $getRoot().getChildren();
      const ids = children.map(c => $getBlockId(c));
      expect(children.length).toBe(2);
      expect(new Set(ids).size).toBe(2);
      expect(ids.filter(x => x === 'seed_init_id').length).toBe(1);
    });

    // 3. Exception thrown mid-read inside $readAllInner must reset skipExternalHolders via finally.
    let thrownIndex: BlockIdIndex | undefined;
    const spy = vi
      .spyOn(BlockIdIndex.prototype, 'noteStoredId')
      .mockImplementationOnce(function (this: BlockIdIndex) {
        thrownIndex = this;
        throw new Error('injected initial read failure');
      });
    const abortTemplateEditor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [BlockIdExtension],
        name: 'template-source-abort',
        nodes: () => BASIC,
      }),
    );
    onTestFinished(() => abortTemplateEditor.dispose());
    abortTemplateEditor.update(
      () => {
        const t = $createParagraphNode().append($createTextNode('pre-abort'));
        $setState(t, blockIdState, 'dup_with_template');
        $getRoot().append(t);
      },
      {discrete: true},
    );
    const failingPeer = bindPeer(92, {
      $initialEditorState: abortTemplateEditor.getEditorState(),
      nodes: BASIC,
      rethrowOnError: false,
      selfCheck: false,
      state: storedBytes,
    });
    failingPeer.binding.initialize();
    await idle();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect(failingPeer.binding.status).toBe('readonly');
    expect(failingPeer.warnings.length).toBeGreaterThan(0);
    expect(thrownIndex).toBeDefined();
    const postAbortSpy = vi.spyOn(failingPeer.blockIdsOutput!, '$getBlockById');
    failingPeer.editor.read(() => {
      thrownIndex!.noteStoredId('after_abort_key', 'dup_with_template');
    });
    expect(postAbortSpy).toHaveBeenCalledWith('dup_with_template');
    postAbortSpy.mockRestore();

    // 4. Subsequent incremental read collides with a locally written block (indexed in
    // BlockIdExtension, NOT yet in BlockIdIndex.holdersOf because Writer wrote it without a read):
    // skipExternalHolders is false, so noteStoredId consults blockIdHolder('ext_surviving')
    // and resolves the duplicate deterministically across both peers and readYState.
    const peerA = bindPeer(93, {nodes: BASIC, state: storedBytes});
    const peerB = bindPeer(94, {nodes: BASIC, state: storedBytes});
    peerA.binding.initialize();
    peerB.binding.initialize();
    await idle();

    peerA.editor.update(() => {
      const ext = $createParagraphNode().append(
        $createTextNode('local external holder'),
      );
      $setState(ext, blockIdState, 'ext_surviving');
      $getRoot().getFirstChild()!.insertBefore(ext);
    });
    await idle();

    peerB.editor.update(() => {
      const rem = $createParagraphNode().append(
        $createTextNode('remote incoming'),
      );
      $setState(rem, blockIdState, 'ext_surviving');
      $getRoot().append(rem);
    });
    await idle();

    const extLookupSpy = vi.spyOn(peerA.blockIdsOutput!, '$getBlockById');
    deliver(peerB, peerA);
    deliver(peerA, peerB);
    await idle();
    expect(extLookupSpy).toHaveBeenCalledWith('ext_surviving');
    extLookupSpy.mockRestore();

    const freshExt = readYState(
      Y.encodeStateAsUpdate(peerA.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: BASIC,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(peerA.editor)).toEqual(freshExt);
    expect(collectTypedIds(peerB.editor)).toEqual(freshExt);
    peerA.editor.read(() => {
      const children = $getRoot().getChildren();
      const ids = children.map(c => $getBlockId(c));
      expect(new Set(ids).size).toBe(children.length);
      expect(ids.filter(x => x === 'ext_surviving').length).toBe(1);
    });
  });

  test('composition hold-back keeps held marker blockId (both undefined and stored) until composition ends', async () => {
    const baseState = seedYState(
      {
        extensions: [
          configExtension(BlockIdExtension, {
            generateId: (() => {
              let k = 0;
              return () => `comp_${++k}`;
            })(),
            repairTransforms: false,
          }),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        const storedPara = $createParagraphNode().append(
          $createTextNode('stored'),
        );
        $setState(storedPara, blockIdState, 'orig_comp_id');
        $getRoot().append(storedPara);
      },
    );

    const peerA = bindPeer(101, {
      nodes: MIXED_NODES,
      selfCheck: false,
      state: baseState,
    });
    const peerB = bindPeer(102, {
      nodes: MIXED_NODES,
      selfCheck: false,
      state: baseState,
    });
    peerA.binding.initialize();
    peerB.binding.initialize();
    await idle();

    // Case 1: peerA composes on storedPara (orig_comp_id) while peerB changes it
    // to 'remote_changed'; peerA keeps 'orig_comp_id' until composition ends.
    let compTextKey = '';
    peerA.editor.update(() => {
      const p = $getRoot().getFirstChild() as ParagraphNode;
      const t = p.getFirstChild() as TextNode;
      t.select(6, 6);
      $setCompositionKey(t.getKey());
      compTextKey = t.getKey();
    });

    peerB.editor.update(() => {
      const p = $getRoot().getFirstChild() as ParagraphNode;
      $setState(p, blockIdState, 'remote_changed');
    });
    await idle();
    deliver(peerB, peerA);
    await idle();

    expect(
      peerA.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe('orig_comp_id');

    // Type during composition (exercises $placeLineId -> shownBlockId while Hidden.marker holds changes).
    peerA.editor.update(() => {
      const t = $getNodeByKey(compTextKey) as TextNode;
      t.setTextContent('stored!');
      t.select(7, 7);
    });
    await idle();
    expect(
      peerA.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe('orig_comp_id');

    // End composition -> peerA adopts remote_changed and matches fresh readYState.
    peerA.editor.update(() => $setCompositionKey(null));
    await idle();
    deliver(peerA, peerB);
    await idle();

    const freshAfterComp = readYState(
      Y.encodeStateAsUpdate(peerB.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: MIXED_NODES,
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(peerA.editor)).toEqual(freshAfterComp);
    expect(collectTypedIds(peerB.editor)).toEqual(freshAfterComp);
    expect(
      peerA.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe('remote_changed');

    // Case 2: peerA composes on a marker whose stored s:blockId is initially undefined
    // (`was.get('s:blockId') === undefined` in Hidden.marker) while peerB adds one;
    // then in Case 3, peerB deletes s:blockId (`was` string, `now` undefined).
    const unnamedSeed = seedYState(
      {
        extensions: [],
        nodes: [ParagraphNode, TextNode],
        onWarn: null,
        schemaVersion: 1,
      },
      () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('plain')),
          $createParagraphNode().append($createTextNode('stored_del')),
        );
      },
    );
    const dUnnamed = createYDoc(unnamedSeed, {gc: false});
    onTestFinished(() => dUnnamed.destroy());
    const markersUnnamed = rootMarkers(dUnnamed);
    dUnnamed.transact(() => {
      markersUnnamed[1].setAttr('s:blockId', 'will_delete_during_comp');
    }, NET);
    const bytesUnnamed = Y.encodeStateAsUpdate(dUnnamed);

    const pU1 = bindPeer(103, {
      nodes: [ParagraphNode, TextNode],
      selfCheck: false,
      state: bytesUnnamed,
    });
    const pU2 = bindPeer(104, {
      nodes: [ParagraphNode, TextNode],
      selfCheck: false,
      state: bytesUnnamed,
    });
    pU1.binding.initialize();
    pU2.binding.initialize();
    await idle();

    let plainKey = '';
    const beforeUnnamedId = pU1.editor
      .getEditorState()
      .read(() => $getBlockId($getRoot().getFirstChild()!));
    expect(beforeUnnamedId).toMatch(/^y/);
    pU1.editor.update(() => {
      const first = $getRoot().getFirstChild() as ParagraphNode;
      const t = first.getFirstChild() as TextNode;
      t.select(5, 5);
      $setCompositionKey(t.getKey());
      plainKey = t.getKey();
    });

    const markersU2 = rootMarkers(pU2.doc);
    pU2.doc.transact(() => {
      markersU2[0].setAttr('s:blockId', 'remote_added_during_comp');
    }, NET);
    await idle();
    deliver(pU2, pU1);
    await idle();

    expect(
      pU1.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe(beforeUnnamedId);

    pU1.editor.update(() => {
      const t = $getNodeByKey(plainKey) as TextNode;
      t.setTextContent('plain2');
      t.select(6, 6);
    });
    await idle();
    expect(
      pU1.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe(beforeUnnamedId);

    pU1.editor.update(() => $setCompositionKey(null));
    await idle();
    deliver(pU1, pU2);
    await idle();

    // Case 3: delete stored s:blockId remotely while composing on second paragraph.
    let delKey = '';
    pU1.editor.update(() => {
      const second = $getRoot().getChildAtIndex(1) as ParagraphNode;
      const t = second.getFirstChild() as TextNode;
      t.select(10, 10);
      $setCompositionKey(t.getKey());
      delKey = t.getKey();
    });
    pU2.doc.transact(() => {
      rootMarkers(pU2.doc)[1].deleteAttr('s:blockId');
    }, NET);
    await idle();
    deliver(pU2, pU1);
    await idle();

    expect(
      pU1.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getChildAtIndex(1)!)),
    ).toBe('will_delete_during_comp');

    pU1.editor.update(() => {
      const t = $getNodeByKey(delKey) as TextNode;
      t.setTextContent('stored_del!');
      t.select(11, 11);
    });
    await idle();
    expect(
      pU1.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getChildAtIndex(1)!)),
    ).toBe('will_delete_during_comp');

    pU1.editor.update(() => $setCompositionKey(null));
    await idle();
    deliver(pU1, pU2);
    await idle();

    const freshCase2 = readYState(
      Y.encodeStateAsUpdate(pU2.doc),
      {
        extensions: [
          configExtension(BlockIdExtension, {repairTransforms: false}),
        ],
        nodes: [ParagraphNode, TextNode],
        onWarn: null,
        schemaVersion: 1,
      },
      $collectTypedIds,
    );
    expect(collectTypedIds(pU1.editor)).toEqual(freshCase2);
    expect(collectTypedIds(pU2.editor)).toEqual(freshCase2);
    expect(
      pU1.editor
        .getEditorState()
        .read(() => $getBlockId($getRoot().getFirstChild()!)),
    ).toBe('remote_added_during_comp');
  });

  test('read-only placeholder for unregistered block type preserves stored blockId across initial and subsequent reads', async () => {
    const writer = bindPeer(110, {
      nodes: [HeadingNode, ParagraphNode, TextNode],
    });
    writer.binding.initialize();
    await idle();
    writer.editor.update(() => {
      const heading = $createHeadingNode('h2').append(
        $createTextNode('Missing heading'),
      );
      $setState(heading, blockIdState, 'heading_id');
      const para = $createParagraphNode().append($createTextNode('Known para'));
      $setState(para, blockIdState, 'para_id');
      $getRoot().append(heading, para);
    });
    await idle();

    // Reader omits HeadingNode -> opens read-only with a placeholder paragraph.
    const reader = bindPeer(111, {
      nodes: [ParagraphNode, TextNode],
      state: Y.encodeStateAsUpdate(writer.doc),
    });
    reader.binding.initialize();
    await idle();

    expect(reader.errors).toEqual([]);
    expect(reader.writes).toEqual([]);
    expect(reader.binding.status).toBe('readonly');
    expect(reader.collab.status).toEqual({
      cause: {code: 'unknown-node-types', types: ['heading']},
      kind: 'readonly',
    });

    reader.editor.read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(2);
      const placeholder = children[0];
      const para = children[1];
      expect($isParagraphNode(placeholder)).toBe(true);
      expect(placeholder.getType()).toBe('paragraph');
      expect(placeholder.getTextContent()).toBe('Missing heading');
      expect($getBlockId(placeholder)).toBe('heading_id');
      expect($getBlockById('heading_id')).toBe(placeholder);
      expect($getBlockId(para)).toBe('para_id');
      expect($getBlockById('para_id')).toBe(para);
    });

    // Updating the unknown heading remotely re-reads into the placeholder and
    // must still keep stored blockId 'heading_id' without writing back to Yjs.
    writer.editor.update(() => {
      const h = $getRoot().getFirstChild() as HeadingNode;
      (h.getFirstChild() as TextNode).setTextContent('Updated heading');
    });
    await idle();
    deliver(writer, reader);
    await idle();

    expect(reader.writes).toEqual([]);
    expect(reader.errors).toEqual([]);
    expect(reader.binding.status).toBe('readonly');
    reader.editor.read(() => {
      const placeholder = $getRoot().getFirstChild()!;
      expect($isParagraphNode(placeholder)).toBe(true);
      expect(placeholder.getTextContent()).toBe('Updated heading');
      expect($getBlockId(placeholder)).toBe('heading_id');
      expect($getBlockById('heading_id')).toBe(placeholder);
    });
  });

  test('read-only fallback when node class throws on importJSON or updateFromJSON preserves stored blockId', async () => {
    type SerializedSkew = SerializedElementNode & {mode?: string};
    function makeSkewClasses(type: string, base: typeof ElementNode) {
      class SkewV2 extends base {
        __mode = 'ok';
        static getType(): string {
          return type;
        }
        static clone(node: SkewV2): SkewV2 {
          const copy = new SkewV2(node.__key);
          copy.__mode = node.__mode;
          return copy;
        }
        static importJSON(json: SerializedSkew): SkewV2 {
          return new SkewV2().updateFromJSON(json);
        }
        updateFromJSON(json: LexicalUpdateJSON<SerializedSkew>): this {
          const self = super.updateFromJSON(json);
          self.__mode = json.mode ?? 'ok';
          return self;
        }
        exportJSON(): SerializedSkew {
          return {...super.exportJSON(), mode: this.__mode, type};
        }
        createDOM(): HTMLElement {
          throw new Error('headless');
        }
        updateDOM(): boolean {
          return false;
        }
      }
      class SkewV1 extends SkewV2 {
        static getType(): string {
          return type;
        }
        static clone(node: SkewV1): SkewV1 {
          const copy = new SkewV1(node.__key);
          copy.__mode = node.__mode;
          return copy;
        }
        static importJSON(json: SerializedSkew): SkewV1 {
          return new SkewV1().updateFromJSON(json);
        }
        updateFromJSON(json: LexicalUpdateJSON<SerializedSkew>): this {
          if (json.mode !== undefined && json.mode !== 'ok') {
            throw new Error(`unsupported mode: ${json.mode}`);
          }
          return super.updateFromJSON(json);
        }
      }
      return {SkewV1, SkewV2};
    }

    const skewLine = makeSkewClasses(
      'skew_line',
      ParagraphNode as unknown as typeof ElementNode,
    );
    const skewBox = makeSkewClasses('skew_box', ElementNode);

    const writer = bindPeer(112, {
      nodes: [ParagraphNode, TextNode, skewLine.SkewV2, skewBox.SkewV2],
    });
    writer.binding.initialize();
    await idle();
    writer.editor.update(() => {
      const line = $create(skewLine.SkewV2).append(
        $createTextNode('future line'),
      );
      line.__mode = 'future';
      $setState(line, blockIdState, 'throwing_line_id');

      const box = $create(skewBox.SkewV2);
      box.__mode = 'future';
      $setState(box, blockIdState, 'throwing_box_id');
      const inner = $createParagraphNode().append($createTextNode('inner ok'));
      $setState(inner, blockIdState, 'child_ok_id');
      box.append(inner);

      // Third block starts readable without stored id; later writer adds
      // both an unsupported mode and a stored id in one update.
      const incLine = $create(skewLine.SkewV2).append(
        $createTextNode('inc start'),
      );
      $getRoot().append(line, box, incLine);
    });
    await idle();

    // Strip incLine's stored id so updateFromJSON throw leaves an in-place
    // read starting from no prior storedIdOf entry.
    const docClean = createYDoc(Y.encodeStateAsUpdate(writer.doc), {
      gc: false,
    });
    const noExtWriter = bindPeer(113, {
      blockIds: false,
      doc: docClean,
      nodes: [ParagraphNode, TextNode, skewLine.SkewV2, skewBox.SkewV2],
    });
    noExtWriter.binding.initialize();
    await idle();
    noExtWriter.editor.update(() => {
      const inc = $getRoot().getChildAtIndex(2)!;
      $setState(inc, blockIdState, undefined);
    });
    await idle();

    // Reader 1: standalone throwing line class -> falls back to ParagraphNode.
    const writerLineOnly = bindPeer(115, {
      nodes: [ParagraphNode, TextNode, skewLine.SkewV2],
    });
    writerLineOnly.binding.initialize();
    await idle();
    writerLineOnly.editor.update(() => {
      const line = $create(skewLine.SkewV2).append(
        $createTextNode('future line only'),
      );
      line.__mode = 'future';
      $setState(line, blockIdState, 'throwing_line_only_id');
      $getRoot().append(line);
    });
    await idle();
    let spy19LineOnly!: ReturnType<typeof vi.spyOn>;
    const readerLineOnly = bindPeer(116, {
      nodes: [ParagraphNode, TextNode, skewLine.SkewV1],
      onBlockIdOutput: out => {
        spy19LineOnly = vi.spyOn(out, '$getBlockById');
      },
      state: Y.encodeStateAsUpdate(writerLineOnly.doc),
    });
    readerLineOnly.binding.initialize();
    await idle();
    expect(spy19LineOnly.mock.calls).toEqual([['throwing_line_only_id']]);
    spy19LineOnly.mockRestore();
    expect(readerLineOnly.errors).toEqual([]);
    expect(readerLineOnly.writes).toEqual([]);
    expect(readerLineOnly.collab.status).toEqual({
      cause: {code: 'unreadable-content', type: 'skew_line'},
      kind: 'readonly',
    });
    readerLineOnly.editor.read(() => {
      const fallback = $getRoot().getFirstChild()!;
      expect(fallback.getType()).toBe('skew_line');
      expect($isParagraphNode(fallback)).toBe(true);
      expect(fallback.getTextContent()).toBe('future line only');
      expect($getBlockId(fallback)).toBe('throwing_line_only_id');
      expect($getBlockById('throwing_line_only_id')).toBe(fallback);
    });

    // Reader 2: combined throwing stored container + line + incremental
    // updateFromJSON throw on existing line.
    let spy19Reader!: ReturnType<typeof vi.spyOn>;
    const reader = bindPeer(114, {
      nodes: [ParagraphNode, TextNode, skewLine.SkewV1, skewBox.SkewV1],
      onBlockIdOutput: out => {
        spy19Reader = vi.spyOn(out, '$getBlockById');
      },
      state: Y.encodeStateAsUpdate(noExtWriter.doc),
    });
    reader.binding.initialize();
    await idle();
    expect(spy19Reader.mock.calls).toEqual([
      ['y34_z'],
      ['throwing_box_id'],
      ['throwing_line_id'],
    ]);
    spy19Reader.mockRestore();

    expect(reader.errors).toEqual([]);
    expect(reader.writes).toEqual([]);
    expect(reader.binding.status).toBe('readonly');
    expect(reader.collab.status).toEqual({
      cause: {code: 'unreadable-content', type: 'skew_box'},
      kind: 'readonly',
    });

    reader.editor.read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(3);
      const fallbackLine = children[0];
      const fallbackBox = children[1] as ElementNode;
      const inner = fallbackBox.getFirstChild()!;
      expect(fallbackLine.getType()).toBe('skew_line');
      expect($isParagraphNode(fallbackLine)).toBe(true);
      expect(fallbackLine.getTextContent()).toBe('future line');
      expect($getBlockId(fallbackLine)).toBe('throwing_line_id');
      expect($getBlockById('throwing_line_id')).toBe(fallbackLine);

      expect(fallbackBox.getType()).toBe('skew_box');
      expect($getBlockId(fallbackBox)).toBe('throwing_box_id');
      expect($getBlockById('throwing_box_id')).toBe(fallbackBox);
      expect($getBlockId(inner)).toBe('child_ok_id');
      expect($getBlockById('child_ok_id')).toBe(inner);
    });

    // Incremental update on child 2 (storedId was undefined -> 'inc_throw_id'
    // + mode: 'future') throws inside updateFromJSON; $restoreNode keeps prior
    // state and ensureStoredShown still settles 'inc_throw_id'.
    noExtWriter.editor.update(() => {
      const inc = $getRoot().getChildAtIndex(2) as InstanceType<
        typeof skewLine.SkewV2
      >;
      inc.getWritable().__mode = 'future';
      $setState(inc, blockIdState, 'inc_throw_id');
    });
    await idle();
    deliver(noExtWriter, reader);
    await idle();

    expect(reader.writes).toEqual([]);
    expect(reader.errors).toEqual([]);
    reader.editor.read(() => {
      const inc = $getRoot().getChildAtIndex(2)!;
      expect($getBlockId(inc)).toBe('inc_throw_id');
      expect($getBlockById('inc_throw_id')).toBe(inc);
    });
  });
});
