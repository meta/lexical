/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// A block inside a list item (a table, a code block, a quote, a heading, a
// quote container) used to be lifted out of its list by every `@lexical/y`
// editor: the node structure normalization, which the binding runs on every
// write and on a seed, split the list around it, so a seed of a document
// that a plain Lexical load (and `@lexical/yjs` v2) keeps nested read back
// as list, block, list, the block with a new id. A downstream app's report:
// about 1.5% of its documents.
//
// A list item now holds its blocks in a body after its text
// (`ListItemBodyNode`, a shadow root that declares `children: 'block'`), and
// the normalization puts a block it finds in an item into the item's body
// instead of lifting it out. The item stays a line (its declared children
// are inline content, its nested group and the body, a class that always
// holds blocks as a shadow root), and the body is stored inside the item's
// line as a node of its own (`i:listitem-body`) holding blocks (`c: 'b'`),
// as a table cell holds them: Tab, Enter and type changes are marker
// writes, and an Enter in a line of the body is a marker in the body's own
// sequence. D145. The cases are those of meta/lexical#10119 (which kept the
// block itself in the item), checked against this shape.

import {$createCodeNode} from '@lexical/code';
import {
  $getBlockId,
  blockIdState,
  buildEditorFromExtensions,
  NodeStructureExtension,
} from '@lexical/extension';
import {
  $createListItemBodyNode,
  $createListItemNode,
  $createListNode,
  $handleListInsertParagraph,
  $isListItemBodyNode,
  $isListItemNode,
  $isListNode,
  ListItemBodyNode,
  ListItemNode,
  ListNode,
  type ListType,
  registerList,
} from '@lexical/list';
import {$createMarkNode} from '@lexical/mark';
import {$createHeadingNode} from '@lexical/rich-text';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
} from '@lexical/table';
import {$insertNodeToNearestRoot} from '@lexical/utils';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setState,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  type ElementNode,
  type LexicalNode,
  type SerializedLexicalNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {readYState, seedYState} from '../../../headless';
import {deriveStorageKind} from '../../../internal/Schema';
import {
  catalogAppExtension,
  catalogHeadlessConfig,
  type NodeShape,
  shape as catalogShape,
} from '../../catalog';
import {
  $createBoxNode,
  expectConverged,
  flush,
  mainNormalizes,
  NODES,
  Peer,
  setup,
} from '../../utils/harness';

/** The catalog shapes of blocks a list item keeps in its body. */
const KEPT: readonly NodeShape[] = [
  catalogShape('table/merged-cells'),
  catalogShape('table/list-in-cell'),
  catalogShape('code/highlighted'),
  catalogShape('code/plain-text'),
  catalogShape('quote/text'),
  catalogShape('quote-container/paragraphs'),
  catalogShape('heading/h2'),
  catalogShape('horizontal-rule/block'),
];

/** Where the block sits in its item: after text, alone, or before text. */
type Placement = 'after-text' | 'alone' | 'before-text';

/**
 * A list of `type` whose first item holds `block` placed as `at` says, a
 * second item, and an item wrapping a nested list whose item holds a second
 * copy placed the same way: the downstream repro (`after-text`), and the
 * same one level down. With `inBody`, each block is already in a body, as
 * the normalization leaves it.
 */
function $listWith(
  type: ListType,
  $block: () => LexicalNode,
  at: Placement = 'after-text',
  inBody = false,
): void {
  const item = () => $createListItemNode(type === 'check' ? false : undefined);
  const $held = () =>
    inBody ? $createListItemBodyNode().append($block()) : $block();
  const content = (text: string) =>
    at === 'alone'
      ? [$held()]
      : at === 'before-text'
        ? [$held(), $createTextNode(text)]
        : [$createTextNode(text), $held()];
  $getRoot().append(
    $createListNode(type).append(
      item().append(...content('outer item')),
      item().append($createTextNode('after')),
      item().append(
        $createListNode(type).append(item().append(...content('inner item'))),
      ),
    ),
  );
}

