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
// as list, block, list, the block with a new id. Layout 4 already stores
// such a block as a node inside the item's line (`i:<type>`) and reads it
// back nested: a list item now keeps a block element it holds
// (`ListItemNode`'s `INTERNAL_$keepsInStructure`), and nothing about how
// other documents are stored changes. A downstream app's report: about 1.5%
// of its documents.

import {$createCodeNode} from '@lexical/code';
import {
  $getBlockId,
  blockIdState,
  buildEditorFromExtensions,
} from '@lexical/extension';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListItemNode,
  type ListType,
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
  $createTextNode,
  $getEditor,
  $getRoot,
  $isTextNode,
  $setState,
  defineExtension,
  type ElementNode,
  type LexicalNode,
  type SerializedLexicalNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {readYState, seedYState} from '../../../headless';
import {
  catalogAppExtension,
  catalogHeadlessConfig,
  type NodeShape,
  shape as catalogShape,
} from '../../catalog';
import {expectConverged, flush, setup} from '../../utils/harness';

/** The catalog shapes of blocks a list item keeps. */
const KEPT: readonly NodeShape[] = [
  catalogShape('table/merged-cells'),
  catalogShape('table/list-in-cell'),
  catalogShape('code/highlighted'),
  catalogShape('code/plain-text'),
  catalogShape('quote/text'),
  catalogShape('quote-container/paragraphs'),
  catalogShape('heading/h2'),
];

/** Where the block sits in its item: after text, alone, or before text. */
type Placement = 'after-text' | 'alone' | 'before-text';

/**
 * A list of `type` whose first item holds `block` placed as `at` says, a
 * second item, and an item wrapping a nested list whose item holds a second
 * copy placed the same way: the downstream repro (`after-text`), and the
 * same one level down.
 */
function $listWith(
  type: ListType,
  $block: () => LexicalNode,
  at: Placement = 'after-text',
): void {
  const item = () => $createListItemNode(type === 'check' ? false : undefined);
  const content = (text: string) =>
    at === 'alone'
      ? [$block()]
      : at === 'before-text'
        ? [$block(), $createTextNode(text)]
        : [$createTextNode(text), $block()];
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

/** Each top-level node's type, and how many blocks sit inside list items. */
function outline(root: Tree): {top: string[]; nested: number} {
  let nested = 0;
  const walk = (node: Tree, inItem: boolean) => {
    for (const child of node.children || []) {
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
        continue;
      }
      walk(child, inItem || child.type === 'listitem');
    }
  };
  walk(root, false);
  return {nested, top: (root.children || []).map(c => c.type)};
}

