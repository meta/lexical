/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A list item whose first child is a nested list can hold something after
// it (another list, text): `<li><ul>…</ul><ol>…</ol></li>`, as a paste into a
// nested item leaves it. The list code read such an item as that first list
// alone, so an edit removed what followed, or moved it.

import {
  type AnyLexicalExtension,
  buildEditorFromExtensions,
  configExtension,
  NodeStructureExtension,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {
  $createListItemNode,
  $createListNode,
  $insertList,
  $isListItemNode,
  $isListNode,
  $removeList,
  ListExtension,
  ListItemBlocksExtension,
  type ListItemNode,
  type ListNode,
} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $getState,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setState,
  createState,
  DecoratorNode,
  defineExtension,
  DELETE_CHARACTER_COMMAND,
  type EditorUpdateOptions,
  type ElementNode,
  HISTORY_PUSH_TAG,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type RangeSelection,
  type TextNode,
  UNDO_COMMAND,
} from 'lexical';
import {
  $createTestDecoratorNode,
  TestDecoratorNode,
} from 'lexical/src/__tests__/utils';
import {assert, describe, expect, test} from 'vitest';

/** An inline decorator (a mention, an image) that stands for a word. */
class WordNode extends DecoratorNode<null> {
  $config() {
    return this.config('word', {
      extends: DecoratorNode,
      stateConfigs: [{flat: true, stateConfig: wordState}],
    });
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): boolean {
    return false;
  }
  isInline(): boolean {
    return true;
  }
  decorate(): null {
    return null;
  }
  getTextContent(): string {
    return $getState(this, wordState);
  }
}
const wordState = createState('word', {
  parse: value => (typeof value === 'string' ? value : ''),
});
const $wordNode = (word: string) =>
  $setState($create(WordNode), wordState, word);

const SETUPS: [string, AnyLexicalExtension[]][] = [
  ['ListExtension', []],
  ['NodeStructureExtension', [NodeStructureExtension]],
  ['ListItemBlocksExtension', [ListItemBlocksExtension]],
  [
    'ListItemBlocksExtension and NodeStructureExtension',
    [ListItemBlocksExtension, NodeStructureExtension],
  ],
];

const build = (extensions: AnyLexicalExtension[]) =>
  buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(HistoryExtension, {delay: 0}),
        ListExtension,
        ...extensions,
      ],
      name: 'host',
      nodes: [TestDecoratorNode, WordNode],
      onError: error => {
        throw error;
      },
    }),
  );
const DISCRETE: EditorUpdateOptions = {discrete: true};

type Content = string | LexicalNode;
/** An item of `content`, held as it is: text in a paragraph if it holds blocks. */
const $li = (...content: Content[]): ListItemNode => {
  const item = $createListItemNode();
  return item.splice(
    0,
    0,
    content.map(c =>
      typeof c !== 'string'
        ? c
        : item.isShadowRoot()
          ? $createParagraphNode().append($createTextNode(c))
          : $createTextNode(c),
    ),
  );
};
const $ul = (...items: ListItemNode[]) =>
  $createListNode('bullet').append(...items);
const $ol = (...items: ListItemNode[]) =>
  $createListNode('number').append(...items);
const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

const $textOf = (text: string): TextNode => {
  const node = $getRoot()
    .getAllTextNodes()
    .find(n => n.getTextContent() === text);
  assert(node !== undefined, text);
  return node;
};
const $itemAround = (node: LexicalNode): ListItemNode => {
  let n: LexicalNode = node;
  while (!$isListItemNode(n)) {
    n = n.getParentOrThrow();
  }
  return n;
};
const $itemOf = (text: string) => $itemAround($textOf(text));

const wordsIn = (text: string): string[] => [...(text.match(/w\d+/g) || [])];
/** The texts and decorators of the document, in order. */
const $leaves = (node: ElementNode = $getRoot()): LexicalNode[] =>
  node.getChildren().flatMap(c => ($isElementNode(c) ? $leaves(c) : [c]));
const $words = () =>
  wordsIn(
    $leaves()
      .map(node => node.getTextContent())
      .join(' '),
  );