type Tree = {readonly type: string; readonly children?: readonly Tree[]};

/**
 * Each top-level node's type, how many blocks sit inside list items (in a
 * body: the body is the item's), and how many sit in an item outside a body.
 */
function outline(root: Tree): {top: string[]; nested: number; bare: number} {
  let nested = 0;
  let bare = 0;
  const walk = (node: Tree, inItem: boolean, inBody: boolean) => {
    for (const child of node.children || []) {
      if (child.type === 'listitem-body') {
        walk(child, inItem, true);
        continue;
      }
      const block = !['text', 'linebreak', 'tab', 'code-highlight'].includes(
        child.type,
      );
      if (
        inItem &&
        block &&
        child.type !== 'list' &&
        child.type !== 'listitem'
      ) {
        nested++;
        if (!inBody) {
          bare++;
        }
        continue;
      }
      walk(child, inItem || child.type === 'listitem', false);
    }
  };
  walk(root, false, false);
  return {bare, nested, top: (root.children || []).map(c => c.type)};
}

/** The document as a plain Lexical load of the same app holds it. */
function plainLoad(
  $build: () => void,
  withStructure = false,
): SerializedLexicalNode {
  using editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: withStructure
        ? [catalogAppExtension(), NodeStructureExtension]
        : [catalogAppExtension()],
      name: 'plain-load',
    }),
  );
  editor.update(
    () => {
      $getRoot().clear();
      $build();
    },
    {discrete: true},
  );
  return editor.getEditorState().toJSON().root;
}

describe('storage of a list item that holds a body', () => {
  test('a list item is still a line, and its body a container of blocks', () => {
    // A list item that derived `nested` would conflict with the `k:listitem`
    // every room has recorded, and open read only.
    expect(deriveStorageKind(ListItemNode)).toBe('line');
    expect(deriveStorageKind(ListNode)).toBe('group');
    expect(deriveStorageKind(ListItemBodyNode)).toBe('nested');
  });

  test('the body is stored in the item line as a node holding blocks', () => {
    const state = seedYState(catalogHeadlessConfig(), () =>
      $listWith('bullet', catalogShape('code/plain-text').$block),
    );
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const root = doc.get('lexical-y');
    const stored = JSON.stringify(root.toJSON());
    // The body sits before the item's marker, in the root's sequence, and
    // the code block is a line of the body's own sequence.
    expect(stored).toMatch(
      /"outer item",\{"name":"i:listitem-body".*?\},\{"name":"¶","attrs":\{"t":"listitem"/,
    );
    expect(stored).not.toContain('"i:code"');
    expect(stored).not.toContain('"b:code"');
    expect(root.getAttr('k:listitem')).toBe('line');
    expect(root.getAttr('k:listitem-body')).toBe('nested');
  });
});

describe('a block inside a list item', () => {
  const cells = (['bullet', 'number', 'check'] as const).flatMap(type =>
    KEPT.flatMap(block =>
      (['after-text', 'alone', 'before-text'] as const).map(
        at => [type, block, at] as const,
      ),
    ),
  );
  for (const [type, block, at] of cells) {
    test(`${block.name} ${at} in a ${type} list item: a seed keeps it in the item, in a body`, () => {
      const $build = () => $listWith(type, block.$block, at);
      // A plain load (no normalization) holds the block in the item, as
      // `@lexical/yjs` v2 does; the seed puts it in the item's body.
      const plain = plainLoad($build);
      expect(outline(plain as Tree)).toEqual({
        bare: 2,
        nested: 2,
        top: ['list'],
      });
      const config = catalogHeadlessConfig();
      const state = seedYState(config, $build);
      const read = readYState(state, config, () =>
        $getEditor().getEditorState().toJSON(),
      );
      expect(outline(read.root as Tree)).toEqual({
        bare: 0,
        nested: 2,
        top: ['list'],
      });
      // What a structure-enforcing editor makes of the same document, and
      // the document built with its bodies.
      expect(read.root).toEqual(plainLoad($build, true));
      expect(read.root).toEqual(
        plainLoad(() => $listWith(type, block.$block, at, true)),
      );
    });
  }

  test('a nested block that holds text keeps its block id through a seed and a read', () => {
    // BlockIdExtension's default names a nested block that holds text (a
    // code block, a heading, a quote) and no nested wrapper (a table).
    const config = catalogHeadlessConfig({blockIds: 'enabled'});
    let n = 0;
    const $code = () => {
      const code = catalogShape('code/plain-text').$block();
      $setState(code, blockIdState, `nested-code-${++n}`);
      return code;
    };
    const state = seedYState(config, () => $listWith('bullet', $code));
    const ids = readYState(state, config, () =>
      $getRoot()
        .getAllTextNodes()
        .map(text => text.getParent()!)
        .filter(node => node.getType() === 'code')
        .map(node => {
          const body = node.getParent();
          return [
            $getBlockId(node),
            $isListItemBodyNode(body) && $isListItemNode(body.getParent()),
          ];
        }),
    );
    expect(ids).toEqual([
      ['nested-code-1', true],
      ['nested-code-2', true],
    ]);
  });

  test('blocks next to a body in the same item go into that body, in order', () => {
    const $build = () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append(
            $createTextNode('text'),
            $createHeadingNode('h2').append($createTextNode('before')),
            $createListItemBodyNode().append(
              $createParagraphNode().append($createTextNode('kept')),
            ),
            $createCodeNode().append($createTextNode('after')),
          ),
        ),
      );
    const config = catalogHeadlessConfig();
    const read = readYState(seedYState(config, $build), config, () => {
      const item = (
        $getRoot().getFirstChildOrThrow() as ListNode
      ).getFirstChildOrThrow() as ListItemNode;
      return item
        .getChildren()
        .map(child =>
          $isListItemBodyNode(child)
            ? child.getChildren().map(block => block.getType())
            : child.getType(),
        );
    });
    expect(read).toEqual(['text', ['heading', 'paragraph', 'code']]);
  });
});

