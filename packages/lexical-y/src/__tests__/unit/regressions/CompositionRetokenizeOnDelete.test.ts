/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment jsdom

// Preserving the composing TextNode and its live DOM #text node when a peer
// deletes shown text in the same line while also re-tokenizing or changing
// text formats: e.g. an unhighlighted code block (`TextNode`) being
// highlighted (`CodeHighlightNode`) by a peer who deletes a space elsewhere
// on the line. The peer's deletion applies immediately in place (via
// CharacterData.replaceData), token-type/format replacement is deferred until
// composition ends (commit or cancel), and both clients converge with a fresh
// read afterward.
//
// Run with gc off and on (LEXICAL_Y_GC=1).

import {
  $createCodeNode,
  $isCodeHighlightNode,
  CodeHighlightNode,
  CodeNode,
} from '@lexical/code';
import {registerCodeHighlighting} from '@lexical/code-prism';
import {$createHashtagNode, HashtagNode} from '@lexical/hashtag';
import {$toggleLink} from '@lexical/link';
import {$addMarkID} from '@lexical/mark';
import {$createHeadingNode} from '@lexical/rich-text';
import {$patchStyleText, $setBlocksType} from '@lexical/selection';
import * as Y from '@y/y';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getDocument,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setCompositionKey,
  createEditor,
  ElementNode,
  type LexicalEditor,
  type NodeKey,
  type TextFormatType,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {
  $block,
  $p,
  $selectIn,
  expectConverged,
  flush,
  NODES,
  setup,
  WITH_GC,
} from '../../utils/harness';
import {prepareMarkState} from '../../utils/sizeOps';

class InlineBox extends ElementNode {
  $config() {
    return this.config('inline_box', {
      children: 'inline',
      extends: ElementNode,
    });
  }
  isInline() {
    return true;
  }
  createDOM() {
    return $getDocument().createElement('span');
  }
  updateDOM() {
    return false;
  }
}

const roots: HTMLElement[] = [];
const disposers: (() => void)[] = [];
afterEach(() => {
  for (const fn of disposers.splice(0).reverse()) {
    fn();
  }
  for (const el of roots.splice(0)) {
    el.remove();
  }
});

function mountEditor(editor: LexicalEditor): HTMLDivElement {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.appendChild(root);
  editor.setRootElement(root);
  roots.push(root);
  disposers.push(() => editor.setRootElement(null));
  return root;
}

/**
 * Find the DOM Text node inside the element rendered for `key` (Lexical renders
 * a TextNode as `<span>#text</span>`).
 */
function domTextOf(editor: LexicalEditor, key: NodeKey): Text | null {
  const el = editor.getElementByKey(key);
  if (el === null) {
    return null;
  }
  const child = el.firstChild;
  return child !== null && child.nodeType === Node.TEXT_NODE
    ? (child as Text)
    : null;
}

/**
 * Build two bound peers where A has no code highlighter (modeling a blocked or
 * unloaded highlighter chunk) and B has Prism highlighting registered. A is
 * mounted to a real DOM root so we can assert exact DOM Text node identity.
 */
async function setupAsymmetricCodePeers(
  $init: () => void,
  options: {
    readonly ids: readonly [number, number];
    readonly highlightA?: boolean;
    readonly highlightB?: boolean;
    readonly extraNodes?: typeof NODES;
  },
) {
  const nodes = [...NODES, ...(options.extraNodes ?? [])];
  const makePeer = (id: number, withHighlight: boolean, mount: boolean) => {
    const doc = createYDoc(null, {gc: WITH_GC});
    doc.clientID = id;
    const warnings: unknown[] = [];
    const editor = createEditor({
      namespace: `j010-${id}`,
      nodes,
      onError: error => {
        throw error;
      },
      onWarn: warning => {
        warnings.push(warning);
      },
    });
    if (mount) {
      mountEditor(editor);
    }
    prepareMarkState(editor);
    if (withHighlight) {
      disposers.push(registerCodeHighlighting(editor));
    }
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
      selfCheck: true,
    });
    binding.start();
    disposers.push(() => {
      binding.dispose();
      doc.destroy();
    });
    return {
      binding,
      doc,
      editor,
      read: <T>(fn: () => T) => editor.getEditorState().read(fn),
      update: (fn: () => void) => editor.update(fn, {discrete: true}),
      warnings,
    };
  };

  const a = makePeer(options.ids[0], options.highlightA ?? false, true);
  const b = makePeer(options.ids[1], options.highlightB ?? true, false);
  const sync = async () => {
    for (let pass = 0; pass < 3; pass++) {
      const toB = Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc));
      const toA = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc));
      Y.applyUpdate(b.doc, toB, 'provider');
      Y.applyUpdate(a.doc, toA, 'provider');
      await flush();
    }
  };
  a.binding.initialize();
  b.binding.initialize();
  a.update($init);
  await sync();
  return {a, b, sync};
}

function showTree(editor: LexicalEditor): string {
  return JSON.stringify(editor.getEditorState().toJSON());
}