const $describe = (node: LexicalNode): string => {
  if (!$isElementNode(node)) {
    return node.getTextContent();
  }
  const content = node.getChildren().map($describe).join(' ');
  return $isListNode(node)
    ? `${node.getTag()}(${content})`
    : $isListItemNode(node)
      ? `li(${content})`
      : $isListItemNode(node.getParent())
        ? content
        : `p(${content})`;
};
const shown = (editor: LexicalEditor) =>
  editor.read(() => $getRoot().getChildren().map($describe).join(' '));

/**
 * The words of each document are numbered in reading order. Indent, outdent and
 * Enter can put the item on the other side of what follows the list, so for
 * those only the words are compared (`MOVES`).
 */
const MOVES = /^(indenting|outdenting|Enter)/;
const CASES: [string, () => LexicalNode[], () => void][] = [
  [
    'turning the list off, a list after',
    () => [$ul($li('w1'), $li($ul($li('w2')), $ol($li('w3'))), $li('w4'))],
    () => {
      $textOf('w2').select(0, 0);
      $removeList();
    },
  ],
  [
    'turning the list off, text and lists after, nested',
    () => [
      $ul(
        $li('w1'),
        $li(
          $ul($li('w2'), $li($ul($li('w3')), 'w4')),
          'w5',
          $ol($li($ul($li('w6')), $ol($li('w7')))),
          'w8',
        ),
      ),
    ],
    () => {
      $textOf('w7').select(0, 0);
      $removeList();
    },
  ],
  [
    'removing the item between two such items',
    () => [
      $ul(
        $li($ul($li('w1')), $ol($li('w2'))),
        $li('gone'),
        $li($ul($li('w3')), $ol($li('w4'))),
      ),
    ],
    () => $itemOf('gone').remove(),
  ],
  [
    'removing the item between, a list after in the first only',
    () => [
      $ul(
        $li($ul($li('w1')), $ol($li('w2'))),
        $li('gone'),
        $li($ul($li('w3'))),
      ),
    ],
    () => $itemOf('gone').remove(),
  ],
  [
    'removing the item between, a list after in the second only',
    () => [
      $ul(
        $li($ul($li('w1'))),
        $li('gone'),
        $li($ul($li('w2')), $ol($li('w3'))),
      ),
    ],
    () => $itemOf('gone').remove(),
  ],
  [
    'two lists meet, a list after in the second',
    () => [
      $ul($li('w1'), $li($ul($li('w2')))),
      $p('gone'),
      $ul($li($ul($li('w3')), $ol($li('w4')))),
    ],
    () => $textOf('gone').getParentOrThrow().remove(),
  ],
  [
    'two lists meet, a list after in the first',
    () => [
      $ul($li('w1'), $li($ul($li('w2')), $ol($li('w3')))),
      $p('gone'),
      $ul($li($ul($li('w4')))),
    ],
    () => $textOf('gone').getParentOrThrow().remove(),
  ],
  [
    'indenting the item between two such items',
    () => [
      $ul(
        $li($ul($li('w1')), $ol($li('w2'))),
        $li('w3'),
        $li($ol($li('w4')), $ul($li('w5'))),
      ),
    ],
    () => void $itemOf('w3').setIndent(1),
  ],
  [
    'indenting an item after text that follows a list',
    () => [$ul($li($ul($li('w1')), 'w2'), $li('w3'))],
    () => void $itemOf('w3').setIndent(1),
  ],
  [
    'outdenting the last item of the first list',
    () => [$ul($li('w1'), $li($ul($li('w2'), $li('w3')), $ol($li('w4'))))],
    () => void $itemOf('w3').setIndent(0),
  ],
  [
    'outdenting the first item of the second list',
    () => [$ul($li('w1'), $li($ul($li('w2')), $ol($li('w3'), $li('w4'))))],
    () => void $itemOf('w3').setIndent(0),
  ],
  [
    'Enter in an empty item that starts the first list',
    () => [$ul($li('w1'), $li($ul($li(''), $li('w2')), $ol($li('w3'))))],
    () => {
      const wrapper = $itemOf('w1').getNextSibling();
      assert($isListItemNode(wrapper), 'the item around the lists');
      const list = wrapper.getFirstChild();
      assert($isListNode(list), 'the first list');
      list.getFirstChildOrThrow().selectStart();
    },
  ],
  [
    'Enter in an empty item of the first list',
    () => [
      $ul($li('w1'), $li($ul($li('w2'), $li(''), $li('w3')), $ol($li('w4')))),
    ],
    () => {
      const item = $itemOf('w2').getNextSibling();
      assert($isListItemNode(item), 'the empty item');
      item.selectStart();
    },
  ],
];

