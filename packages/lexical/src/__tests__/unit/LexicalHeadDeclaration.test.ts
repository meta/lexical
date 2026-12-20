/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

// The `head` declaration, on a holder of blocks that is not a list item: core
// keeps its head, and edits treat the head as the holder's line.

import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  createEditor,
  ElementNode,
  getDeclaredNodeStructure,
  type LexicalEditor,
  type LexicalNode,
  ParagraphNode,
  type RangeSelection,
} from 'lexical';
import {describe, expect, test} from 'vitest';

/** A holder whose first child is a paragraph, its head. */
class CardNode extends ElementNode {
  $config() {
    return this.config('test_card', {
      children: 'block',
      extends: ElementNode,
      head: {klass: ParagraphNode},
    });
  }
  isShadowRoot(): boolean {
    return true;
  }
  createDOM(): HTMLElement {
    throw new Error('not rendered');
  }
  updateDOM(): false {
    return false;
  }
  insertNewAfter(): CardNode {
    // A new card after this one, as a list item gives a new item.
    const card = $create(CardNode).append($createParagraphNode());
    this.insertAfter(card);
    card.selectStart();
    return card;
  }
}

/** A block that is not a paragraph. */
class BannerNode extends ElementNode {
  $config() {
    return this.config('test_banner', {extends: ElementNode});
  }
  createDOM(): HTMLElement {
    throw new Error('not rendered');
  }
  updateDOM(): false {
    return false;
  }
}

function build(): LexicalEditor {
  return createEditor({
    nodes: [CardNode, BannerNode],
    onError: e => {
      throw e;
    },
  });
}

function update(editor: LexicalEditor, fn: () => void) {
  editor.update(fn, {discrete: true});
}

function shape(node: LexicalNode): unknown {
  if ($isElementNode(node)) {
    return [node.getType(), ...node.getChildren().map(shape)];
  }
  return $isTextNode(node) ? node.getTextContent() : node.getType();
}

function rootShape(editor: LexicalEditor): unknown {
  return editor.read(() => $getRoot().getChildren().map(shape));
}

const $p = (text?: string) => {
  const p = $createParagraphNode();
  return text ? p.append($createTextNode(text)) : p;
};

function $selection(): RangeSelection {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    throw new Error('expected a range selection');
  }
  return selection;
}

describe('a holder that declares a head', () => {
  test('the declaration is read back, and requires children: block', () => {
    const declared = getDeclaredNodeStructure(CardNode);
    expect(declared.head && declared.head.klass).toBe(ParagraphNode);
    expect(declared.declaredBy.head).toBe(CardNode);
    class BadNode extends ElementNode {
      $config() {
        return this.config('test_bad_head', {
          extends: ElementNode,
          head: {klass: ParagraphNode},
        });
      }
    }
    expect(() =>
      createEditor({
        nodes: [BadNode],
        onError: e => {
          throw e;
        },
      }),
    ).toThrow(/head/);
  });

  test('core gives an empty holder an empty head, and a head before a first block of another kind', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $create(CardNode),
          $create(CardNode).append(
            $create(BannerNode).append($createTextNode('b')),
          ),
        );
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph']],
      ['test_card', ['paragraph'], ['test_banner', 'b']],
    ]);
  });

  test('a holder loaded from JSON without a head gets one', () => {
    const editor = build();
    editor.setEditorState(
      editor.parseEditorState({
        root: {
          children: [
            {
              children: [],
              direction: null,
              format: '',
              indent: 0,
              type: 'test_card',
              version: 1,
            },
          ],
          direction: null,
          format: '',
          indent: 0,
          type: 'root',
          version: 1,
        },
      }),
    );
    update(editor, () => {
      ($getRoot().getFirstChildOrThrow() as ElementNode).markDirty();
    });
    expect(rootShape(editor)).toEqual([['test_card', ['paragraph']]]);
  });

  test('insertParagraph in the head splits the holder', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($create(CardNode).append($p('title'), $p('body')));
      $getRoot().getAllTextNodes()[0].select(5, 5);
      $selection().insertParagraph();
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph', 'title'], ['paragraph', 'body']],
      ['test_card', ['paragraph']],
    ]);
  });

  test('a block inserted from inside the head goes after it, and from its start before the holder', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($create(CardNode).append($p('title')));
      $getRoot().getAllTextNodes()[0].select(2, 2);
      $selection().insertNodes([
        $create(BannerNode).append($createTextNode('b')),
      ]);
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph', 'title'], ['test_banner', 'b']],
    ]);
  });

  test('Backspace at the start of the block after the head moves the caret to the head end, moving no text', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($create(CardNode).append($p('title'), $p('body')));
      $getRoot().getAllTextNodes()[1].select(0, 0);
      $selection().deleteCharacter(true);
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph', 'title'], ['paragraph', 'body']],
    ]);
    editor.read(() => {
      const {anchor} = $selection();
      expect([anchor.getNode().getTextContent(), anchor.offset]).toEqual([
        'title',
        5,
      ]);
    });
  });

  test('Backspace at the start of a paragraph after a holder joins it to the holder line', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append($create(CardNode).append($p('title')), $p('more'));
      $getRoot().getAllTextNodes()[1].select(0, 0);
      $selection().deleteCharacter(true);
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph', 'titlemore']],
    ]);
  });

  test('the head is never left out: removing it gives the holder a new one', () => {
    const editor = build();
    update(editor, () => {
      $getRoot()
        .clear()
        .append(
          $create(CardNode).append(
            $p('title'),
            $create(BannerNode).append($createTextNode('b')),
          ),
        );
    });
    update(editor, () => {
      const card = $getRoot().getFirstChildOrThrow() as ElementNode;
      const head = card.getFirstChildOrThrow();
      expect($isParagraphNode(head)).toBe(true);
      head.remove();
    });
    expect(rootShape(editor)).toEqual([
      ['test_card', ['paragraph'], ['test_banner', 'b']],
    ]);
  });
});
