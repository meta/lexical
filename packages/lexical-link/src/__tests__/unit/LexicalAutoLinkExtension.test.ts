/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {buildEditorFromExtensions} from '@lexical/extension';
import {
  $isAutoLinkNode,
  type AutoLinkConfig,
  autoLinkEmailMatcher,
  AutoLinkExtension,
  type AutoLinkNode,
  createLinkMatcherWithRegExp,
  type LinkMatcher,
} from '@lexical/link';
import {
  $create,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isParagraphNode,
  $isTextNode,
  configExtension,
  defineExtension,
  ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import {$assertNodeType} from 'lexical/src/__tests__/utils';
import {assert, describe, expect, test} from 'vitest';

class ExcludedParentNode extends ElementNode {
  $config() {
    return this.config('excluded-parent', {extends: ElementNode});
  }
}

function $isExcludedParentNode(
  node: LexicalNode | null | undefined,
): node is ExcludedParentNode {
  return node instanceof ExcludedParentNode;
}

const TestLexicalAutoLinkExtension = defineExtension({
  dependencies: [AutoLinkExtension],
  name: '[test root]',
  nodes: [ExcludedParentNode],
  theme: {
    link: 'my-autolink-class',
    text: {
      bold: 'my-bold-class',
      code: 'my-code-class',
      hashtag: 'my-hashtag-class',
      italic: 'my-italic-class',
      strikethrough: 'my-strikethrough-class',
      underline: 'my-underline-class',
      underlineStrikethrough: 'my-underline-strikethrough-class',
    },
  },
});

const URL_MATCHER = createLinkMatcherWithRegExp(
  /https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
);
const PORT_URL_MATCHER = createLinkMatcherWithRegExp(
  /https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}:\d+/,
);
const GH_TAG_MATCHER = createLinkMatcherWithRegExp(/GH-\d+/);