const $cell = (text: string) =>
  $createTableCellNode().append(
    $createParagraphNode().append($createTextNode(text)),
  );

/** The downstream repro: `- outer item`, a 2×2 table in it, `- after`. */
function $repro(): void {
  $getRoot().append(
    $createListNode('bullet').append(
      $createListItemNode().append(
        $createTextNode('outer item'),
        $createTableNode().append(
          $createTableRowNode().append($cell('a'), $cell('b')),
          $createTableRowNode().append($cell('c'), $cell('d')),
        ),
      ),
      $createListItemNode().append($createTextNode('after')),
    ),
  );
}

const $list = (): ListNode => {
  const list = $getRoot().getFirstChildOrThrow();
  if (!$isListNode(list)) {
    throw new Error('expected a list first');
  }
  return list;
};

const $item = (i: number): ListItemNode =>
  $list().getChildAtIndex(i) as ListItemNode;

const $typeIn = (node: LexicalNode | null, at: number, text: string) => {
  if (!$isTextNode(node)) {
    throw new Error('expected text');
  }
  node.select(at, at).insertText(text);
};

/** The body of the first item that holds one. */
const $body = (): ListItemBodyNode => {
  for (const item of $list().getChildren()) {
    const last = $isElementNode(item) ? item.getLastChild() : null;
    if ($isListItemBodyNode(last)) {
      return last;
    }
  }
  throw new Error('expected a body');
};

const $cellText = (cell: number) => $body().getAllTextNodes()[cell];

const TABLE = (a = 'a', b = 'b', c = 'c', d = 'd') =>
  `table(tablerow(tablecell(paragraph(${JSON.stringify(a)})) ` +
  `tablecell(paragraph(${JSON.stringify(b)}))) ` +
  `tablerow(tablecell(paragraph(${JSON.stringify(c)})) ` +
  `tablecell(paragraph(${JSON.stringify(d)}))))`;

