/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A change to one child of a long parent (a typed character in a block in
// the middle of the document) reconciles that child and splices its text
// into the parent's cached text: the reconciler does not step over the
// parent's other children. Before, only a change to the last children had
// that fast path, and a change anywhere else read every child's cached text
// to rebuild the parent's. Counts, not time. What the reconciler writes (the
// DOM, the cached texts, the text formats it derives) is what the general
// walk writes.

import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  createEditor,
  ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  ParagraphNode,
  TextNode,
} from 'lexical';
import {afterEach, describe, expect, test, vi} from 'vitest';

import {__benchOnly} from '../../LexicalReconciler';

class InlineHolderNode extends ElementNode {
  static getType(): string {
    return 'test_middle_inline';
  }
  static clone(node: InlineHolderNode): InlineHolderNode {
    return new InlineHolderNode(node.__key);
  }
  static importJSON(): InlineHolderNode {
    return new InlineHolderNode();
  }
  isInline(): true {
    return true;
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): false {
    return false;
  }
}

/** A block of blocks, as a list or a column is. */
class ContainerNode extends ElementNode {
  static getType(): string {
    return 'test_middle_container';
  }
  static clone(node: ContainerNode): ContainerNode {
    return new ContainerNode(node.__key);
  }
  static importJSON(): ContainerNode {
    return new ContainerNode();
  }
  createDOM(): HTMLElement {
    return document.createElement('div');
  }
  updateDOM(): false {
    return false;
  }
}

function setup(blocks: number): {
  editor: LexicalEditor;
  texts: NodeKey[];
  container: HTMLElement;
} {
  const container = document.createElement('div');
  container.contentEditable = 'true';
  document.body.appendChild(container);
  const editor = createEditor({
    nodes: [InlineHolderNode, ContainerNode],
    onError: e => {
      throw e;
    },
  });
  editor.setRootElement(container);
  const texts: NodeKey[] = [];
  editor.update(
    () => {
      const root = $getRoot();
      for (let i = 0; i < blocks; i++) {
        const text = $createTextNode(`line ${i} of text`);
        root.append($createParagraphNode().append(text));
        texts.push(text.getKey());
      }
    },
    {discrete: true},
  );
  return {container, editor, texts};
}