describe('LexicalAutoLinkExtension tests', () => {
  test('registerAutoLink does not cause infinite transform loop with #1234.Another', async () => {
    // Register AutoLink with a hashtag matcher that matches # followed by digits
    const hashtagMatcher = createLinkMatcherWithRegExp(/#\d+/);

    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        // Initialize content with #1234.Another - this should not cause an infinite loop
        $getRoot().append(
          $createParagraphNode().append($createTextNode('#1234.Another')),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          matchers: [hashtagMatcher],
        }),
      ],
      name: '[test override]',
    });

    // Verify content is correct and that #1234 was converted to an AutoLinkNode
    editor.read(() => {
      const root = $getRoot();
      const paragraphNode = root.getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      expect(paragraphNode.getTextContent()).toBe('#1234.Another');

      // Verify that #1234 was converted to an AutoLinkNode
      const autoLinkNode = paragraphNode.getFirstChild();
      assert(
        $isAutoLinkNode(autoLinkNode),
        'first child must be an AutoLinkNode',
      );

      // The AutoLinkNode should contain "#1234" only (the matched portion)
      expect(autoLinkNode.getTextContent()).toBe('#1234');

      // Verify that ".Another" is separate text after the link (unmatched portion)
      const nextSibling = autoLinkNode.getNextSibling();
      assert($isTextNode(nextSibling), 'next sibling must be a TextNode');
      expect(nextSibling.getTextContent()).toBe('.Another');
    });
  });

  test('excludeParents prevents auto-linking inside excluded parent nodes', async () => {
    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        $getRoot().append(
          $create(ExcludedParentNode).append(
            $createTextNode('https://example.com'),
          ),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          excludeParents: [$isExcludedParentNode],
          matchers: [URL_MATCHER],
        }),
      ],
      name: '[test override]',
    });

    editor.read(() => {
      const root = $getRoot();
      const excludedParent = root.getFirstChild();
      assert(
        $isExcludedParentNode(excludedParent),
        'first root child must be an ExcludedParentNode',
      );
      const child = excludedParent.getFirstChild();
      assert($isTextNode(child), 'child must be a TextNode');
      expect(child.getTextContent()).toBe('https://example.com');
    });
  });

  test('excludeParents does not prevent auto-linking in non-excluded parents', async () => {
    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('https://example.com')),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          excludeParents: [$isExcludedParentNode],
          matchers: [URL_MATCHER],
        }),
      ],
      name: '[test override]',
    });

    editor.read(() => {
      const root = $getRoot();
      const paragraphNode = root.getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      const autoLinkNode = paragraphNode.getFirstChild();
      assert(
        $isAutoLinkNode(autoLinkNode),
        'first child must be an AutoLinkNode',
      );
      expect(autoLinkNode.getTextContent()).toBe('https://example.com');
    });
  });

  test('default separator regex does not treat colon as an auto-link boundary', async () => {
    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('GH-123: investigate')),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          matchers: [GH_TAG_MATCHER],
        }),
      ],
      name: '[test override]',
    });

    editor.read(() => {
      const root = $getRoot();
      const paragraphNode = root.getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      const firstChild = paragraphNode.getFirstChild();
      assert($isTextNode(firstChild), 'first child must be a TextNode');
      expect(firstChild.getTextContent()).toBe('GH-123: investigate');
    });
  });

  test('custom separator regex can treat colon as an auto-link boundary', async () => {
    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('GH-123: investigate')),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          matchers: [GH_TAG_MATCHER],
          separatorRegex: /[.,;:\s]/,
        }),
      ],
      name: '[test override]',
    });

    editor.read(() => {
      const root = $getRoot();
      const paragraphNode = root.getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      const autoLinkNode = paragraphNode.getFirstChild();
      assert(
        $isAutoLinkNode(autoLinkNode),
        'first child must be an AutoLinkNode',
      );
      expect(autoLinkNode.getTextContent()).toBe('GH-123');

      const nextSibling = autoLinkNode.getNextSibling();
      assert($isTextNode(nextSibling), 'next sibling must be a TextNode');
      expect(nextSibling.getTextContent()).toBe(': investigate');
    });
  });

  test('custom separator regex does not break auto-linking URLs with embedded colons', async () => {
    using editor = buildEditorFromExtensions({
      $initialEditorState() {
        $getRoot().append(
          $createParagraphNode().append(
            $createTextNode('https://example.com:3000 '),
          ),
        );
      },
      dependencies: [
        TestLexicalAutoLinkExtension,
        configExtension(AutoLinkExtension, {
          matchers: [PORT_URL_MATCHER],
          separatorRegex: /[.,;:\s]/,
        }),
      ],
      name: '[test override]',
    });

    editor.read(() => {
      const root = $getRoot();
      const paragraphNode = root.getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      const autoLinkNode = paragraphNode.getFirstChild();
      assert(
        $isAutoLinkNode(autoLinkNode),
        'first child must be an AutoLinkNode',
      );
      expect(autoLinkNode.getTextContent()).toBe('https://example.com:3000');

      const nextSibling = autoLinkNode.getNextSibling();
      assert($isTextNode(nextSibling), 'next sibling must be a TextNode');
      expect(nextSibling.getTextContent()).toBe(' ');
    });
  });

  describe('handleLinkEdit keeps the matcher attributes in sync', () => {
    // Every attribute in LinkAttributes is derived from the matched url, so
    // re-running the matcher on edited text must refresh all of them.
    const ATTRIBUTE_MATCHER: LinkMatcher = text => {
      const match = /https?:\/\/[a-z]+\.com/.exec(text);
      if (match === null) {
        return null;
      }
      const host = match[0].replace('https://', '');
      return {
        attributes: {
          rel: `rel-${host}`,
          target: `target-${host}`,
          title: `title-${host}`,
        },
        index: match.index,
        length: match[0].length,
        text: match[0],
        url: match[0],
      };
    };

    function buildEditor() {
      return buildEditorFromExtensions({
        $initialEditorState() {
          $getRoot().append(
            $createParagraphNode().append($createTextNode('https://a.com')),
          );
        },
        dependencies: [
          TestLexicalAutoLinkExtension,
          configExtension(AutoLinkExtension, {
            matchers: [ATTRIBUTE_MATCHER],
          }),
        ],
        name: '[test attributes]',
      });
    }

    function $getAutoLink(): AutoLinkNode {
      const paragraph = $assertNodeType(
        $getRoot().getFirstChild(),
        $isParagraphNode,
      );
      return $assertNodeType(paragraph.getFirstChild(), $isAutoLinkNode);
    }

    function retypeAsB(editor: LexicalEditor) {
      editor.update(
        () => {
          const textNode = $assertNodeType(
            $getAutoLink().getFirstChild(),
            $isTextNode,
          );
          textNode.setTextContent('https://b.com');
        },
        {discrete: true},
      );
    }

    test('the creation path applies every attribute', () => {
      using editor = buildEditor();
      editor.read(() => {
        const autoLink = $getAutoLink();
        expect(autoLink.getURL()).toBe('https://a.com');
        expect(autoLink.getRel()).toBe('rel-a.com');
        expect(autoLink.getTarget()).toBe('target-a.com');
        expect(autoLink.getTitle()).toBe('title-a.com');
      });
    });

    test('editing the link text refreshes rel and target', () => {
      using editor = buildEditor();
      retypeAsB(editor);
      editor.read(() => {
        const autoLink = $getAutoLink();
        expect(autoLink.getURL()).toBe('https://b.com');
        expect(autoLink.getRel()).toBe('rel-b.com');
        expect(autoLink.getTarget()).toBe('target-b.com');
      });
    });

    test('editing the link text refreshes the title', () => {
      using editor = buildEditor();
      retypeAsB(editor);
      editor.read(() => {
        expect($getAutoLink().getTitle()).toBe('title-b.com');
      });
    });

    test('an attribute refresh is not reported as a url change', () => {
      const changes: [string | null, string | null][] = [];
      using editor = buildEditorFromExtensions({
        $initialEditorState() {
          $getRoot().append(
            $createParagraphNode().append($createTextNode('https://a.com')),
          );
        },
        dependencies: [
          TestLexicalAutoLinkExtension,
          configExtension(AutoLinkExtension, {
            changeHandlers: [
              (url, prevUrl) => {
                changes.push([url, prevUrl]);
              },
            ],
            matchers: [ATTRIBUTE_MATCHER],
          }),
        ],
        name: '[test change handler]',
      });
      changes.length = 0;
      retypeAsB(editor);

      // ChangeHandler is documented as (url, prevUrl). Every reported pair must
      // be a url, never a rel/target/title carried over from the same edit.
      expect(changes).toEqual([['https://b.com', 'https://a.com']]);
    });
  });

  describe('excludeTextNodes', () => {
    const $isInlineCode = (node: TextNode) => node.hasFormat('code');

    function buildEditor(
      $initialEditorState: () => void,
      config: Partial<AutoLinkConfig>,
    ) {
      return buildEditorFromExtensions({
        $initialEditorState,
        dependencies: [
          TestLexicalAutoLinkExtension,
          configExtension(AutoLinkExtension, config),
        ],
        name: '[test excludeTextNodes]',
      });
    }

    function $getParagraphChildren(): LexicalNode[] {
      const paragraphNode = $getRoot().getFirstChild();
      assert(
        $isParagraphNode(paragraphNode),
        'first root child must be a ParagraphNode',
      );
      return paragraphNode.getChildren();
    }

    function $describeChildren(): string[] {
      return $getParagraphChildren().map(
        node =>
          `${$isAutoLinkNode(node) ? 'autolink' : node.getType()}:${node.getTextContent()}`,
      );
    }

    const $appendInlineCodeExample = () => {
      $getRoot().append(
        $createParagraphNode().append(
          $createTextNode('Run '),
          $createTextNode('ssh user@example.com').setFormat('code'),
          $createTextNode(' now.'),
        ),
      );
    };

    test('inline code is linked when the option is not set', () => {
      using editor = buildEditor($appendInlineCodeExample, {
        matchers: [autoLinkEmailMatcher],
      });
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:Run ',
          'text:ssh ',
          'autolink:user@example.com',
          'text: now.',
        ]);
      });
    });

    test('a match inside an excluded text node is not linked', () => {
      using editor = buildEditor($appendInlineCodeExample, {
        excludeTextNodes: [$isInlineCode],
        matchers: [autoLinkEmailMatcher],
      });
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:Run ',
          'text:ssh user@example.com',
          'text: now.',
        ]);
        const codeNode = $getParagraphChildren()[1];
        assert($isTextNode(codeNode), 'second child must be a TextNode');
        expect(codeNode.hasFormat('code')).toBe(true);
      });
    });

    test('a match after an excluded text node is still linked', () => {
      using editor = buildEditor(
        () => {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('a@example.com').setFormat('code'),
              $createTextNode(' b@example.com'),
            ),
          );
        },
        {
          excludeTextNodes: [$isInlineCode],
          matchers: [autoLinkEmailMatcher],
        },
      );
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:a@example.com',
          'text: ',
          'autolink:b@example.com',
        ]);
      });
    });

    test('a match that only partly touches an excluded text node is not linked', () => {
      using editor = buildEditor(
        () => {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('https://exa'),
              $createTextNode('mple.com').setFormat('code'),
            ),
          );
        },
        {
          excludeTextNodes: [$isInlineCode],
          matchers: [URL_MATCHER],
        },
      );
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:https://exa',
          'text:mple.com',
        ]);
      });
    });

    test('a link is removed when its text becomes excluded', () => {
      const changes: [string | null, string | null][] = [];
      using editor = buildEditor(
        () => {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('https://example.com'),
            ),
          );
        },
        {
          changeHandlers: [
            (url, prevUrl) => {
              changes.push([url, prevUrl]);
            },
          ],
          excludeTextNodes: [$isInlineCode],
          matchers: [URL_MATCHER],
        },
      );
      editor.read(() => {
        expect($describeChildren()).toEqual(['autolink:https://example.com']);
      });
      changes.length = 0;

      editor.update(
        () => {
          const autoLinkNode = $getParagraphChildren()[0];
          assert(
            $isAutoLinkNode(autoLinkNode),
            'first child must be an AutoLinkNode',
          );
          const textNode = autoLinkNode.getFirstChild();
          assert($isTextNode(textNode), 'link child must be a TextNode');
          textNode.setFormat('code');
        },
        {discrete: true},
      );

      editor.read(() => {
        expect($describeChildren()).toEqual(['text:https://example.com']);
      });
      expect(changes).toEqual([[null, 'https://example.com']]);
    });

    test('an excluded TLD continuation after a link removes the link', () => {
      const $appendAfterLink = (editor: LexicalEditor) => {
        editor.update(
          () => {
            const paragraphNode = $getRoot().getFirstChild();
            assert(
              $isParagraphNode(paragraphNode),
              'first root child must be a ParagraphNode',
            );
            paragraphNode.append($createTextNode('.au').setFormat('code'));
          },
          {discrete: true},
        );
      };
      const $initialEditorState = () => {
        $getRoot().append(
          $createParagraphNode().append($createTextNode('https://example.com')),
        );
      };

      using editor = buildEditor($initialEditorState, {
        matchers: [URL_MATCHER],
      });
      $appendAfterLink(editor);
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'autolink:https://example.com.au',
        ]);
      });

      using excludingEditor = buildEditor($initialEditorState, {
        excludeTextNodes: [$isInlineCode],
        matchers: [URL_MATCHER],
      });
      $appendAfterLink(excludingEditor);
      excludingEditor.read(() => {
        expect($describeChildren()).toEqual([
          'text:https://example.com',
          'text:.au',
        ]);
      });
    });

    test('an excluded TLD continuation created with the text is not linked', () => {
      using editor = buildEditor(
        () => {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('https://example.com'),
              $createTextNode('.au').setFormat('code'),
            ),
          );
        },
        {
          excludeTextNodes: [$isInlineCode],
          matchers: [URL_MATCHER],
        },
      );
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:https://example.com',
          'text:.au',
        ]);
      });
    });

    test('predicates from several configs are merged', () => {
      using editor = buildEditorFromExtensions({
        $initialEditorState() {
          $getRoot().append(
            $createParagraphNode().append(
              $createTextNode('a@example.com').setFormat('code'),
              $createTextNode(' '),
              $createTextNode('b@example.com').setFormat('bold'),
              $createTextNode(' c@example.com'),
            ),
          );
        },
        dependencies: [
          TestLexicalAutoLinkExtension,
          configExtension(AutoLinkExtension, {
            excludeTextNodes: [$isInlineCode],
            matchers: [autoLinkEmailMatcher],
          }),
          configExtension(AutoLinkExtension, {
            excludeTextNodes: [node => node.hasFormat('bold')],
          }),
        ],
        name: '[test excludeTextNodes merge]',
      });
      editor.read(() => {
        expect($describeChildren()).toEqual([
          'text:a@example.com',
          'text: ',
          'text:b@example.com',
          'text: ',
          'autolink:c@example.com',
        ]);
      });
    });
  });
});