const NESTED = (a: string, outer = 'outer item', after = 'after') =>
  `list[bullet](listitem(${JSON.stringify(outer)} listitem-body(${TABLE(a)})) ` +
  `listitem(${JSON.stringify(after)}))`;

describe('a block inside a list item, live', () => {
  test('the first edit keeps it nested, and every client and a reload agree', async () => {
    const {a, b, peers} = await setup($repro);
    expect(a.describe()).toBe(NESTED('a'));
    expect(b.describe()).toBe(NESTED('a'));
    a.update(() => $typeIn($item(1).getFirstChild(), 5, '!'));
    await flush();
    await expectConverged(peers, NESTED('a', 'outer item', 'after!'));
    expect(b.describe()).toBe(NESTED('a', 'outer item', 'after!'));
  });

  test('concurrent typing in the item text and in a cell of its table', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => $typeIn($item(0).getFirstChild(), 5, ' X'));
    b.update(() => $typeIn($cellText(0), 1, 'Y'));
    await sync();
    await expectConverged(peers, NESTED('aY', 'outer X item'));
  });

  test('Enter in the item text while a collaborator types in the table: the body goes with the text after the caret', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => {
      const text = $item(0).getFirstChild();
      if ($isTextNode(text)) {
        text.select(5, 5).insertParagraph();
      }
    });
    b.update(() => $typeIn($cellText(3), 1, 'Z'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("outer") listitem(" item" listitem-body(' +
        TABLE('a', 'b', 'c', 'dZ') +
        ')) listitem("after"))',
    );
  });

  test('Enter at the end of the item text, while a collaborator types in the table', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => {
      const text = $item(0).getFirstChild();
      if ($isTextNode(text)) {
        text.select(10, 10);
      }
      $handleListInsertParagraph();
    });
    b.update(() => $typeIn($cellText(1), 1, 'Q'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("outer item" listitem-body(' +
        TABLE('a', 'bQ') +
        ')) listitem() listitem("after"))',
    );
  });

  test('indenting the item that holds the table, while a collaborator types in it', async () => {
    const {a, b, peers, offline, sync} = await setup(() => {
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('first')),
        ),
      );
      $repro();
      // One list: the normalization merges the two adjacent bullet lists.
    });
    offline();
    a.update(() => $item(1).setIndent(1));
    b.update(() => $typeIn($cellText(0), 1, 'V'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("first") listitem(list[bullet](listitem("outer item" listitem-body(' +
        TABLE('aV') +
        ')))) listitem("after"))',
    );
  });

  test('changing the list type of an item with a body, while a collaborator types in the body', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => $list().setListType('number'));
    b.update(() => $typeIn($cellText(2), 1, 'T'));
    await sync();
    await expectConverged(
      peers,
      'list[number](listitem("outer item" listitem-body(' +
        TABLE('a', 'b', 'cT') +
        ')) listitem("after"))',
    );
  });

  test('two collaborators typing in the same cell of the body at once', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => $typeIn($cellText(0), 1, '1'));
    b.update(() => $typeIn($cellText(0), 0, '2'));
    await sync();
    await expectConverged(peers, NESTED('2a1'));
  });

  test('a paragraph added to the body while a collaborator types in the item text', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() =>
      $body().append($createParagraphNode().append($createTextNode('note'))),
    );
    b.update(() => $typeIn($item(0).getFirstChild(), 0, '> '));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("> outer item" listitem-body(' +
        TABLE() +
        ' paragraph("note"))) listitem("after"))',
    );
  });
});

/**
 * A list whose first item holds `$holder()` with "head tail" in its body,
 * after the item's own text.
 */