/** The document as a plain Lexical load of the same app holds it. */
function plainLoad($build: () => void): SerializedLexicalNode {
  using editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [catalogAppExtension()],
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

describe('a block inside a list item', () => {
  const cells = (['bullet', 'number', 'check'] as const).flatMap(type =>
    KEPT.flatMap(block =>
      (['after-text', 'alone', 'before-text'] as const).map(
        at => [type, block, at] as const,
      ),
    ),
  );
  for (const [type, block, at] of cells) {
    test(`${block.name} ${at} in a ${type} list item: a seed reads back as a plain load`, () => {
      const $build = () => $listWith(type, block.$block, at);
      const plain = plainLoad($build);
      expect(outline(plain as Tree)).toEqual({nested: 2, top: ['list']});
      const config = catalogHeadlessConfig();
      const state = seedYState(config, $build);
      const read = readYState(state, config, () =>
        $getEditor().getEditorState().toJSON(),
      );
      expect(outline(read.root as Tree)).toEqual({nested: 2, top: ['list']});
      expect(read.root).toEqual(plain);
    });
  }

  test('the stored form is a node inside the item line', () => {
    const state = seedYState(catalogHeadlessConfig(), () =>
      $listWith('bullet', catalogShape('code/plain-text').$block),
    );
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const stored = JSON.stringify(doc.get('lexical-y').toJSON());
    // The code block sits before the item's marker, in the root's sequence.
    expect(stored).toMatch(
      /"outer item",\{"name":"i:code".*?\},\{"name":"¶","attrs":\{"t":"listitem"/,
    );
    expect(stored).not.toContain('"b:code"');
  });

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
        .map(node => [$getBlockId(node), $isListItemNode(node.getParent())]),
    );
    expect(ids).toEqual([
      ['nested-code-1', true],
      ['nested-code-2', true],
    ]);
  });

  test('a list item still lifts a block decorator out of the list', () => {
    const config = catalogHeadlessConfig();
    const state = seedYState(config, () =>
      $listWith('bullet', catalogShape('horizontal-rule/block').$block),
    );
    const read = readYState(state, config, () =>
      $getEditor().getEditorState().toJSON(),
    );
    // Out of the inner item, its nested list and the item wrapping it too.
    expect(outline(read.root as Tree)).toEqual({
      nested: 0,
      top: ['list', 'horizontalrule', 'list', 'horizontalrule'],
    });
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

const $item = (i: number): ElementNode => {
  const list = $getRoot().getFirstChildOrThrow();
  if (!$isListNode(list)) {
    throw new Error('expected a list first');
  }
  return list.getChildAtIndex(i) as ElementNode;
};

const $typeIn = (node: LexicalNode | null, at: number, text: string) => {
  if (!$isTextNode(node)) {
    throw new Error('expected text');
  }
  node.select(at, at).insertText(text);
};

const $cellText = (cell: number) =>
  ($item(0).getLastChildOrThrow() as ElementNode).getAllTextNodes()[cell];

const NESTED = (a: string, outer = 'outer item', after = 'after') =>
  `list[bullet](listitem(${JSON.stringify(outer)} table(` +
  `tablerow(tablecell(paragraph(${JSON.stringify(a)})) tablecell(paragraph("b"))) ` +
  `tablerow(tablecell(paragraph("c")) tablecell(paragraph("d"))))) ` +
  `listitem(${JSON.stringify(after)}))`;

describe('a block inside a list item, live', () => {
  test('the first edit keeps it nested, and every client and a reload agree', async () => {
    const {a, b, peers} = await setup($repro);
    expect(a.describe()).toBe(NESTED('a'));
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

  test('Enter in the item text while a collaborator types in the table', async () => {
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
    const fresh = await expectConverged(peers);
    // The table stays in the item that holds the text after the caret.
    expect(fresh.describe()).toBe(
      'list[bullet](listitem("outer") listitem(" item" table(' +
        'tablerow(tablecell(paragraph("a")) tablecell(paragraph("b"))) ' +
        'tablerow(tablecell(paragraph("c")) tablecell(paragraph("dZ"))))) ' +
        'listitem("after"))',
    );
  });

  test('Backspace joining the next item to the one with the table', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => {
      const next = $item(1);
      const prev = $item(0);
      prev.append(...next.getChildren());
      next.remove();
    });
    b.update(() => $typeIn($cellText(1), 1, 'W'));
    await sync();
    const fresh = await expectConverged(peers);
    expect(fresh.describe()).toBe(
      'list[bullet](listitem("outer item" table(' +
        'tablerow(tablecell(paragraph("a")) tablecell(paragraph("bW"))) ' +
        'tablerow(tablecell(paragraph("c")) tablecell(paragraph("d")))) ' +
        '"after"))',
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
    a.update(() => {
      const item = $item(1);
      if ($isListItemNode(item)) {
        item.setIndent(1);
      }
    });
    b.update(() =>
      $typeIn(
        ($item(1).getLastChildOrThrow() as ElementNode).getAllTextNodes()[0],
        1,
        'V',
      ),
    );
    await sync();
    const fresh = await expectConverged(peers);
    expect(fresh.describe()).toContain('paragraph("aV")');
    expect(fresh.describe()).toMatch(
      /listitem\(list\[bullet\]\(listitem\("outer item" table\(/,
    );
  });
});

describe('a line kept in a list item, split by an Enter', () => {
  // A heading or a quote in a list item is stored as a node of its own in
  // the item's line (its single sequence holds one line), so an Enter in it
  // writes the text after the caret again, as new text: a collaborator's
  // typing in that text at the same moment lands at the end of the part
  // before the caret (nothing is lost). The cost the binding avoids for
  // lines elsewhere by storing a line inside a line as lines of the
  // container; a code block takes an Enter as a line break and is not split.
  const CASES = [
    [
      'heading',
      () => $createHeadingNode('h2'),
      'listitem("outer" heading[h2]("headB") heading[h2](" tail"))',
    ],
    [
      'quote',
      () => $createQuoteNode(),
      'listitem("outer" quote("headB") " tail")',
    ],
    [
      'code',
      () => $createCodeNode(),
      'listitem("outer" code("head" br " tailB"))',
    ],
  ] as const;
  for (const [name, $holder, expected] of CASES) {
    test(`${name}: what a collaborator types after the caret`, async () => {
      const {a, b, peers, offline, sync} = await setup(() =>
        $getRoot().append(
          $createListNode('bullet').append(
            $createListItemNode().append(
              $createTextNode('outer'),
              $holder().append($createTextNode('head tail')),
            ),
            $createListItemNode().append($createTextNode('after')),
          ),
        ),
      );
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

/**
 * An editor without this fix: a ListItemNode without the hook, which is what
 * a client on an earlier release runs (core asks a holder for the hook and
 * lifts the block when it has none). Checked against such a release: the
 * same edits on main give the same documents.
 */
function asEarlierRelease<T>(fn: () => T): T {
  const proto = ListItemNode.prototype as unknown as Record<string, unknown>;
  const hook = proto.INTERNAL_$keepsInStructure;
  delete proto.INTERNAL_$keepsInStructure;
  try {
    return fn();
  } finally {
    proto.INTERNAL_$keepsInStructure = hook;
  }
}

describe('a block inside a list item, with a client on an earlier release', () => {
  test('it shows the block nested, and lifts it out on its first edit anywhere', async () => {
    const {a, b, peers} = await setup($repro);
    // Reading writes nothing and keeps what is stored.
    expect(b.describe()).toBe(NESTED('a'));
    asEarlierRelease(() =>
      b.update(() => $typeIn($item(1).getFirstChild(), 5, '!')),
    );
    await flush();
    // Its first update normalizes the whole document, which lifts the table
    // out of the list, and writes that: every client then shows it so.
    const lifted =
      'list[bullet](listitem("outer item")) / table(' +
      'tablerow(tablecell(paragraph("a")) tablecell(paragraph("b"))) ' +
      'tablerow(tablecell(paragraph("c")) tablecell(paragraph("d")))) / ' +
      'list[bullet](listitem("after!"))';
    expect(b.describe()).toBe(lifted);
    await expectConverged(peers, lifted);
    expect(a.describe()).toBe(lifted);
  });

  for (const [name, $holder, shown] of [
    ['heading', () => $createHeadingNode('h2'), 'heading[h2]("held")'],
    ['quote', () => $createQuoteNode(), 'quote("held")'],
    ['code block', () => $createCodeNode(), 'code("held")'],
  ] as const) {
    test(`a ${name} (a line class, stored in the item's line): shown nested, lifted out on its first edit`, async () => {
      const {a, b, peers} = await setup(() =>
        $getRoot().append(
          $createListNode('bullet').append(
            $createListItemNode().append(
              $createTextNode('outer item'),
              $holder().append($createTextNode('held')),
            ),
            $createListItemNode().append($createTextNode('after')),
          ),
        ),
      );
      const nested = `list[bullet](listitem("outer item" ${shown}) listitem("after"))`;
      expect(b.describe()).toBe(nested);
      asEarlierRelease(() =>
        b.update(() => $typeIn($item(1).getFirstChild(), 5, '!')),
      );
      await flush();
      const lifted = `list[bullet](listitem("outer item")) / ${shown} / list[bullet](listitem("after!"))`;
      await expectConverged(peers, lifted);
      expect(a.describe()).toBe(lifted);
    });
  }

  test('what a collaborator typed in the table at the same time is lost', async () => {
    const {a, b, peers, offline, sync} = await setup($repro);
    offline();
    a.update(() => $typeIn($cellText(0), 1, 'Y'));
    asEarlierRelease(() =>
      b.update(() => $typeIn($item(1).getFirstChild(), 5, '!')),
    );
    await sync();
    const fresh = await expectConverged(peers);
    // The lift is a delete of the stored table and an insert of a copy, so
    // the typing lands in the deleted one.
    expect(fresh.describe()).toContain('table(');
    expect(fresh.describe()).not.toContain('aY');
  });
});