const $type = (key: NodeKey, s = 'k') => {
  const text = $getNodeByKey(key) as TextNode;
  text.setTextContent(text.getTextContent() + s);
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/**
 * The calls the commit of `update` makes to read a node's text or kind
 * (`getTextContent`, `getTextContentSize`, `isInline`), on any node: a walk
 * over a parent's children makes one or more for each child. The update
 * itself (and its transforms) runs before the commit, which waits for a
 * microtask, so only the commit is counted.
 */
async function commitReads(
  editor: LexicalEditor,
  update: () => void,
): Promise<number> {
  let n = 0;
  let counting = false;
  const protos = [
    Object.getPrototypeOf(ElementNode.prototype),
    ElementNode.prototype,
    TextNode.prototype,
    ParagraphNode.prototype,
  ] as Record<string, (this: LexicalNode, ...args: unknown[]) => unknown>[];
  for (const proto of protos) {
    for (const name of ['getTextContent', 'getTextContentSize', 'isInline']) {
      if (!Object.prototype.hasOwnProperty.call(proto, name)) {
        continue;
      }
      const original = proto[name];
      vi.spyOn(proto, name).mockImplementation(function (
        this: LexicalNode,
        ...args: unknown[]
      ) {
        if (counting) {
          n++;
        }
        return original.apply(this, args);
      });
    }
  }
  await new Promise<void>(resolve => {
    editor.update(update, {onUpdate: resolve});
    counting = true;
  });
  counting = false;
  vi.restoreAllMocks();
  return n;
}

/**
 * Each element's cached text, as the reconciler keeps it on its DOM, and the
 * root's `getTextContent()`, against the text a walk of the children gives.
 */
function expectCachesWalked(editor: LexicalEditor) {
  editor.read(() => {
    const root = $getRoot();
    expect(root.getTextContent()).toBe(
      ElementNode.prototype.getTextContent.call(root),
    );
    const visit = (node: LexicalNode) => {
      if ($isElementNode(node)) {
        const dom = editor.getElementByKey(node.getKey()) as
          (HTMLElement & {__lexicalTextContent?: string}) | null;
        expect(dom && dom.__lexicalTextContent).toBe(
          ElementNode.prototype.getTextContent.call(node),
        );
        node.getChildren().forEach(visit);
      }
    };
    visit(root);
  });
}

/** Every element's text format and style, which not every node exports. */
const textFormats = (editor: LexicalEditor) =>
  editor.read(() => {
    const out: [number, string][] = [];
    const visit = (node: LexicalNode) => {
      if ($isElementNode(node)) {
        out.push([node.getTextFormat(), node.getTextStyle()]);
        node.getChildren().forEach(visit);
      }
    };
    visit($getRoot());
    return out;
  });

describe('a change to one child of a long parent', () => {
  test.each([
    ['in the middle', (blocks: number) => Math.floor(blocks / 2)],
    ['in the first block, which holds the first text', () => 0],
  ])(
    "%s: does not step over the other children: the commit's reads do not grow with the document",
    async (_, at) => {
      const reads = async (blocks: number) => {
        const {editor, texts} = setup(blocks);
        const middle = texts[at(blocks)];
        // A first key after the load, then a structural edit near the top
        // (a new block): the keys measured are the ones that follow.
        await commitReads(editor, () => $type(middle));
        editor.update(
          () => {
            $getRoot()
              .getFirstChildOrThrow()
              .insertAfter(
                $createParagraphNode().append($createTextNode('new')),
              );
          },
          {discrete: true},
        );
        await commitReads(editor, () => $type(middle));
        const n = await commitReads(editor, () => $type(middle));
        expectCachesWalked(editor);
        return n;
      };
      const small = await reads(200);
      const big = await reads(5000);
      expect(small).toBeGreaterThan(0);
      expect(big).toBe(small);
    },
    120_000,
  );

  test("in a block of a long container below the root: does not step over the container's other children", async () => {
    // root > [4 blocks, C > [box > blocks, a block]]: the box is not the
    // root, so its first text is found by climbing from the text to the box.
    const reads = async (blocks: number) => {
      const {editor} = setup(4);
      let middle = '';
      editor.update(
        () => {
          const box = new ContainerNode();
          for (let i = 0; i < blocks; i++) {
            const text = $createTextNode(`item ${i}`);
            if (i === Math.floor(blocks / 2)) {
              middle = text.getKey();
            }
            box.append($createParagraphNode().append(text));
          }
          $getRoot().append(
            new ContainerNode().append(
              box,
              $createParagraphNode().append($createTextNode('q')),
            ),
          );
        },
        {discrete: true},
      );
      // The first key walks the box and builds its index.
      await commitReads(editor, () => $type(middle));
      const n = await commitReads(editor, () => $type(middle));
      expectCachesWalked(editor);
      return n;
    };
    const small = await reads(200);
    const big = await reads(5000);
    expect(small).toBeGreaterThan(0);
    expect(big).toBe(small);
  }, 120_000);

  test('gives what the walk gives, over random edits anywhere: DOM, cached texts and derived text formats', () => {
    // Two editors take the same edits; the second reconciles every parent
    // by the general walk (`__benchOnly.skipChildrenFastPath`).
    const make = () => {
      const {editor, container} = setup(70);
      editor.update(
        () => {
          // root > top > [outer > [box > 70 blocks, a block], a block]: the
          // outer element derives its text format from the box's first text,
          // and the top one from the outer one's. The box's first ten blocks
          // are bold, so its first text has another format than most.
          const box = new ContainerNode();
          for (let i = 0; i < 70; i++) {
            const text = $createTextNode(`item ${i}`);
            if (i < 10) {
              text.toggleFormat('bold');
            }
            box.append($createParagraphNode().append(text));
          }
          const outer = new ContainerNode().append(
            box,
            $createParagraphNode().append($createTextNode('after')),
          );
          $getRoot()
            .getChildAtIndex(35)!
            .insertAfter(
              new ContainerNode().append(
                outer,
                $createParagraphNode().append($createTextNode('last')),
              ),
            );
        },
        {discrete: true},
      );
      return {container, editor};
    };
    const fast = make();
    const walk = make();
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const apply = (editor: LexicalEditor, ops: number[]) => {
      editor.update(
        () => {
          const root = $getRoot();
          const top = root
            .getChildren()
            .find((c): c is ContainerNode => c instanceof ContainerNode)!;
          const outer = top.getFirstChildOrThrow() as ContainerNode;
          const box = outer.getFirstChildOrThrow() as ContainerNode;
          const parent: ElementNode = [root, box, outer, top][ops[0]];
          const blocks = parent
            .getChildren()
            .filter(
              (c): c is ElementNode =>
                $isElementNode(c) && c !== box && c !== outer && c !== top,
            );
          if (blocks.length === 0) {
            return;
          }
          const pick = (r: number) => blocks[r % blocks.length];
          const block = pick(ops[2]);
          const op = ops[1];
          if (op < 4) {
            // Type, or delete a character, in one block.
            const text = block.getFirstChild();
            if (text instanceof TextNode) {
              const t = text.getTextContent();
              text.setTextContent(ops[3] % 3 === 0 ? t.slice(0, -1) : t + 'x');
            } else {
              block.append($createTextNode('y'));
            }
          } else if (op === 4) {
            // Two blocks apart, or side by side, in one update.
            const other =
              ops[3] % 2 === 0 ? pick(ops[4]) : block.getNextSibling();
            for (const b of [block, other]) {
              if ($isElementNode(b) && b !== box && b !== outer && b !== top) {
                b.append($createTextNode('z'));
              }
            }
          } else if (op === 5) {
            block.insertAfter(
              $createParagraphNode().append($createTextNode('n')),
            );
          } else if (
            op === 6 &&
            blocks.length > (parent === root || parent === box ? 4 : 1)
          ) {
            block.remove();
          } else if (op === 7) {
            // Empty a block, or give it a line break or an inline element.
            if (ops[3] % 3 === 0) {
              block.clear();
            } else {
              block.append(
                ops[3] % 3 === 1
                  ? $createLineBreakNode()
                  : new InlineHolderNode().append($createTextNode('in')),
              );
            }
          } else if (op === 8) {
            // An inline child among the blocks.
            block.insertBefore(
              new InlineHolderNode().append($createTextNode('r')),
            );
          } else {
            // Format a text, or empty the parent's first block.
            const first = blocks[0];
            if ($isElementNode(first) && ops[3] % 2 === 0) {
              first.clear();
            } else {
              const text = block.getFirstChild();
              if (text instanceof TextNode) {
                text.toggleFormat(ops[4] % 2 === 0 ? 'bold' : 'italic');
              }
            }
          }
        },
        {discrete: true},
      );
    };
    // It starts with two keys in a block of the box and one in the top
    // element's own block, which reads the outer element's first text.
    const start = [
      [1, 0, 35, 1, 0],
      [1, 0, 35, 1, 0],
      [3, 0, 0, 1, 0],
    ];
    for (let step = 0; step < 600; step++) {
      const ops = start[step] ?? [
        [0, 1, 1, 1, 2, 3][rand(6)],
        rand(10),
        rand(1000),
        rand(1000),
        rand(1000),
      ];
      apply(fast.editor, ops);
      __benchOnly.skipChildrenFastPath = true;
      try {
        apply(walk.editor, ops);
      } finally {
        __benchOnly.skipChildrenFastPath = false;
      }
      expectCachesWalked(fast.editor);
      expect(fast.container.innerHTML).toBe(walk.container.innerHTML);
      expect(JSON.stringify(fast.editor.getEditorState().toJSON())).toBe(
        JSON.stringify(walk.editor.getEditorState().toJSON()),
      );
      expect(textFormats(fast.editor)).toEqual(textFormats(walk.editor));
    }
  }, 120_000);

  test('a paragraph of 80 text children: keys in one of them give what the walk gives', () => {
    const run = (skip: boolean) => {
      const {editor, container} = setup(3);
      const texts: NodeKey[] = [];
      editor.update(
        () => {
          const p = $createParagraphNode();
          for (let i = 0; i < 80; i++) {
            const text = $createTextNode(`t${i} `);
            if (i % 2 === 0) {
              text.toggleFormat('bold');
            }
            texts.push(text.getKey());
            p.append(text);
          }
          $getRoot().append(p);
        },
        {discrete: true},
      );
      __benchOnly.skipChildrenFastPath = skip;
      try {
        for (const i of [40, 40, 40, 10, 79, 0]) {
          editor.update(() => $type(texts[i]), {discrete: true});
          expectCachesWalked(editor);
        }
      } finally {
        __benchOnly.skipChildrenFastPath = false;
      }
      return container.innerHTML;
    };
    expect(run(false)).toBe(run(true));
  });

  test.each([
    ['a block in the middle', 35],
    ['the last block', 69],
  ])(
    "the element above a long parent derives its text format from the long parent's first text, as the walk does, after keys in %s",
    (_, at) => {
      // root > H > [G > P > 70 blocks (the first one bold), Q]: two keys in a
      // block of P, then one in Q, leave H's text format the walk's.
      const make = () => {
        const {editor} = setup(4);
        let middle = '';
        let q = '';
        editor.update(
          () => {
            const p = new ContainerNode();
            for (let i = 0; i < 70; i++) {
              const text = $createTextNode(`item ${i}`);
              if (i === 0) {
                text.toggleFormat('bold');
              }
              if (i === at) {
                middle = text.getKey();
              }
              p.append($createParagraphNode().append(text));
            }
            const qText = $createTextNode('q');
            q = qText.getKey();
            $getRoot().append(
              new ContainerNode().append(
                new ContainerNode().append(p),
                $createParagraphNode().append(qText),
              ),
            );
          },
          {discrete: true},
        );
        return {editor, middle, q};
      };
      const formats = (skip: boolean) => {
        const {editor, middle, q} = make();
        __benchOnly.skipChildrenFastPath = skip;
        try {
          for (const key of [middle, middle, q]) {
            editor.update(() => $type(key), {discrete: true});
          }
        } finally {
          __benchOnly.skipChildrenFastPath = false;
        }
        return editor.read(() =>
          $getRoot()
            .getChildren()
            .map(c => ($isElementNode(c) ? c.getTextFormat() : null)),
        );
      };
      const walked = formats(true);
      expect(walked[4]).toBe(1);
      expect(formats(false)).toEqual(walked);
    },
  );

  test('an edit before the block holding the first text that adds no text keeps that first text, for the element above too', () => {
    // root > H > [box > 70 blocks (the first two empty, the third bold, the
    // rest plain), Q]: two keys in a later block, a line break in the first
    // (empty) block, then a key in Q, which reads the box's first text.
    const formats = (skip: boolean) => {
      const {editor} = setup(4);
      let later = '';
      let first = '';
      let q = '';
      editor.update(
        () => {
          const box = new ContainerNode();
          for (let i = 0; i < 70; i++) {
            const p = $createParagraphNode();
            if (i === 0) {
              first = p.getKey();
            }
            if (i >= 2) {
              const text = $createTextNode(`item ${i}`);
              if (i === 2) {
                text.toggleFormat('bold');
              }
              if (i === 40) {
                later = text.getKey();
              }
              p.append(text);
            }
            box.append(p);
          }
          const qText = $createTextNode('q');
          q = qText.getKey();
          $getRoot().append(
            new ContainerNode().append(
              box,
              $createParagraphNode().append(qText),
            ),
          );
        },
        {discrete: true},
      );
      __benchOnly.skipChildrenFastPath = skip;
      try {
        editor.update(() => $type(later), {discrete: true});
        editor.update(() => $type(later), {discrete: true});
        editor.update(
          () =>
            ($getNodeByKey(first) as ElementNode).append(
              $createLineBreakNode(),
            ),
          {discrete: true},
        );
        editor.update(() => $type(q), {discrete: true});
        expectCachesWalked(editor);
      } finally {
        __benchOnly.skipChildrenFastPath = false;
      }
      return textFormats(editor);
    };
    const walked = formats(true);
    expect(walked[5][0]).toBe(1);
    expect(formats(false)).toEqual(walked);
  });

  test('an edit in a block that leaves an earlier one empty, and in the first block, keeps the caches', () => {
    const {editor, texts} = setup(80);
    const $edit = (key: NodeKey) => () => $type(key);
    editor.update($edit(texts[40]), {discrete: true});
    expectCachesWalked(editor);
    editor.update(() => ($getNodeByKey(texts[0]) as TextNode).remove(), {
      discrete: true,
    });
    expectCachesWalked(editor);
    editor.update($edit(texts[5]), {discrete: true});
    expectCachesWalked(editor);
    editor.update($edit(texts[1]), {discrete: true});
    expectCachesWalked(editor);
    editor.update(
      () =>
        ($getRoot().getFirstChildOrThrow() as ElementNode).append(
          $createTextNode('back'),
        ),
      {discrete: true},
    );
    expectCachesWalked(editor);
    editor.update($edit(texts[7]), {discrete: true});
    expectCachesWalked(editor);
  });
});