const $withLine = ($holder: () => ElementNode) => () =>
  $getRoot().append(
    $createListNode('bullet').append(
      $createListItemNode().append(
        $createTextNode('outer'),
        $createListItemBodyNode().append(
          $holder().append($createTextNode('head tail')),
        ),
      ),
      $createListItemNode().append($createTextNode('after')),
    ),
  );

describe('a line in a list item body, split by an Enter', () => {
  // In #10119 a heading or quote in a list item was a node of its own in the
  // item's line, whose single sequence holds one line, so an Enter in it
  // wrote the text after the caret again and a collaborator's typing there
  // landed before the caret. In a body it is a line of the body's own
  // sequence: an Enter is a marker, and that typing stays where it was
  // typed.
  const CASES = [
    [
      'heading',
      () => $createHeadingNode('h2'),
      'listitem("outer" listitem-body(heading[h2]("head") heading[h2](" tailB")))',
    ],
    [
      'paragraph',
      () => $createParagraphNode(),
      'listitem("outer" listitem-body(paragraph("head") paragraph(" tailB")))',
    ],
    [
      'code',
      () => $createCodeNode(),
      'listitem("outer" listitem-body(code("head" br " tailB")))',
    ],
  ] as const;
  for (const [name, $holder, expected] of CASES) {
    test(`${name}: what a collaborator types after the caret stays after it`, async () => {
      const {a, b, peers, offline, sync} = await setup($withLine($holder));
      const $head = () =>
        $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent().startsWith('head'))!;
      offline();
      a.update(() => $head().select(4, 4).insertParagraph());
      b.update(() => $head().select(9, 9).insertText('B'));
      await sync();
      await expectConverged(
        peers,
        `list[bullet](${expected} listitem("after"))`,
      );
    });
  }
});

describe('a list item body, with a client that does not have the type', () => {
  test('it opens the document read only and writes nothing', async () => {
    const t = await setup($repro, {ids: [1, 2]});
    const before = t.a.describe();
    const older = new Peer(
      3,
      t.a.net,
      NODES.filter(k => k !== ListItemBodyNode),
    );
    Y.applyUpdate(older.doc, Y.encodeStateAsUpdate(t.a.doc), t.a.net);
    older.binding.initialize();
    expect(older.binding.status).toBe('readonly');
    expect(older.editor.isEditable()).toBe(false);
    expect(
      older.warnings.some(w => w.startsWith('unregistered node types')),
    ).toBe(true);
    // A programmatic edit there is not written.
    older.update(() => {
      const text = $getRoot().getAllTextNodes()[0];
      if (text) {
        text.select(0, 0).insertText('older ');
      }
    });
    await t.sync();
    expect(t.a.describe()).toBe(before);
    expect(t.b.describe()).toBe(before);
  });

  test('a client without the type still lifts blocks out of its own lists', async () => {
    const nodes = NODES.filter(k => k !== ListItemBodyNode);
    const {a, peers} = await setup($repro, {nodes});
    expect(a.describe()).toBe(
      'list[bullet](listitem("outer item")) / ' +
        TABLE() +
        ' / list[bullet](listitem("after"))',
    );
    await expectConverged(peers);
  });
});