describe.each(SETUPS)('with %s', (_setup, extensions) => {
  test.each(CASES)('%s keeps every word', (name, $init, $edit) => {
    const run = (stored: boolean) => {
      using editor = build(extensions);
      if (stored) {
        // A document that already holds such items, not normalized yet.
        editor.update(
          () =>
            void $getRoot()
              .clear()
              .append(...$init()),
          {
            discrete: true,
            skipTransforms: true,
          },
        );
        editor.update($edit, DISCRETE);
      } else {
        editor.update(() => {
          $getRoot()
            .clear()
            .append(...$init());
          $edit();
        }, DISCRETE);
      }
      if (name.startsWith('Enter')) {
        editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
        editor.update(() => {}, DISCRETE);
      }
      const words = editor.read($words);
      expect(MOVES.test(name) ? [...words].sort() : words).toEqual(
        words.map((_, i) => `w${i + 1}`),
      );
      return words.length;
    };
    const expected = $init.toString().match(/["']w\d+["']/g)!.length;
    expect([run(true), run(false)]).toEqual([expected, expected]);
  });
});

test('what follows the list stays as it is where the items are joined, and next to them', () => {
  using editor = build([]);
  editor.update(() => {
    $getRoot()
      .clear()
      .append(
        $ul(
          $li($ul($li('w1'))),
          $li('w2'),
          $li($ul($li('w3')), $ol($li('w4'))),
        ),
      );
    $itemOf('w2').setIndent(1);
  }, DISCRETE);
  expect(shown(editor)).toBe(
    'ul(li(ul(li(w1) li(w2))) li(ul(li(w3)) ol(li(w4))))',
  );
  editor.update(() => void $itemOf('w4').setIndent(0), DISCRETE);
  expect(shown(editor)).toBe('ul(li(ul(li(w1) li(w2))) li(ul(li(w3))) li(w4))');
});

test('items that only hold a nested list are joined as before', () => {
  using editor = build([]);
  const $init = () =>
    $ul($li('w1'), $li($ul($li('w2'))), $li('w3'), $li($ul($li('w4'))));
  const after = ($edit: () => void) => {
    editor.update(() => {
      $getRoot().clear().append($init(), $p('between'), $init());
    }, DISCRETE);
    editor.update($edit, DISCRETE);
    return shown(editor);
  };
  const list = 'ul(li(w1) li(ul(li(w2))) li(w3) li(ul(li(w4))))';
  expect(after(() => $itemOf('w3').remove())).toBe(
    `ul(li(w1) li(ul(li(w2) li(w4)))) p(between) ${list}`,
  );
  expect(after(() => void $itemOf('w3').setIndent(1))).toBe(
    `ul(li(w1) li(ul(li(w2) li(w3) li(w4)))) p(between) ${list}`,
  );
  expect(
    after(() => {
      const [, between, second] = $getRoot().getChildren();
      (second as ListNode).getFirstChildOrThrow().remove();
      between.remove();
    }),
  ).toBe(
    'ul(li(w1) li(ul(li(w2))) li(w3) li(ul(li(w4) li(w2))) li(w3) li(ul(li(w4))))',
  );
});

test.each([
  ['after it, last in the item', 2, []],
  ['before it', 1, []],
  ['after it, before another list', 2, ['w3']],
])(
  'turning the list off keeps a caret beside a decorator that follows the nested list: %s',
  (_name, offset, last) => {
    using editor = build([]);
    editor.update(() => {
      const item = $li(
        $ul($li('w1'), $li('w2')),
        $createTestDecoratorNode(),
        ...last.map(text => $ol($li(text))),
      );
      $getRoot().clear().append($ul(item));
      item.select(offset, offset);
      const selection = $getSelection();
      assert($isRangeSelection(selection), 'a caret');
      // From the first item, so that it is turned off too.
      selection.anchor.set($textOf('w1').getKey(), 0, 'text');
      $removeList();
      const {focus} = selection;
      const paragraph = focus.getNode();
      assert($isElementNode(paragraph), 'a point on an element');
      const beside = paragraph.getChildAtIndex(focus.offset - (offset - 1));
      expect(beside).toBeInstanceOf(TestDecoratorNode);
      expect(paragraph.getChildrenSize()).toBe(1);
    }, DISCRETE);
  },
);

describe('random edits', () => {
  const SEEDS = Number(process.env.LIST_ITEM_FUZZ_SEEDS || 40);

  /** A small deterministic PRNG (mulberry32). */
  function rng(seed: number) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      int: (n: number) => Math.floor(next() * n),
      p: (x: number) => next() < x,
      pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
    };
  }
  type R = ReturnType<typeof rng>;

  /** Text, or a decorator alone. */
  function $someText(r: R, next: () => string): Content {
    if (r.p(0.7)) {
      return next();
    }
    const decorator = $wordNode(next());
    return $createListItemNode().isShadowRoot()
      ? $createParagraphNode().append(decorator)
      : decorator;
  }

  function $someList(r: R, word: () => string, depth: number): ListNode {
    const list = $createListNode(
      r.pick(['bullet', 'number', 'check'] as const),
    );
    for (let n = 1 + r.int(3); n > 0; n--) {
      if (depth < 3 && r.p(0.45)) {
        const content: Content[] = [$someList(r, word, depth + 1)];
        while (r.p(0.5)) {
          content.push(
            r.p(0.6) ? $someList(r, word, depth + 1) : $someText(r, word),
          );
        }
        list.append($li(...content));
      } else {
        list.append($li($someText(r, word)));
      }
    }
    return list;
  }

  /** Puts the caret before or after `leaf`. */
  function $selectBeside(leaf: LexicalNode, after: boolean): RangeSelection {
    if ($isTextNode(leaf)) {
      const offset = after ? leaf.getTextContentSize() : 0;
      return leaf.select(offset, offset);
    }
    const index = leaf.getIndexWithinParent() + (after ? 1 : 0);
    return leaf.getParentOrThrow().select(index, index);
  }

  test.each(
    SETUPS.flatMap(([setup, extensions]) =>
      Array.from({length: SEEDS}, (_, seed) => ({extensions, seed, setup})),
    ),
  )('$setup, seed $seed: no word is lost', ({extensions, seed}) => {
    using editor = build(extensions);
    editor.setRootElement(document.createElement('div'));
    const r = rng(seed);
    let count = 0;
    const word = () => `w${++count}`;
    const $init = () =>
      void $getRoot()
        .clear()
        .append(
          $someList(r, word, 0),
          $p(word()),
          $someList(r, word, 0),
          $someList(r, word, 0),
        );
    if (r.p(0.5)) {
      editor.update($init, DISCRETE);
    } else {
      // A stored document, which is not normalized yet.
      using source = build(extensions);
      source.update($init, {discrete: true, skipTransforms: true});
      const json = JSON.stringify(source.getEditorState());
      editor.setEditorState(editor.parseEditorState(json));
    }
    let words = editor.read($words);
    expect(words.length).toBe(count);
    let trace = shown(editor);
    /** Every document there has been: an undo gives one of them back whole. */
    const seen = [trace];
    editor.registerUpdateListener(() => {
      seen.push(shown(editor));
    });
    /** What `removed` and `pasted` leave of the words, in order. */
    const check = (what: string, expected: string[], moves = false) => {
      const before = trace;
      trace = shown(editor);
      const actual = editor.read($words);
      const inOrder = (list: string[]) => (moves ? [...list].sort() : list);
      expect(inOrder(actual), `${what}: ${before} => ${trace}`).toEqual(
        inOrder(expected),
      );
      words = actual;
    };
    for (let step = 0; step < 12; step++) {
      const at = r.pick(words);
      const $leafOf = (text: string) =>
        $leaves().find(n => wordsIn(n.getTextContent()).includes(text))!;
      const $at = () => $leafOf(at);
      const inItem = editor.read(() => {
        let n: LexicalNode | null = $at();
        while (n !== null && !$isListItemNode(n)) {
          n = n.getParent();
        }
        return n !== null;
      });
      const kind = r.int(10);
      if (kind < 2 && inItem) {
        const by = kind === 0 ? 1 : -1;
        editor.update(() => {
          const item = $itemAround($at());
          item.setIndent(Math.max(0, item.getIndent() + by));
        }, DISCRETE);
        check(`${at} indented by ${by}`, words, true);
      } else if (kind === 2) {
        const off = r.p(0.4);
        const type = r.pick(['bullet', 'number', 'check'] as const);
        editor.update(() => {
          $selectBeside($at(), false);
          if (off) {
            $removeList();
          } else {
            $insertList(type);
          }
        }, DISCRETE);
        check(`${at} made ${off ? 'no list' : type}`, words);
      } else if (kind === 3) {
        // Enter, twice: the second is in an empty item, or splits nothing.
        const start = r.p(0.5);
        for (let n = 0; n < 2; n++) {
          editor.update(() => {
            if (n === 0) {
              $selectBeside($at(), !start);
            }
          }, DISCRETE);
          editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
          editor.update(() => {}, DISCRETE);
          check(
            `Enter ${n + 1} at the ${start ? 'start' : 'end'} of ${at}`,
            words,
            true,
          );
        }
      } else if (kind === 4 || kind === 5) {
        const back = kind === 4;
        // Only at the start or the end of a block: elsewhere it deletes. So
        // does Delete before a decorator that follows a nested list directly.
        const atEdge = editor.read(() => {
          const node = $at();
          const leaves = $leaves();
          const next = leaves[leaves.findIndex(n => n.is(node)) + 1];
          return back
            ? node.getPreviousSibling() === null
            : node.getNextSibling() === null &&
                ($isTextNode(next) || !$isListNode(next?.getPreviousSibling()));
        });
        if (!atEdge) {
          continue;
        }
        editor.update(() => void $selectBeside($at(), !back), DISCRETE);
        editor.dispatchCommand(DELETE_CHARACTER_COMMAND, back);
        editor.update(() => {}, DISCRETE);
        // Backspace at the start of a nested item outdents it.
        check(`${back ? 'Backspace' : 'Delete'} at ${at}`, words, back);
      } else if (kind === 6) {
        const pasted: string[] = [];
        const end = r.p(0.5);
        let last = '';
        editor.update(() => {
          const node = $at();
          last = node.getTextContent();
          const selection = $selectBeside(node, end);
          const next = () => {
            pasted.push(word());
            return pasted[pasted.length - 1];
          };
          selection.insertNodes([
            $createListNode('bullet').append($li(next()), $li(next())),
            $createListNode('number').append($li(next())),
          ]);
        }, DISCRETE);
        const inNode = last.match(/w\d+/g)!;
        const index = words.indexOf(inNode[0]) + (end ? inNode.length : 0);
        check(`a paste at the ${end ? 'end' : 'start'} of ${at}`, [
          ...words.slice(0, index),
          ...pasted,
          ...words.slice(index),
        ]);
      } else if (kind === 7 && inItem) {
        let gone: string[] = [];
        editor.update(
          () => {
            const item = $itemAround($at());
            gone = wordsIn(item.getTextContent());
            item.remove();
          },
          {discrete: true, tag: HISTORY_PUSH_TAG},
        );
        if (gone.length === words.length) {
          return;
        }
        check(
          `the item of ${at} removed`,
          words.filter(w => !gone.includes(w)),
        );
      }
      if (kind === 8) {
        // Cut from here to another word, whole words at both ends.
        const from = words.indexOf(at);
        const to = Math.min(words.length - 1, from + r.int(5));
        let gone: string[] = [];
        editor.update(() => {
          const [first, last] = [$at(), $leafOf(words[to])];
          const all = $leaves();
          gone = all
            .slice(
              all.findIndex(n => n.is(first)),
              all.findIndex(n => n.is(last)) + 1,
            )
            .flatMap(n => wordsIn(n.getTextContent()));
          const {anchor} = $selectBeside(first, false);
          const [key, offset, type] = [anchor.key, anchor.offset, anchor.type];
          const selection = $selectBeside(last, true);
          selection.anchor.set(key, offset, type);
          selection.removeText();
        }, DISCRETE);
        if (gone.length === words.length) {
          return;
        }
        check(
          `a cut from ${at} to ${words[to]}`,
          words.filter(w => !gone.includes(w)),
        );
      }
      if (r.p(0.2)) {
        editor.dispatchCommand(UNDO_COMMAND, undefined);
        editor.update(() => {}, DISCRETE);
        const undone = shown(editor);
        expect(seen, `undo: ${trace} => ${undone}`).toContain(undone);
        words = editor.read($words);
        trace = undone;
        if (words.length === 0) {
          return;
        }
      }
    }
  });
});
