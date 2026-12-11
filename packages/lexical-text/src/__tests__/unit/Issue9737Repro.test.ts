/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment node

import {
  buildEditorFromExtensions,
  configExtension,
  defineExtension,
} from '@lexical/extension';
import {HashtagExtension} from '@lexical/hashtag';
import {
  $createAutoLinkNode,
  autoLinkEmailMatcher,
  AutoLinkExtension,
  autoLinkUrlMatcher,
} from '@lexical/link';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $create,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $setSelection,
  createEditor,
  type ElementNode,
  INTERNAL_getTransformPass,
  type TextFormatType,
  type TextModeType,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {type EntityMatch, registerLexicalTextEntity} from '../..';

class TagNode extends TextNode {
  $config() {
    return this.config('repro-tag', {extends: TextNode});
  }
  isTextEntity(): true {
    return true;
  }
  canInsertTextBefore(): boolean {
    return false;
  }
  canInsertTextAfter(): boolean {
    return false;
  }
}

class SegmentNode extends TextNode {
  $config() {
    return this.config('repro-segment', {extends: TextNode});
  }
  isTextEntity(): true {
    return true;
  }
  canInsertTextBefore(): boolean {
    return false;
  }
  canInsertTextAfter(): boolean {
    return false;
  }
}

class KeywordNode extends TextNode {
  $config() {
    return this.config('repro-keyword', {extends: TextNode});
  }
  isTextEntity(): true {
    return true;
  }
}

function regexMatcher(regex: RegExp): (text: string) => null | EntityMatch {
  return text => {
    const m = regex.exec(text);
    return m === null ? null : {end: m.index + m[0].length, start: m.index};
  };
}

function makeReproEditor(mode: TextModeType = 'token') {
  return buildEditorFromExtensions(
    defineExtension({
      $initialEditorState: () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createAutoLinkNode('https://a.coC').append(
              $createTextNode('https://a.co').toggleFormat('underline'),
              $createTextNode('C'),
            ),
          ),
        );
      },
      dependencies: [
        RichTextExtension,
        configExtension(AutoLinkExtension, {matchers: [autoLinkUrlMatcher]}),
      ],
      name: '[repro]',
      nodes: [TagNode],
      register: editor => {
        const off = registerLexicalTextEntity(
          editor,
          regexMatcher(/%[a-z]+/),
          TagNode,
          node =>
            $create(TagNode)
              .setTextContent(node.getTextContent())
              .setMode(mode),
        );
        return () => off.forEach(f => f());
      },
    }),
  );
}