describe('a block written into a list item without the normalization', () => {
  // An update with `skipTransforms` that puts a heading in an item is
  // stored as it is, and the binding's normalization of it then moves the
  // heading into the item's body. Stored as a line of the container (as a
  // line written into a line of a class with no body is), that move joined
  // the heading's line to the item's and rewrote the item's marker: with a
  // block a collaborator put after the old marker and a body another added
  // to the item at the same time, the item's text and that body were left
  // without a marker, and read as a paragraph holding a body (found by the
  // unnormalized-writes fuzz, seed 36). Stored as a node inside the item's
  // line, the marker is never rewritten.
  for (const ids of [
    [1, 2, 3],
    [1, 3, 2],
    [2, 1, 3],
    [2, 3, 1],
    [3, 1, 2],
    [3, 2, 1],
  ]) {
    test(`keeps the item's marker (ids ${ids})`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('two')),
            ),
            $createParagraphNode().append($createTextNode('gamma')),
          ),
        {ids},
      );
      t.offline();
      const raw = (peer: Peer, fn: () => void) =>
        peer.editor.update(fn, {discrete: true, skipTransforms: true});
      const $two = () =>
        $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent() === 'two')!;
      const $heading = (text: string) =>
        $createHeadingNode('h3').append($createTextNode(text));
      raw(t.a, () =>
        ($getRoot().getLastChildOrThrow() as ElementNode).splice(0, 0, [
          $createBoxNode().append(
            $createParagraphNode().append($createTextNode('box')),
          ),
        ]),
      );
      t.a.update(() => $two().getParentOrThrow().append($heading('A')));
      raw(t.b, () => $two().getParentOrThrow().append($heading('B')));
      raw(t.c, () => $two().select(3, 3).insertParagraph());
      await t.sync();
      await expectConverged(t.peers);
      expect(t.a.describe()).toMatch(
        /^list\[bullet\]\(listitem\("two" listitem-body/,
      );
      for (const peer of t.peers) {
        expect(mainNormalizes(peer)).toBe(null);
      }
    });
  }
});

type StoredItem = {
  readonly id: {readonly client: number; readonly clock: number};
  readonly deleted: boolean;
  readonly right: StoredItem | null;
  readonly content: {readonly type?: {readonly name?: string}};
};

/**
 * The ids of the stored bodies (`i:listitem-body`), at any depth of the
 * root's sequence (a body in a nested item's line is in the root's
 * sequence too: lists are stored flat), that are not deleted.
 */
function storedBodies(peer: Peer): string[] {
  const out: string[] = [];
  for (
    let it = (
      peer.doc.get('lexical-y') as unknown as {_start: StoredItem | null}
    )._start;
    it !== null;
    it = it.right
  ) {
    if (!it.deleted && it.content.type?.name === 'i:listitem-body') {
      out.push(`${it.id.client}:${it.id.clock}`);
    }
  }
  return out;
}

describe('edits around a body are marker writes: the stored body is kept', () => {
  const $setup = () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $createListItemNode().append($createTextNode('first')),
        $createListItemNode().append(
          $createTextNode('second'),
          $createListItemBodyNode().append(
            $createParagraphNode().append($createTextNode('note')),
          ),
        ),
      ),
    );
  const EDITS: readonly [string, () => void][] = [
    ['Tab (indent)', () => $item(1).setIndent(1)],
    ['a change of the list type', () => $list().setListType('number')],
    ['a check list', () => $list().setListType('check')],
    [
      'Enter at the end of the item text',
      () => {
        const text = $item(1).getFirstChild();
        if ($isTextNode(text)) {
          text.select(6, 6);
        }
        $handleListInsertParagraph();
      },
    ],
    [
      'Enter in the middle of the item text',
      () => {
        const text = $item(1).getFirstChild();
        if ($isTextNode(text)) {
          text.select(3, 3).insertParagraph();
        }
      },
    ],
  ];
  for (const [name, $edit] of EDITS) {
    test(`${name}, while a collaborator types in the body`, async () => {
      const {a, b, peers, offline, sync} = await setup($setup);
      const before = storedBodies(a);
      expect(before.length).toBe(1);
      offline();
      a.update($edit);
      // The author's own write keeps the stored body.
      expect(storedBodies(a)).toEqual(before);
      b.update(() => {
        const note = $getRoot()
          .getAllTextNodes()
          .find(n => n.getTextContent() === 'note')!;
        note.select(4, 4).insertText('!');
      });
      await sync();
      await expectConverged(peers);
      expect(storedBodies(a)).toEqual(before);
      expect(a.read(() => $getRoot().getTextContent())).toContain('note!');
    });
  }
});

