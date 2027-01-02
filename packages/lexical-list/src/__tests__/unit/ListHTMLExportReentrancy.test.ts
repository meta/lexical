/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// Reentrancy: an export run from inside a list item's export (an override, or
// a node's own exportDOM) must not change either export's output.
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
  $getRoot,
  configExtension,
  createEditor,
  defineExtension,
  type DOMExportOutput,
  type LexicalEditor,
  type LexicalNode,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

let reenter = false;
let inner: [string, string][] = [];
let busy = false;

/** The item that wraps the nested list holding `node`. */
function $wrapperOf(node: LexicalNode): LexicalNode | null {
  for (let n: LexicalNode | null = node; n !== null; n = n.getParent()) {
    if (
      $isListItemNode(n) &&
      n.getChildrenSize() === 1 &&
      $isListNode(n.getFirstChild())
    ) {
      return n;
    }
  }
  return null;
}

function $nested(editor: LexicalEditor, node: LexicalNode): void {
  if (!reenter || busy) {
    return;
  }
  busy = true;
  try {
    // The wrapper alone first: an export whose state leaks into this one
    // would show there.
    const w = $wrapperOf(node);
    if (w !== null) {
      const sel = $createNodeSelection();
      sel.add(w.getKey());
      inner.push([w.getKey(), $generateHtmlFromNodes(editor, sel)]);
    }
    inner.push(['', $generateHtmlFromNodes(editor, null)]);
  } finally {
    busy = false;
  }
}

/** A text node whose own exportDOM runs another export. */
class ReenteringTextNode extends TextNode {
  $config() {
    return this.config('reentering-text', {extends: TextNode});
  }
  exportDOM(editor: LexicalEditor): DOMExportOutput {
    $nested(editor, this);
    return super.exportDOM(editor);
  }
}

const $li = (t?: string) =>
  t === undefined
    ? $createListItemNode()
    : $createListItemNode().append(new ReenteringTextNode(t));
const $wrapper = (t: string) =>
  $createListItemNode().append($createListNode('number').append($li(t)));

const SHAPES: Record<string, () => void> = {
  H2: () =>
    $getRoot().append(
      $createListNode('number').append(
        $li('a'),
        $li(),
        $wrapper('b'),
        $li('c'),
      ),
    ),
  H3: () =>
    $getRoot().append(
      $createListNode('bullet').append(
        $createListItemNode().append(
          new ReenteringTextNode('a'),
          $createLineBreakNode(),
        ),
        $wrapper('b'),
      ),
    ),
  TwoWrappers: () =>
    $getRoot().append(
      $createListNode('number').append(
        $li('a'),
        $wrapper('b'),
        $wrapper('c'),
        $li('d'),
      ),
    ),
};

type Mode = 'node' | 'itemBefore' | 'itemAfter' | 'itemInAfter' | 'list';

function makeEditor(mode: Mode): LexicalEditor {
  if (mode === 'node') {
    return createEditor({
      nodes: [ListNode, ListItemNode, ReenteringTextNode],
      onError: e => {
        throw e;
      },
    });
  }
  const overrides =
    mode === 'list'
      ? [
          domOverride([ListNode], {
            $exportDOM(node, $next) {
              $nested($getEditorOf(), node);
              return $next();
            },
          }),
        ]
      : [
          domOverride([ListItemNode], {
            $exportDOM(node, $next) {
              if (mode === 'itemBefore') {
                $nested($getEditorOf(), node);
                return $next();
              }
              const out = $next();
              if (mode === 'itemAfter') {
                $nested($getEditorOf(), node);
                return out;
              }
              const {after} = out;
              return {
                ...out,
                after(generated) {
                  $nested($getEditorOf(), node);
                  return after ? after(generated) : generated;
                },
              };
            },
          }),
        ];
  return buildEditorFromExtensions(
    defineExtension({
      dependencies: [configExtension(DOMRenderExtension, {overrides})],
      name: `[list-html-export-reentrancy-${mode}]`,
      nodes: [ListNode, ListItemNode, ReenteringTextNode],
    }),
  );
}

let currentEditor: LexicalEditor | null = null;
function $getEditorOf(): LexicalEditor {
  return currentEditor!;
}

function exportOnce(
  editor: LexicalEditor,
  shape: string,
  withReentry: boolean,
): {outer: string; inner: [string, string][]} {
  editor.update(
    () => {
      $getRoot().clear();
      SHAPES[shape]();
    },
    {discrete: true},
  );
  reenter = withReentry;
  inner = [];
  currentEditor = editor;
  try {
    const outer = editor.read(() => $generateHtmlFromNodes(editor, null));
    return {inner, outer};
  } finally {
    reenter = false;
  }
}

describe('ListItemNode HTML export: an export inside an export', () => {
  for (const mode of [
    'node',
    'itemBefore',
    'itemAfter',
    'itemInAfter',
    'list',
  ] as const) {
    for (const shape of Object.keys(SHAPES)) {
      test(`${mode} ${shape}`, () => {
        const editor = makeEditor(mode);
        const plain = exportOnce(editor, shape, false);
        const nestedRun = exportOnce(editor, shape, true);
        // The outer export is the same with or without an export inside it.
        expect(nestedRun.outer).toBe(plain.outer);
        // Each inner export is the same as when it runs on its own.
        expect(nestedRun.inner.length).toBeGreaterThan(0);
        for (const [key, html] of nestedRun.inner) {
          const again = editor.read(() => {
            if (key === '') {
              return $generateHtmlFromNodes(editor, null);
            }
            const sel = $createNodeSelection();
            sel.add(key);
            return $generateHtmlFromNodes(editor, sel);
          });
          expect(html).toBe(again);
        }
      });
    }
  }
});