describe('Issue #9737: token/segmented text entity next to AutoLinkExtension', () => {
  test.each(['token', 'segmented'] as const)(
    'inserting %s entity inside AutoLink settles cleanly',
    mode => {
      const editor = makeReproEditor(mode);
      editor.update(
        () => {
          const link = (
            $getRoot().getFirstChildOrThrow() as ElementNode
          ).getFirstChildOrThrow();
          expect($isElementNode(link)).toBe(true);
          const firstChild = (
            link as ElementNode
          ).getFirstChildOrThrow() as TextNode;
          const sel = $createRangeSelection();
          sel.anchor.set(firstChild.getKey(), 9, 'text');
          sel.focus.set(firstChild.getKey(), 9, 'text');
          $setSelection(sel);
          sel.insertText('%');
        },
        {discrete: true},
      );
      for (const ch of ['a', 'b']) {
        editor.update(
          () => {
            const sel = $createRangeSelection();
            const target = $getRoot()
              .getAllTextNodes()
              .find(n => n.getTextContent().includes('%'))!;
            const offset =
              target.getTextContent().indexOf('%') + 1 + (ch === 'b' ? 1 : 0);
            sel.anchor.set(target.getKey(), offset, 'text');
            sel.focus.set(target.getKey(), offset, 'text');
            $setSelection(sel);
            sel.insertText(ch);
          },
          {discrete: true},
        );
      }
      editor.read(() => {
        expect($getRoot().getTextContent()).toBe('https://a%ab.coC');
        const tags = $getRoot()
          .getAllTextNodes()
          .filter(n => n instanceof TagNode);
        expect(tags.map(n => [n.getTextContent(), n.getMode()])).toEqual([
          ['%ab', mode],
        ]);
      });
    },
  );

  test.each(['token', 'segmented'] as const)(
    'loading a stored document with a %s entity after formatted URL text settles',
    mode => {
      const editor = buildEditorFromExtensions(
        defineExtension({
          $initialEditorState: () => {
            $getRoot().append(
              $createParagraphNode().append(
                $createTextNode('https://a').toggleFormat('underline'),
                $create(TagNode).setTextContent('%a').setMode(mode),
                $createTextNode('.co'),
              ),
            );
          },
          dependencies: [
            RichTextExtension,
            configExtension(AutoLinkExtension, {
              matchers: [autoLinkUrlMatcher],
            }),
          ],
          name: '[repro-stored]',
          nodes: [TagNode],
          register: ed => {
            const off = registerLexicalTextEntity(
              ed,
              regexMatcher(/%[a-z]+/),
              TagNode,
              node =>
                $create(TagNode)
                  .setTextContent(node.getTextContent())
                  .setMode(mode),
            );
            return () => off.forEach(f => f());
          },
        }),
      );
      editor.read(() => {
        expect($getRoot().getTextContent()).toBe('https://a%a.co');
      });
    },
  );

  test('loading a stored document with a token entity that no longer matches after URL text settles', () => {
    const spacedTagMatch = (text: string): null | EntityMatch => {
      const m = /(^|\s)(%[a-z]+)/.exec(text);
      return m === null
        ? null
        : {end: m.index + m[0].length, start: m.index + m[1].length};
    };
    const editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: () => {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('https://a.co').toggleFormat('underline'),
              $create(TagNode).setTextContent('%a').setMode('token'),
              $createTextNode('.uk'),
            ),
          );
        },
        dependencies: [
          RichTextExtension,
          configExtension(AutoLinkExtension, {
            matchers: [autoLinkUrlMatcher],
          }),
        ],
        name: '[repro-stored-nomatch]',
        nodes: [TagNode],
        register: ed => {
          const off = registerLexicalTextEntity(
            ed,
            spacedTagMatch,
            TagNode,
            node =>
              $create(TagNode)
                .setTextContent(node.getTextContent())
                .setMode('token'),
          );
          return () => off.forEach(f => f());
        },
      }),
    );
    editor.read(() => {
      expect($getRoot().getTextContent()).toBe('https://a.co%a.uk');
      const tags = $getRoot()
        .getAllTextNodes()
        .filter(n => n instanceof TagNode);
      expect(tags).toEqual([]);
    });
  });

  test('batched updates that change and restore block text do not inherit demotion count', async () => {
    const editor = createEditor({
      nodes: [TagNode],
      onError: e => {
        throw e;
      },
    });
    registerLexicalTextEntity(editor, regexMatcher(/%[a-z]+/), TagNode, node =>
      $create(TagNode).setTextContent(node.getTextContent()).setMode('token'),
    );
    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createTextNode('! '),
            $create(TagNode).setTextContent('%a').setMode('token'),
            $createTextNode(' '),
          ),
        );
      },
      {discrete: true},
    );
    // Queue three non-discrete updates into a single commit: ! -> ? -> ! then extend %a with b.
    editor.update(() => {
      const first = $getRoot().getAllTextNodes()[0];
      first.setTextContent('? ');
    });
    editor.update(() => {
      const first = $getRoot().getAllTextNodes()[0];
      first.setTextContent('! ');
    });
    editor.update(() => {
      const last = $getRoot().getAllTextNodes().at(-1)!;
      last.setTextContent('b');
    });
    await Promise.resolve();
    editor.read(() => {
      const tags = $getRoot()
        .getAllTextNodes()
        .filter(n => n instanceof TagNode);
      expect(tags.map(n => n.getTextContent())).toEqual(['%ab']);
    });
  });

  test('token entity settles when another transform modifies earlier text in the block', () => {
    const editor = createEditor({
      nodes: [TagNode],
      onError: e => {
        throw e;
      },
    });
    let additions = 0;
    editor.registerNodeTransform(TextNode, node => {
      if (additions < 8 && node.getTextContent() === 'start') {
        additions++;
        node.setTextContent('start ');
      }
      if (node.getTextContent().startsWith('start ')) {
        // Keep prepending a space on every transform round while the entity churns,
        // shifting character offsets across rounds.
        if (additions < 10) {
          additions++;
          node.spliceText(0, 0, ' ');
        }
      }
    });
    registerLexicalTextEntity(editor, regexMatcher(/%[a-z]+/), TagNode, node =>
      $create(TagNode).setTextContent(node.getTextContent()).setMode('token'),
    );
    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createTextNode('start'),
            $createTextNode('%a x').setFormat('bold'),
          ),
        );
      },
      {discrete: true},
    );
    editor.read(() => {
      const tags = $getRoot()
        .getAllTextNodes()
        .filter(n => n instanceof TagNode);
      expect(tags.map(n => n.getTextContent())).toEqual(['%a']);
    });
  });

  test('stored token/segmented entity refreshes its mode when re-transformed', () => {
    const editor = createEditor({
      nodes: [TagNode],
      onError: e => {
        throw e;
      },
    });
    registerLexicalTextEntity(editor, regexMatcher(/%[a-z]+/), TagNode, node =>
      $create(TagNode).setTextContent(node.getTextContent()).setMode('token'),
    );
    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $create(TagNode).setTextContent('%a').setMode('segmented'),
            $createTextNode(' x'),
          ),
        );
      },
      {discrete: true, skipTransforms: true},
    );
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[1].markDirty();
      },
      {discrete: true},
    );
    editor.read(() => {
      const tag = $getRoot()
        .getAllTextNodes()
        .find(n => n instanceof TagNode)!;
      expect([tag.getTextContent(), tag.getMode()]).toEqual(['%a', 'token']);
    });
  });

  test('INTERNAL_getTransformPass reports run identity and pass index per transform run', async () => {
    expect(INTERNAL_getTransformPass()).toBeNull();
    const editor = createEditor({
      onError: e => {
        throw e;
      },
    });
    const observed: {pass: number; run: object}[] = [];
    editor.registerNodeTransform(TextNode, node => {
      const info = INTERNAL_getTransformPass();
      expect(info).not.toBeNull();
      observed.push(info!);
      if (node.getTextContent() === 'a') {
        node.setTextContent('b');
      }
    });
    editor.update(() => {
      expect(INTERNAL_getTransformPass()).toBeNull();
      $getRoot().append($createParagraphNode().append($createTextNode('a')));
    });
    editor.update(() => {
      expect(INTERNAL_getTransformPass()).toBeNull();
      $getRoot().getAllTextNodes()[0].setTextContent('a');
    });
    await Promise.resolve();
    expect(INTERNAL_getTransformPass()).toBeNull();
    expect(observed.length).toBeGreaterThanOrEqual(4);
    expect(observed[0].pass).toBe(0);
    expect(observed[1].pass).toBe(1);
    expect(observed[0].run).toBe(observed[1].run);
    expect(observed[2].pass).toBe(0);
    expect(observed[2].run).not.toBe(observed[0].run);
    expect(observed[3].pass).toBe(1);
    expect(observed[3].run).toBe(observed[2].run);
  });

  const FUZZ_SESSIONS = Number(process.env.TEXT_ENTITY_SETTLE_SEEDS ?? 300);

  test(`${FUZZ_SESSIONS} random sessions with AutoLinkExtension, Hashtag, Keyword, token and segmented entities settle`, () => {
    const TOKENS = [
      'https://a.co',
      'x@y.io',
      '%a',
      '%ab',
      '$X',
      '$XY',
      '#tag',
      'cat',
      '.co',
      'C',
      ' ',
      'a',
      '%',
    ];
    const FORMATS: (TextFormatType | null)[] = [
      null,
      'underline',
      'bold',
      'italic',
    ];

    let state = 0x12345678;
    const rand = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];

    const failures: string[] = [];
    for (let seed = 0; seed < FUZZ_SESSIONS && failures.length < 5; seed++) {
      const editor = buildEditorFromExtensions(
        defineExtension({
          $initialEditorState: () => {
            const p = $createParagraphNode();
            for (let i = 0; i < 3; i++) {
              const node = $createTextNode(pick(TOKENS) + pick(TOKENS));
              const fmt = pick(FORMATS);
              if (fmt !== null) {
                node.toggleFormat(fmt);
              }
              p.append(node);
            }
            $getRoot().append(p);
          },
          dependencies: [
            RichTextExtension,
            HashtagExtension,
            configExtension(AutoLinkExtension, {
              matchers: [autoLinkUrlMatcher, autoLinkEmailMatcher],
            }),
          ],
          name: '[fuzz]',
          nodes: [TagNode, SegmentNode, KeywordNode],
          register: ed => {
            const offs = [
              ...registerLexicalTextEntity(
                ed,
                regexMatcher(/%[a-z]+/),
                TagNode,
                node =>
                  $create(TagNode)
                    .setTextContent(node.getTextContent())
                    .setMode('token'),
              ),
              ...registerLexicalTextEntity(
                ed,
                regexMatcher(/\$[A-Z]+/),
                SegmentNode,
                node =>
                  $create(SegmentNode)
                    .setTextContent(node.getTextContent())
                    .setMode('segmented'),
              ),
              ...registerLexicalTextEntity(
                ed,
                regexMatcher(/(?:^|[^a-z])cat(?=$|[^a-z])/),
                KeywordNode,
                node =>
                  $create(KeywordNode).setTextContent(node.getTextContent()),
              ),
            ];
            return () => offs.forEach(f => f());
          },
        }),
      );

      for (let step = 0; step < 4; step++) {
        try {
          editor.update(
            () => {
              const texts = $getRoot().getAllTextNodes();
              if (texts.length === 0) {
                return;
              }
              const node = pick(texts);
              const size = node.getTextContentSize();
              const offset = Math.floor(rand() * (size + 1));
              const op = rand();
              if (op < 0.65) {
                const sel = $createRangeSelection();
                sel.anchor.set(node.getKey(), offset, 'text');
                sel.focus.set(node.getKey(), offset, 'text');
                $setSelection(sel);
                sel.insertText(pick(['%', 'a', 'b', '$', 'X', '#', '.', ' ']));
              } else if (op < 0.85 && size > 0) {
                node.spliceText(Math.min(offset, size - 1), 1, '', false);
              } else {
                node.toggleFormat(pick(['underline', 'bold', 'italic']));
              }
            },
            {discrete: true},
          );
        } catch (err) {
          failures.push(`seed ${seed} step ${step}: ${String(err)}`);
          break;
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
