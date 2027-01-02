/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// A nested-list wrapper places itself in its own `after`, and the export
// still decides and exports every node exactly once, as for any other node:
// each node's $shouldInclude, $shouldExclude and $exportDOM run once per
// export, and its `after` at most once.
import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $generateHtmlFromNodes,
  domOverride,
  DOMRenderExtension,
} from '@lexical/html';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListItemNode,
  ListNode,
} from '@lexical/list';
import {
  $createLineBreakNode,
  $createNodeSelection,
  $createTextNode,
  $getRoot,
  $isElementNode,
  type BaseSelection,
  configExtension,
  defineExtension,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

type Counts = Record<'include' | 'exclude' | 'export' | 'after', number>;
const counts = new Map<string, Counts>();

function count(node: LexicalNode, key: keyof Counts): void {
  let c = counts.get(node.getKey());
  if (c === undefined) {
    c = {after: 0, exclude: 0, export: 0, include: 0};
    counts.set(node.getKey(), c);
  }
  c[key]++;
}

const editor = buildEditorFromExtensions(
  defineExtension({
    dependencies: [
      configExtension(DOMRenderExtension, {
        overrides: [
          domOverride('*', {
            $exportDOM(node, $next) {
              count(node, 'export');
              const out = $next();
              const {after} = out;
              if (after === undefined) {
                return out;
              }
              return {
                ...out,
                after(generated) {
                  count(node, 'after');
                  return after(generated);
                },
              };
            },
            $shouldExclude(node, selection, $next) {
              count(node, 'exclude');
              return $next();
            },
            $shouldInclude(node, selection, $next) {
              count(node, 'include');
              return $next();
            },
          }),
        ],
      }),
    ],
    name: '[list-html-export-call-count]',
    nodes: [ListNode, ListItemNode],
  }),
);

const $li = (t?: string) =>
  t === undefined
    ? $createListItemNode()
    : $createListItemNode().append($createTextNode(t));
const $wrapper = (t: string) =>
  $createListItemNode().append($createListNode('bullet').append($li(t)));

const SHAPES: Record<string, () => ListNode> = {
  // [a, (empty), wrapper(b), c]
  H2: () =>
    $createListNode('number').append($li('a'), $li(), $wrapper('b'), $li('c')),
  // [a + LineBreakNode, wrapper(b)]
  H3: () =>
    $createListNode('bullet').append(
      $createListItemNode().append(
        $createTextNode('a'),
        $createLineBreakNode(),
      ),
      $wrapper('b'),
    ),
  TwoWrappers: () =>
    $createListNode('number').append(
      $li('a'),
      $wrapper('b'),
      $wrapper('c'),
      $li('d'),
    ),
  WrapperFirst: () => $createListNode('number').append($wrapper('b'), $li('c')),
};

type Pick = (list: ListNode) => BaseSelection | null;
const texts = (list: ListNode) => list.getAllTextNodes() as TextNode[];
const SELECTIONS: Record<string, Pick> = {
  // a NodeSelection of the first item and the last wrapper
  firstAndLastWrapper: list => {
    const sel = $createNodeSelection();
    sel.add(list.getFirstChildOrThrow().getKey());
    const wrappers = list
      .getChildren()
      .filter(n => $isListItemNode(n) && $isListNode(n.getFirstChild()));
    if (wrappers.length > 0) {
      sel.add(wrappers[wrappers.length - 1].getKey());
    }
    return sel;
  },
  full: () => null,
  // from inside the first text to inside the last
  range: list => {
    const all = texts(list);
    const last = all[all.length - 1];
    return all[0]
      .select(0, 0)
      .setTextNodeRange(all[0], 0, last, last.getTextContentSize());
  },
};

describe('List HTML export: every node is exported once', () => {
  for (const shape of Object.keys(SHAPES)) {
    for (const pick of Object.keys(SELECTIONS)) {
      test(`${shape} ${pick}`, () => {
        editor.update(
          () => {
            $getRoot().clear().append(SHAPES[shape]());
          },
          {discrete: true},
        );
        // An update, so that a selection can select nodes the way a user does.
        editor.update(
          () => {
            const list = $getRoot().getFirstChild();
            if (!$isListNode(list)) {
              throw new Error('no list');
            }
            const selection = SELECTIONS[pick](list);
            counts.clear();
            const html = $generateHtmlFromNodes(editor, selection);
            expect(html).not.toBe('');
            const nodes: LexicalNode[] = [list];
            const walk = (n: LexicalNode) => {
              nodes.push(n);
              if ($isElementNode(n)) {
                n.getChildren().forEach(walk);
              }
            };
            list.getChildren().forEach(walk);
            for (const node of new Set(nodes)) {
              const c = counts.get(node.getKey());
              expect(c, node.getType() + node.getKey()).toBeDefined();
              expect(c!.include).toBe(1);
              expect(c!.exclude).toBe(1);
              expect(c!.export).toBe(1);
              expect(c!.after).toBeLessThanOrEqual(1);
            }
          },
          {discrete: true},
        );
      });
    }
  }
});