// Edits at the boundary of a list item's text and its body never move text
// between the item's line and the body: a move between containers is a
// delete and a copy, which a collaborator's concurrent edit of the moved
// text does not follow, so that edit would be lost or land elsewhere. D147.
describe('edits at the boundary of an item and its body keep a collaborator’s typing', () => {
  const $labelAndBody =
    (...paragraphs: string[]) =>
    () =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append(
            $createTextNode('head tail'),
            $createListItemBodyNode().append(
              ...paragraphs.map(text =>
                $createParagraphNode().append($createTextNode(text)),
              ),
            ),
          ),
        ),
      );
  const $label = () => $item(0).getFirstChild() as LexicalNode;
  const $bodyText = (i: number) => $body().getAllTextNodes()[i];
  /** Runs `$fn` with the list's commands registered, as the editor has. */
  const $withList = ($fn: () => void) => () => {
    const unregister = registerList($getEditor());
    try {
      $fn();
    } finally {
      unregister();
    }
  };

  test('forward Delete at the end of the item text, while a collaborator types in the body’s first paragraph', async () => {
    const {a, b, peers, offline, sync} = await setup($labelAndBody('foobar'));
    offline();
    a.update(
      $withList(() => {
        const label = $label();
        if ($isTextNode(label)) {
          label.select(9, 9);
        }
        $getEditor().dispatchCommand(DELETE_CHARACTER_COMMAND, false);
      }),
    );
    b.update(() => $typeIn($bodyText(0), 3, '!'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("head tail" listitem-body(paragraph("foo!bar"))))',
    );
  });

  test('Backspace at the start of the body’s first paragraph, while a collaborator types in it', async () => {
    const {a, b, peers, offline, sync} = await setup($labelAndBody('foobar'));
    offline();
    // What Backspace runs there (RangeSelection.deleteCharacter collapses the
    // block's nearest ancestor at its start, the body); the list unit tests
    // run the keystroke itself.
    a.update(() => {
      $bodyText(0).select(0, 0);
      $body().collapseAtStart();
    });
    b.update(() => $typeIn($bodyText(0), 3, '!'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("head tail" listitem-body(paragraph("foo!bar"))))',
    );
  });

  test('a block inserted in the middle of the item text, while a collaborator types in the text after the caret', async () => {
    const {a, b, peers, offline, sync} = await setup(() =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append($createTextNode('head tail')),
        ),
      ),
    );
    offline();
    a.update(() => {
      const label = $label();
      if ($isTextNode(label)) {
        label.select(4, 4);
      }
      $insertNodeToNearestRoot(
        $createHeadingNode('h2').append($createTextNode('BLOCK')),
      );
    });
    b.update(() => $typeIn($label(), 7, '!'));
    await sync();
    // The typing stays where it was typed, in the item's own text.
    await expectConverged(
      peers,
      'list[bullet](listitem("head ta!il" listitem-body(heading[h2]("BLOCK") paragraph())))',
    );
  });

  test('a table pasted in the middle of the item text, while collaborators type in the text after the caret and in the body', async () => {
    const {peers, offline, sync} = await setup($labelAndBody('foobar'), {
      ids: [1, 2, 3],
    });
    const [a, b, c] = peers;
    offline();
    a.update(() => {
      const label = $label();
      if ($isTextNode(label)) {
        label.select(4, 4);
      }
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertNodes([
          $createTableNode().append(
            $createTableRowNode().append(
              $createTableCellNode().append(
                $createParagraphNode().append($createTextNode('cell')),
              ),
            ),
          ),
        ]);
      }
    });
    b.update(() => $typeIn($label(), 7, '!'));
    c.update(() => $typeIn($bodyText(0), 3, '?'));
    await sync();
    const text = a.read(() => $getRoot().getTextContent());
    await expectConverged(peers);
    expect(text).toContain('head ta!il');
    expect(text).toContain('foo?bar');
  });

  test('a heading and a paragraph pasted in the middle of the item text, while collaborators type in the text after the caret and in the body', async () => {
    const {peers, offline, sync} = await setup($labelAndBody('foobar'), {
      ids: [3, 2, 1],
    });
    const [a, b, c] = peers;
    offline();
    a.update(() => {
      const label = $label();
      if ($isTextNode(label)) {
        label.select(4, 4);
      }
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertNodes([
          $createHeadingNode('h2').append($createTextNode('BLOCK')),
          $createParagraphNode().append($createTextNode('pasted')),
        ]);
      }
    });
    b.update(() => $typeIn($label(), 7, '!'));
    c.update(() => $typeIn($bodyText(0), 3, '?'));
    await sync();
    const text = a.read(() => $getRoot().getTextContent());
    await expectConverged(peers);
    expect(text).toContain('headBLOCK ta!il');
    expect(text).toContain('foo?bar');
  });

  for (const ids of [
    [1, 2],
    [2, 1],
  ]) {
    test(`a heading and a paragraph pasted in the middle of the text of an item without a body, while a collaborator types after the caret (ids ${ids})`, async () => {
      const {a, b, peers, offline, sync} = await setup(
        () =>
          $getRoot().append(
            $createListNode('bullet').append(
              $createListItemNode().append($createTextNode('head tail')),
            ),
          ),
        {ids},
      );
      offline();
      a.update(() => {
        const label = $label();
        if ($isTextNode(label)) {
          label.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([
            $createHeadingNode('h2').append($createTextNode('BLOCK')),
            $createParagraphNode().append($createTextNode('pasted')),
          ]);
        }
      });
      b.update(() => $typeIn($label(), 7, '!'));
      await sync();
      await expectConverged(
        peers,
        'list[bullet](listitem("head ta!il" listitem-body(heading[h2]("BLOCK") paragraph("pasted"))))',
      );
    });

    test(`one paragraph pasted in the text of an item with a body, while a collaborator types after the caret (ids ${ids})`, async () => {
      const {a, b, peers, offline, sync} = await setup($labelAndBody('note'), {
        ids,
      });
      offline();
      a.update(() => {
        const label = $label();
        if ($isTextNode(label)) {
          label.select(4, 4);
        }
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([
            $createParagraphNode().append($createTextNode('one')),
          ]);
        }
      });
      b.update(() => $typeIn($label(), 7, '!'));
      await sync();
      await expectConverged(
        peers,
        'list[bullet](listitem("headone ta!il" listitem-body(paragraph("note"))))',
      );
    });
  }

  test('a block inserted in the middle of item text inside a mark, while a collaborator types in the text after the caret', async () => {
    const {a, b, peers, offline, sync} = await setup(() =>
      $getRoot().append(
        $createListNode('bullet').append(
          $createListItemNode().append(
            $createMarkNode(['m']).append($createTextNode('head tail')),
          ),
        ),
      ),
    );
    offline();
    a.update(() => {
      $item(0).getAllTextNodes()[0].select(4, 4);
      $insertNodeToNearestRoot(
        $createHeadingNode('h2').append($createTextNode('BLOCK')),
      );
    });
    b.update(() => $typeIn($item(0).getAllTextNodes()[0], 7, '!'));
    await sync();
    await expectConverged(peers);
    expect(a.read(() => $item(0).getTextContent())).toContain('head ta!il');
  });

  test('a block inserted in the middle of the item text before a body, while a collaborator types in the body', async () => {
    const {a, b, peers, offline, sync} = await setup($labelAndBody('note'));
    offline();
    a.update(() => {
      const label = $label();
      if ($isTextNode(label)) {
        label.select(4, 4);
      }
      $insertNodeToNearestRoot(
        $createHeadingNode('h2').append($createTextNode('BLOCK')),
      );
    });
    b.update(() => $typeIn($bodyText(0), 4, '!'));
    await sync();
    await expectConverged(
      peers,
      'list[bullet](listitem("head tail" listitem-body(heading[h2]("BLOCK") paragraph("note!"))))',
    );
  });
});