function freshShow(doc: Y.Doc, extraNodes: typeof NODES = []): string {
  const freshDoc = createYDoc(Y.encodeStateAsUpdate(doc), {gc: WITH_GC});
  freshDoc.clientID = 999;
  const freshEditor = createEditor({
    namespace: 'j010-fresh',
    nodes: [...NODES, ...extraNodes],
    onError: error => {
      throw error;
    },
    onWarn: () => {},
  });
  prepareMarkState(freshEditor);
  const binding = new YBinding(freshEditor, freshDoc, {
    onStatus: null,
    schemaVersion: 1,
  });
  binding.start();
  binding.initialize();
  const out = showTree(freshEditor);
  binding.dispose();
  freshDoc.destroy();
  return out;
}

describe('preserve composing TextNode and DOM text node across remote delete and re-tokenization', () => {
  for (const ids of [
    [1, 2],
    [2, 1],
  ] as const) {
    for (const finish of ['commit', 'cancel'] as const) {
      test(`plain code TextNode -> CodeHighlightNode on peer space deletion (${finish}, ids ${ids})`, async () => {
        const {a, b, sync} = await setupAsymmetricCodePeers(
          () => {
            $getRoot().append(
              $createCodeNode('typescript').append(
                $createTextNode('const LEFT = "RIGHT";'),
              ),
            );
          },
          {highlightA: false, highlightB: true, ids},
        );

        // Verify A starts with a single plain TextNode inside the CodeNode.
        expect(
          a.read(() => {
            const code = $block([0]) as ElementNode;
            return code
              .getChildren()
              .map(n => `${n.getType()}:${n.getTextContent()}`);
          }),
        ).toEqual(['text:const LEFT = "RIGHT";']);

        // A starts IME composition after "RI" inside "RIGHT": に -> 日本語.
        let composedKey: NodeKey = '';
        a.update(() => {
          const text = (
            $block([0]) as ElementNode
          ).getFirstChildOrThrow() as TextNode;
          const idx = text.getTextContent().indexOf('RIGHT') + 2;
          text.select(idx, idx);
          $setCompositionKey(text.getKey());
          composedKey = text.getKey();
        });
        a.update(() => {
          const node = $getNodeByKey(composedKey) as TextNode;
          const text = node.getTextContent();
          const at = text.indexOf('RIGHT') + 2;
          node.setTextContent(text.slice(0, at) + 'に' + text.slice(at));
          node.select(at + 1, at + 1);
        });
        await sync();
        a.update(() => {
          const node = $getNodeByKey(composedKey) as TextNode;
          const text = node.getTextContent();
          const at = text.indexOf('に');
          node.setTextContent(
            text.slice(0, at) + '日本語' + text.slice(at + 1),
          );
          node.select(at + 3, at + 3);
        });
        await sync();

        const domSpanBefore = a.editor.getElementByKey(composedKey);
        const domTextBefore = domTextOf(a.editor, composedKey);
        expect(domSpanBefore).not.toBeNull();
        expect(domTextBefore).not.toBeNull();
        expect(domTextBefore!.isConnected).toBe(true);
        expect(a.read(() => $block([0]).getTextContent())).toBe(
          'const LEFT = "RI日本語GHT";',
        );

        // Peer B deletes the space before LEFT (Backspace), triggering Prism
        // highlighting on B (TextNode -> CodeHighlightNodes) in the same edit.
        b.update(() => {
          const code = $block([0]) as ElementNode;
          const leftIdx = code.getTextContent().indexOf('LEFT');
          $selectIn([0], leftIdx - 1, leftIdx).removeText();
        });
        // Confirm B tokenized into CodeHighlightNodes.
        expect(
          b.read(() =>
            ($block([0]) as ElementNode)
              .getChildren()
              .some(n => $isCodeHighlightNode(n)),
          ),
        ).toBe(true);
        await sync();

        // Mid-composition invariant:
        // 1. Peer B's deletion applied immediately.
        // 2. Composing Lexical node key, type, DOM element and DOM #text node
        //    are ALL preserved intact (native IME range stays alive).
        expect(a.read(() => $block([0]).getTextContent())).toBe(
          'constLEFT = "RI日本語GHT";',
        );
        expect(a.editor._compositionKey).toBe(composedKey);
        expect(
          a.read(() => {
            const node = $getNodeByKey(composedKey);
            return node !== null && node.isAttached() ? node.getType() : null;
          }),
        ).toBe('text');
        expect(a.editor.getElementByKey(composedKey)).toBe(domSpanBefore);
        expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
        expect(domTextBefore!.isConnected).toBe(true);
        expect(domTextBefore!.nodeValue).toContain(
          'constLEFT = "RI日本語GHT";',
        );

        // Composition continues on the preserved node and ends (commit or cancel).
        a.update(() => {
          const node = $getNodeByKey(composedKey) as TextNode;
          expect(node).not.toBeNull();
          const text = node.getTextContent();
          const at = text.indexOf('日本語');
          expect(at).toBeGreaterThanOrEqual(0);
          if (finish === 'cancel') {
            node.setTextContent(text.slice(0, at) + text.slice(at + 3));
            node.select(at, at);
          } else {
            // Confirm candidate (keep 日本語 once, as native IME commit does).
            node.setTextContent(
              text.slice(0, at) + '日本語' + text.slice(at + 3),
            );
            node.select(at + 3, at + 3);
          }
          $setCompositionKey(null);
        });
        await sync();

        expect(a.editor.isComposing()).toBe(false);
        const expectedText =
          finish === 'cancel'
            ? 'constLEFT = "RIGHT";'
            : 'constLEFT = "RI日本語GHT";';
        expect(a.read(() => $block([0]).getTextContent())).toBe(expectedText);
        expect(b.read(() => $block([0]).getTextContent())).toBe(expectedText);
        // Deferred syntax highlighting now applies on A too, matching B and a fresh read.
        expect(
          a.read(() =>
            ($block([0]) as ElementNode)
              .getChildren()
              .some(n => $isCodeHighlightNode(n)),
          ),
        ).toBe(true);
        expect(showTree(a.editor)).toBe(showTree(b.editor));
        expect(showTree(a.editor)).toBe(freshShow(a.doc));
        expect(a.warnings).toEqual([]);
        expect(b.warnings).toEqual([]);
      });
    }

    test(`mid-composition candidate updates after peer delete + highlight converge cleanly (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append(
            $createCodeNode('typescript').append(
              $createTextNode('const LEFT = "RIGHT";'),
            ),
          );
        },
        {highlightA: false, highlightB: true, ids},
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('LEFT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('LEFT') + 2;
        node.setTextContent(text.slice(0, at) + 'に' + text.slice(at));
        node.select(at + 1, at + 1);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Peer B deletes the trailing semicolon and highlights the line.
      b.update(() => {
        const code = $block([0]) as ElementNode;
        const len = code.getTextContentSize();
        $selectIn([0], len - 1, len).removeText();
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(a.read(() => $block([0]).getTextContent())).toBe(
        'const LEにFT = "RIGHT"',
      );

      // Continue composing in identifier token: に -> にほん -> 日本, then commit.
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('に');
        node.setTextContent(text.slice(0, at) + 'にほん' + text.slice(at + 1));
        node.select(at + 3, at + 3);
      });
      await sync();
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('にほん');
        node.setTextContent(text.slice(0, at) + '日本' + text.slice(at + 3));
        node.select(at + 2, at + 2);
        $setCompositionKey(null);
      });
      await sync();

      expect(a.editor.isComposing()).toBe(false);
      expect(a.read(() => $block([0]).getTextContent())).toBe(
        'const LE日本FT = "RIGHT"',
      );
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
      expect(b.warnings).toEqual([]);
    });

    test(`peer replaces word (delete + insert) while highlighting during IME (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append(
            $createCodeNode('typescript').append(
              $createTextNode('const LEFT = "RIGHT";'),
            ),
          );
        },
        {highlightA: false, highlightB: true, ids},
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
        node.select(at + 3, at + 3);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Peer B replaces "LEFT" with "NAME" (delete + insert + highlight).
      b.update(() => {
        const code = $block([0]) as ElementNode;
        const idx = code.getTextContent().indexOf('LEFT');
        $selectIn([0], idx, idx + 4).insertText('NAME');
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(a.read(() => $block([0]).getTextContent())).toBe(
        'const NAME = "RI日本語GHT";',
      );

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(a.editor.isComposing()).toBe(false);
      expect(a.read(() => $block([0]).getTextContent())).toBe(
        'const NAME = "RI日本語GHT";',
      );
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
    });

    test(`structural join into plain code block + peer highlighting preserves composing DOM node (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append(
            $createCodeNode('typescript').append(
              $createTextNode('const a = 1;'),
            ),
            $createCodeNode('typescript').append(
              $createTextNode('const LEFT = "RIGHT";'),
            ),
          );
        },
        {highlightA: false, highlightB: true, ids},
      );

      // A composes in the second CodeNode.
      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([1]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
        node.select(at + 3, at + 3);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Peer B joins block 1 into block 0 (deletes block 0's marker) and highlights.
      b.update(() => {
        const first = $block([0]) as ElementNode;
        const second = $block([1]) as ElementNode;
        first.append(...second.getChildren());
        second.remove();
      });
      expect(
        b.read(() =>
          ($block([0]) as ElementNode)
            .getChildren()
            .some(n => $isCodeHighlightNode(n)),
        ),
      ).toBe(true);
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(domTextBefore!.isConnected).toBe(true);

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(a.editor.isComposing()).toBe(false);
      expect(a.read(() => $getRoot().getTextContent())).toBe(
        'const a = 1;const LEFT = "RI日本語GHT";',
      );
      expect(
        a.read(() =>
          ($block([0]) as ElementNode)
            .getChildren()
            .some(n => $isCodeHighlightNode(n)),
        ),
      ).toBe(true);
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
    });

    test(`structural join where composing block 0 merges into block 1 + peer highlighting preserves composing DOM node (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append(
            $createCodeNode('typescript').append(
              $createTextNode('const LEFT = "RIGHT";'),
            ),
            $createCodeNode('typescript').append(
              $createTextNode('const tail = 2;'),
            ),
          );
        },
        {highlightA: false, highlightB: true, ids},
      );

      // A composes in block 0.
      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
        node.select(at + 3, at + 3);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Peer B joins block 1 into block 0 (deletes block 0's marker) and highlights.
      b.update(() => {
        const first = $block([0]) as ElementNode;
        const second = $block([1]) as ElementNode;
        first.append(...second.getChildren());
        second.remove();
      });
      expect(
        b.read(() =>
          ($block([0]) as ElementNode)
            .getChildren()
            .some(n => $isCodeHighlightNode(n)),
        ),
      ).toBe(true);
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(domTextBefore!.isConnected).toBe(true);

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(a.editor.isComposing()).toBe(false);
      expect(a.read(() => $getRoot().getTextContent())).toBe(
        'const LEFT = "RI日本語GHT";const tail = 2;',
      );
      expect(
        a.read(() =>
          ($block([0]) as ElementNode)
            .getChildren()
            .some(n => $isCodeHighlightNode(n)),
        ),
      ).toBe(true);
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
    });

    test(`TextNode -> HashtagNode re-tokenization on peer deletion preserves composing DOM node (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append($p('prefix #RI'));
        },
        {
          extraNodes: [HashtagNode],
          highlightA: false,
          highlightB: false,
          ids,
        },
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const end = text.getTextContentSize();
        text.select(end, end);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        node.setTextContent(node.getTextContent() + '日本語');
        node.selectEnd();
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Peer B deletes "pre" AND turns "#RI日本語" into a HashtagNode in one update.
      b.update(() => {
        const p = $block([0]) as ElementNode;
        const node = p.getFirstChildOrThrow() as TextNode;
        const content = node.getTextContent();
        const hashAt = content.indexOf('#');
        const before = $createTextNode(content.slice(3, hashAt));
        const tag = $createHashtagNode(content.slice(hashAt));
        node.replace(before);
        before.insertAfter(tag);
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(a.read(() => $block([0]).getTextContent())).toBe('fix #RI日本語');

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(a.editor.isComposing()).toBe(false);
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc, [HashtagNode]));
      expect(a.warnings).toEqual([]);
    });
  }

  test('control: pre-highlighted code preserves composing DOM node when peer deletes quote and re-tokenizes', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append(
          $createCodeNode('typescript').append(
            $createTextNode('const LEFT = "RIGHT";'),
          ),
        );
      },
      {highlightA: true, highlightB: true, ids: [1, 2]},
    );

    // A composes inside the highlighted string token `"RIGHT"`.
    let composedKey: NodeKey = '';
    a.update(() => {
      const stringToken = ($block([0]) as ElementNode)
        .getChildren()
        .find(n => n.getTextContent().includes('RIGHT')) as TextNode;
      expect($isCodeHighlightNode(stringToken)).toBe(true);
      const idx = stringToken.getTextContent().indexOf('RIGHT') + 2;
      stringToken.select(idx, idx);
      $setCompositionKey(stringToken.getKey());
      composedKey = stringToken.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      const text = node.getTextContent();
      const at = text.indexOf('RIGHT') + 2;
      node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
      node.select(at + 3, at + 3);
    });
    await sync();
    const domTextBefore = domTextOf(a.editor, composedKey);

    // Peer B deletes the space before LEFT (re-tokenizing const + LEFT).
    b.update(() => {
      const code = $block([0]) as ElementNode;
      const leftIdx = code.getTextContent().indexOf('LEFT');
      $selectIn([0], leftIdx - 1, leftIdx).removeText();
    });
    await sync();

    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
    expect(a.read(() => $block([0]).getTextContent())).toBe(
      'constLEFT = "RI日本語GHT";',
    );

    a.update(() => $setCompositionKey(null));
    await sync();
    expect(a.editor.isComposing()).toBe(false);
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc));
    expect(a.warnings).toEqual([]);
  });

  test('control: plain paragraph, no-edit peer, and delete + link/bold/comment all preserve DOM node and converge', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append($p('const LEFT = "RIGHT";'));
      },
      {highlightA: false, highlightB: false, ids: [1, 2]},
    );

    let composedKey: NodeKey = '';
    a.update(() => {
      const text = (
        $block([0]) as ElementNode
      ).getFirstChildOrThrow() as TextNode;
      const idx = text.getTextContent().indexOf('RIGHT') + 2;
      text.select(idx, idx);
      $setCompositionKey(text.getKey());
      composedKey = text.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      const text = node.getTextContent();
      const at = text.indexOf('RIGHT') + 2;
      node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
      node.select(at + 3, at + 3);
    });
    await sync();
    const domSpanBefore = a.editor.getElementByKey(composedKey);
    const domParentBefore = domSpanBefore?.parentElement ?? null;
    const domTextBefore = domTextOf(a.editor, composedKey);

    // No-edit sync leaves composing node untouched.
    await sync();
    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

    // Peer B deletes space before LEFT AND bolds/links/comments across the line.
    b.update(() => {
      const leftIdx = $block([0]).getTextContent().indexOf('LEFT');
      $selectIn([0], leftIdx - 1, leftIdx).removeText();
      $selectIn([0], 0, 9).formatText('bold');
      $addMarkID('c1', $selectIn([0], 10, 20));
      $selectIn([0], 12, 21);
      $toggleLink('https://example.com');
    });
    await sync();

    expect(a.editor._compositionKey).toBe(composedKey);
    expect(a.editor.getElementByKey(composedKey)).toBe(domSpanBefore);
    expect(a.editor.getElementByKey(composedKey)?.parentElement).toBe(
      domParentBefore,
    );
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
    expect(a.read(() => $block([0]).getTextContent())).toBe(
      'constLEFT = "RI日本語GHT";',
    );

    a.update(() => $setCompositionKey(null));
    await sync();
    expect(a.editor.isComposing()).toBe(false);
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc));
    expect(a.warnings).toEqual([]);
  });

  test('control: delayed highlighter on A loads before composition ends and converges cleanly', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append(
          $createCodeNode('typescript').append(
            $createTextNode('const LEFT = "RIGHT";'),
          ),
        );
      },
      {highlightA: false, highlightB: true, ids: [1, 2]},
    );

    let composedKey: NodeKey = '';
    a.update(() => {
      const text = (
        $block([0]) as ElementNode
      ).getFirstChildOrThrow() as TextNode;
      const idx = text.getTextContent().indexOf('RIGHT') + 2;
      text.select(idx, idx);
      $setCompositionKey(text.getKey());
      composedKey = text.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      const text = node.getTextContent();
      const at = text.indexOf('RIGHT') + 2;
      node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
      node.select(at + 3, at + 3);
    });
    await sync();
    const domTextBefore = domTextOf(a.editor, composedKey);

    b.update(() => {
      const leftIdx = $block([0]).getTextContent().indexOf('LEFT');
      $selectIn([0], leftIdx - 1, leftIdx).removeText();
    });
    await sync();

    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

    // Composition ends on the preserved node, then A's delayed highlighter loads.
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      expect(node).not.toBeNull();
      const sel = $getSelection();
      if ($isRangeSelection(sel)) {
        node.selectEnd();
      }
      $setCompositionKey(null);
    });
    await sync();
    disposers.push(registerCodeHighlighting(a.editor));
    await sync();

    expect(a.editor.isComposing()).toBe(false);
    expect(a.read(() => $block([0]).getTextContent())).toBe(
      'constLEFT = "RI日本語GHT";',
    );
    expect(
      a.read(() =>
        ($block([0]) as ElementNode)
          .getChildren()
          .some(n => $isCodeHighlightNode(n)),
      ),
    ).toBe(true);
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc));
    expect(a.warnings).toEqual([]);
  });

  test('control: harness setup smoke check for plain paragraph', async () => {
    const t = await setup(() => $getRoot().append($p('const LEFT = "RIGHT";')));
    expect(t.a.read(() => $block([0]).getTextContent())).toBe(
      'const LEFT = "RIGHT";',
    );
    await expectConverged(t.peers);
  });

  test('control: pre-highlighted code preserves composing DOM node when peer deletes opening quote and re-tokenizes string token', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append(
          $createCodeNode('typescript').append(
            $createTextNode('const LEFT = "RIGHT";'),
          ),
        );
      },
      {highlightA: true, highlightB: true, ids: [1, 2]},
    );

    let composedKey: NodeKey = '';
    a.update(() => {
      const stringToken = ($block([0]) as ElementNode)
        .getChildren()
        .find(n => n.getTextContent().includes('RIGHT')) as TextNode;
      expect($isCodeHighlightNode(stringToken)).toBe(true);
      const idx = stringToken.getTextContent().indexOf('RIGHT') + 2;
      stringToken.select(idx, idx);
      $setCompositionKey(stringToken.getKey());
      composedKey = stringToken.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      const text = node.getTextContent();
      const at = text.indexOf('RIGHT') + 2;
      node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
      node.select(at + 3, at + 3);
    });
    await sync();
    const domTextBefore = domTextOf(a.editor, composedKey);

    // Peer B deletes the opening quote `"`, changing the string token into
    // plain/unclosed tokens.
    b.update(() => {
      const quoteIdx = $block([0]).getTextContent().indexOf('"');
      $selectIn([0], quoteIdx, quoteIdx + 1).removeText();
    });
    await sync();

    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
    expect(domTextBefore!.isConnected).toBe(true);
    expect(a.read(() => $block([0]).getTextContent())).toBe(
      'const LEFT = RI日本語GHT";',
    );

    a.update(() => $setCompositionKey(null));
    await sync();
    expect(a.editor.isComposing()).toBe(false);
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc));
    expect(a.warnings).toEqual([]);
  });

  for (const ids of [
    [1, 2],
    [2, 1],
  ] as const) {
    for (const revertKind of ['undo', 'delete-and-revert'] as const) {
      test(`collaborator revert/undo of held block-type change stays consistent through follow-up deletion and composition end (${revertKind}, ids ${ids})`, async () => {
        const {a, b, sync} = await setupAsymmetricCodePeers(
          () => {
            $getRoot().append($p('head'), $p('prefix #RI'), $p('tail'));
          },
          {
            extraNodes: [HashtagNode],
            highlightA: false,
            highlightB: false,
            ids,
          },
        );

        let composedKey: NodeKey = '';
        let lineKeyBefore: NodeKey = '';
        a.update(() => {
          const line = $block([1]) as ElementNode;
          lineKeyBefore = line.getKey();
          const text = line.getFirstChildOrThrow() as TextNode;
          const end = text.getTextContentSize();
          text.select(end, end);
          $setCompositionKey(text.getKey());
          composedKey = text.getKey();
        });
        a.update(() => {
          const node = $getNodeByKey(composedKey) as TextNode;
          node.setTextContent(node.getTextContent() + '日本語');
          node.selectEnd();
        });
        await sync();
        const domTextBefore = domTextOf(a.editor, composedKey);

        // Step 1: B removes "pre", retypes "#RI日本語" as HashtagNode, and
        // converts the middle paragraph to heading h2.
        b.update(() => {
          const p = $block([1]) as ElementNode;
          const node = p.getFirstChildOrThrow() as TextNode;
          const content = node.getTextContent();
          const hashAt = content.indexOf('#');
          const before = $createTextNode(content.slice(3, hashAt));
          const tag = $createHashtagNode(content.slice(hashAt));
          node.replace(before);
          before.insertAfter(tag);
          $selectIn([1], 0, 0);
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            $setBlocksType(sel, () => $createHeadingNode('h2'));
          }
        });
        await sync();

        // Mid-composition: A still shows paragraph and preserves its DOM node.
        expect(a.read(() => $block([1]).getType())).toBe('paragraph');
        expect(a.editor._compositionKey).toBe(composedKey);
        expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

        // Step 2: B undoes the edit OR deletes one more char while reverting h2 -> paragraph.
        if (revertKind === 'undo') {
          b.binding.undo();
        } else {
          b.update(() => {
            $selectIn([1], 0, 1).removeText();
            $selectIn([1], 0, 0);
            const sel = $getSelection();
            if ($isRangeSelection(sel)) {
              $setBlocksType(sel, () => $createParagraphNode());
            }
          });
        }
        await sync();

        // Step 3: B deletes the line's first character while A is still composing.
        // Reconciled marker keys must NOT have been re-added with stale `was: heading`,
        // so the line key, composing TextNode, DOM #text node and caret all stay intact.
        b.update(() => {
          $selectIn([1], 0, 1).removeText();
        });
        await sync();
        expect(a.read(() => $block([1]).getKey())).toBe(lineKeyBefore);
        expect(a.editor._compositionKey).toBe(composedKey);
        expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
        expect(domTextBefore!.isConnected).toBe(true);
        expect(
          a.read(() => {
            const sel = $getSelection();
            return $isRangeSelection(sel) ? sel.anchor.offset : -1;
          }),
        ).toBeGreaterThan(0);

        // A ends composition: B's revert to paragraph must survive (never overwritten with stale h2).
        a.update(() => $setCompositionKey(null));
        await sync();

        expect(a.editor.isComposing()).toBe(false);
        expect(a.read(() => $block([1]).getType())).toBe('paragraph');
        expect(b.read(() => $block([1]).getType())).toBe('paragraph');
        expect(showTree(a.editor)).toBe(showTree(b.editor));
        expect(showTree(a.editor)).toBe(freshShow(a.doc, [HashtagNode]));
        expect(a.warnings).toEqual([]);
        expect(b.warnings).toEqual([]);
      });
    }

    for (const sameUpdate of [false, true]) {
      test(`paragraph -> h2 -> undo -> delete keeps line key, composing node and caret (sameUpdate=${sameUpdate}, ids ${ids})`, async () => {
        const {a, b, sync} = await setupAsymmetricCodePeers(
          () => {
            $getRoot().append($p('hello world'));
          },
          {highlightA: false, highlightB: false, ids},
        );

        let composedKey: NodeKey = '';
        let lineKeyBefore: NodeKey = '';
        a.update(() => {
          const line = $block([0]) as ElementNode;
          lineKeyBefore = line.getKey();
          const text = line.getFirstChildOrThrow() as TextNode;
          const end = text.getTextContentSize();
          text.select(end, end);
          $setCompositionKey(text.getKey());
          composedKey = text.getKey();
        });
        a.update(() => {
          const node = $getNodeByKey(composedKey) as TextNode;
          node.setTextContent(node.getTextContent() + '日本語');
          node.selectEnd();
        });
        await sync();
        const domTextBefore = domTextOf(a.editor, composedKey);

        // B turns paragraph into h2, then undoes, then deletes first char.
        b.update(() => {
          $selectIn([0], 0, 0);
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            $setBlocksType(sel, () => $createHeadingNode('h2'));
          }
        });
        await sync();
        b.binding.undo();
        if (!sameUpdate) {
          await sync();
        }
        b.update(() => {
          $selectIn([0], 0, 1).removeText();
        });
        await sync();

        expect(a.read(() => $block([0]).getKey())).toBe(lineKeyBefore);
        expect(a.editor._compositionKey).toBe(composedKey);
        expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
        expect(domTextBefore!.isConnected).toBe(true);
        const expectedLen = a.read(() =>
          ($getNodeByKey(composedKey) as TextNode).getTextContentSize(),
        );
        expect(
          a.read(() => {
            const sel = $getSelection();
            return $isRangeSelection(sel)
              ? {key: sel.anchor.key, offset: sel.anchor.offset}
              : null;
          }),
        ).toEqual({key: composedKey, offset: expectedLen});

        a.update(() => $setCompositionKey(null));
        await sync();
        expect(a.read(() => $block([0]).getType())).toBe('paragraph');
        expect(showTree(a.editor)).toBe(showTree(b.editor));
        expect(showTree(a.editor)).toBe(freshShow(a.doc));
        expect(a.warnings).toEqual([]);
        expect(b.warnings).toEqual([]);
      });
    }

    test(`a second remote join after a delete+link hold preserves composing node and DOM text (ids ${ids})`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append(
            $p('head'),
            $p('const LEFT = "RIGHT";'),
            $p('tail'),
          );
        },
        {highlightA: false, highlightB: false, ids},
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([1]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
        node.select(at + 3, at + 3);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      // Update 1: B deletes space before LEFT and wraps [12, 21) in a link.
      b.update(() => {
        const leftIdx = $block([1]).getTextContent().indexOf('LEFT');
        $selectIn([1], leftIdx - 1, leftIdx).removeText();
        $selectIn([1], 12, 21);
        $toggleLink('https://example.com');
      });
      await sync();
      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

      // Update 2: B joins `tail` into the composing paragraph.
      b.update(() => {
        const mid = $block([1]) as ElementNode;
        const tail = $block([2]) as ElementNode;
        mid.append(...tail.getChildren());
        tail.remove();
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(domTextBefore!.isConnected).toBe(true);
      expect(a.read(() => $block([1]).getTextContent())).toBe(
        'constLEFT = "RI日本語GHT";tail',
      );

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(a.editor.isComposing()).toBe(false);
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
      expect(b.warnings).toEqual([]);
    });
  }

  for (const fmt of [
    'bold',
    'italic',
    'code',
    'subscript',
    'superscript',
  ] as const satisfies readonly TextFormatType[]) {
    test(`delete + whole-node ${fmt} preserves live DOM text node until composition ends`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append($p('LEFT RIGHT'));
        },
        {highlightA: false, highlightB: false, ids: [1, 2]},
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本' + text.slice(at));
        node.select(at + 2, at + 2);
      });
      await sync();
      const domSpanBefore = a.editor.getElementByKey(composedKey);
      const domTextBefore = domTextOf(a.editor, composedKey);

      b.update(() => {
        $selectIn([0], 4, 5).removeText();
        const len = $block([0]).getTextContentSize();
        $selectIn([0], 0, len).formatText(fmt);
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(a.editor.getElementByKey(composedKey)).toBe(domSpanBefore);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(domTextBefore!.isConnected).toBe(true);
      expect(a.read(() => $block([0]).getTextContent())).toBe('LEFTRI日本GHT');

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
    });
  }

  for (const kind of ['bold', 'underline', 'comment', 'style'] as const) {
    test(`delete + partial ${kind} overlapping active candidate does not split composing node`, async () => {
      const {a, b, sync} = await setupAsymmetricCodePeers(
        () => {
          $getRoot().append($p('const LEFT = "RIGHT";'));
        },
        {highlightA: false, highlightB: false, ids: [1, 2]},
      );

      let composedKey: NodeKey = '';
      a.update(() => {
        const text = (
          $block([0]) as ElementNode
        ).getFirstChildOrThrow() as TextNode;
        const idx = text.getTextContent().indexOf('RIGHT') + 2;
        text.select(idx, idx);
        $setCompositionKey(text.getKey());
        composedKey = text.getKey();
      });
      a.update(() => {
        const node = $getNodeByKey(composedKey) as TextNode;
        const text = node.getTextContent();
        const at = text.indexOf('RIGHT') + 2;
        node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
        node.select(at + 3, at + 3);
      });
      await sync();
      const domTextBefore = domTextOf(a.editor, composedKey);

      b.update(() => {
        const leftIdx = $block([0]).getTextContent().indexOf('LEFT');
        $selectIn([0], leftIdx - 1, leftIdx).removeText();
        const riIdx = $block([0]).getTextContent().indexOf('RI日本');
        const sel = $selectIn([0], riIdx, riIdx + 4);
        if (kind === 'bold' || kind === 'underline') {
          sel.formatText(kind);
        } else if (kind === 'comment') {
          $addMarkID('c-overlap', sel);
        } else {
          $patchStyleText(sel, {color: 'red'});
        }
      });
      await sync();

      expect(a.editor._compositionKey).toBe(composedKey);
      expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
      expect(domTextBefore!.isConnected).toBe(true);
      // Full candidate stays intact inside the single composing node (never split).
      expect(
        a.read(() => ($getNodeByKey(composedKey) as TextNode).getTextContent()),
      ).toContain('RI日本語GHT');

      a.update(() => $setCompositionKey(null));
      await sync();
      expect(showTree(a.editor)).toBe(showTree(b.editor));
      expect(showTree(a.editor)).toBe(freshShow(a.doc));
      expect(a.warnings).toEqual([]);
    });
  }

  test('delete + code language change holds old language mid-composition and converges afterward', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append(
          $createCodeNode('typescript').append(
            $createTextNode('const LEFT = "RIGHT";'),
          ),
        );
      },
      {highlightA: false, highlightB: true, ids: [1, 2]},
    );

    let composedKey: NodeKey = '';
    a.update(() => {
      const text = (
        $block([0]) as ElementNode
      ).getFirstChildOrThrow() as TextNode;
      const idx = text.getTextContent().indexOf('RIGHT') + 2;
      text.select(idx, idx);
      $setCompositionKey(text.getKey());
      composedKey = text.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      const text = node.getTextContent();
      const at = text.indexOf('RIGHT') + 2;
      node.setTextContent(text.slice(0, at) + '日本語' + text.slice(at));
      node.select(at + 3, at + 3);
    });
    await sync();
    const domTextBefore = domTextOf(a.editor, composedKey);

    b.update(() => {
      const code = $block([0]) as CodeNode;
      const leftIdx = code.getTextContent().indexOf('LEFT');
      $selectIn([0], leftIdx - 1, leftIdx).removeText();
      code.setLanguage('javascript');
    });
    await sync();

    // Mid-composition: old language stays held and DOM text node stays intact.
    expect(a.read(() => ($block([0]) as CodeNode).getLanguage())).toBe(
      'typescript',
    );
    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);

    a.update(() => $setCompositionKey(null));
    await sync();
    expect(a.read(() => ($block([0]) as CodeNode).getLanguage())).toBe(
      'javascript',
    );
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc));
    expect(a.warnings).toEqual([]);
  });

  test('inline own-container ($hold(null)) preserves composing DOM text across delete + retype', async () => {
    const {a, b, sync} = await setupAsymmetricCodePeers(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $create(InlineBox).append($createTextNode('prefix #RI')),
          ),
        );
      },
      {
        extraNodes: [InlineBox, HashtagNode],
        highlightA: false,
        highlightB: false,
        ids: [1, 2],
      },
    );

    let composedKey: NodeKey = '';
    a.update(() => {
      const box = (
        $block([0]) as ElementNode
      ).getFirstChildOrThrow() as ElementNode;
      const text = box.getFirstChildOrThrow() as TextNode;
      const end = text.getTextContentSize();
      text.select(end, end);
      $setCompositionKey(text.getKey());
      composedKey = text.getKey();
    });
    a.update(() => {
      const node = $getNodeByKey(composedKey) as TextNode;
      node.setTextContent(node.getTextContent() + '日本語');
      node.selectEnd();
    });
    await sync();
    const domTextBefore = domTextOf(a.editor, composedKey);

    b.update(() => {
      const box = (
        $block([0]) as ElementNode
      ).getFirstChildOrThrow() as ElementNode;
      const node = box.getFirstChildOrThrow() as TextNode;
      const content = node.getTextContent();
      const hashAt = content.indexOf('#');
      const before = $createTextNode(content.slice(3, hashAt));
      const tag = $createHashtagNode(content.slice(hashAt));
      node.replace(before);
      before.insertAfter(tag);
    });
    await sync();

    expect(a.editor._compositionKey).toBe(composedKey);
    expect(domTextOf(a.editor, composedKey)).toBe(domTextBefore);
    expect(a.read(() => $block([0]).getTextContent())).toBe('fix #RI日本語');

    a.update(() => $setCompositionKey(null));
    await sync();
    expect(showTree(a.editor)).toBe(showTree(b.editor));
    expect(showTree(a.editor)).toBe(freshShow(a.doc, [InlineBox, HashtagNode]));
    expect(a.warnings).toEqual([]);
  });
});

// Keep imports referenced for strict typecheck.
export const _NODE_REFS = [CodeNode, CodeHighlightNode];
