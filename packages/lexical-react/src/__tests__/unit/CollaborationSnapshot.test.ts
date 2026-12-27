/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $getYChangeState,
  CLEAR_DIFF_VERSIONS_COMMAND__EXPERIMENTAL,
  DIFF_VERSIONS_COMMAND__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKeyOrThrow,
  $getRoot,
  $isParagraphNode,
  $isTextNode,
  type LexicalEditor,
  type MutationListener,
  ParagraphNode,
  TextNode,
} from 'lexical';
import {
  $assertNodeType,
  expectHtmlToBeEqual,
  html,
} from 'lexical/src/__tests__/utils';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import * as Y from 'yjs';

import {type Client, createTestConnection, waitForReact} from '../utils';

describe('CollaborationSnapshot', () => {
  let container: null | HTMLDivElement = null;
  let client1: Client;
  let client2: Client;
  let editor1: LexicalEditor;
  let editor2: LexicalEditor;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const connector = createTestConnection(true);
    client1 = connector.createClient('1');
    client2 = connector.createClient('2');
    client1.start(container!);
    client2.start(container!);
    editor1 = client1.getEditor();
    editor2 = client2.getEditor();

    const mutationListener: MutationListener = mutations => {
      editor1.read('latest', () => {
        for (const [nodeKey, mutation] of mutations) {
          if (mutation === 'destroyed') {
            continue;
          }
          const element = editor1.getElementByKey(nodeKey);
          if (!element) {
            continue;
          }
          element.classList.remove('removed', 'added');
          const node = $getNodeByKeyOrThrow(nodeKey);
          const ychange = $getYChangeState<void>(node);
          if (!ychange) {
            continue;
          }
          const {type} = ychange;
          switch (type) {
            case 'removed':
              element.classList.add('y-removed');
              break;
            case 'added':
              element.classList.add('y-added');
              break;
            default:
            // no change
          }
        }
      });
    };

    editor1.registerMutationListener(TextNode, mutationListener);
    editor1.registerMutationListener(ParagraphNode, mutationListener);
  });

  afterEach(() => {
    client1.stop();
    client2.stop();
    document.body.removeChild(container!);
    container = null;
  });

  describe('DIFF_VERSIONS_COMMAND', () => {
    it('should diff between two snapshots', async () => {
      await waitForReact(() =>
        editor1.update(
          () => {
            $getRoot()
              .clear()
              .append(
                $createParagraphNode().append($createTextNode('ABC')),
                $createParagraphNode().append(
                  $createTextNode('Removed between snapshots'),
                ),
                $createParagraphNode().append(
                  $createTextNode('Removed before prevSnapshot'),
                ),
              );
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.update(
          () => {
            $assertNodeType(
              $getRoot().getChildAtIndex(2),
              $isParagraphNode,
            ).remove();
          },
          {discrete: true},
        ),
      );

      const prevSnapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getChildAtIndex(0),
              $isParagraphNode,
            );
            $assertNodeType(
              paragraph.getChildAtIndex(0),
              $isTextNode,
            ).spliceText(2, 1, '123');
            $assertNodeType(
              $getRoot().getChildAtIndex(1),
              $isParagraphNode,
            ).remove();
          },
          {discrete: true},
        ),
      );

      const snapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getChildAtIndex(0),
              $isParagraphNode,
            );
            paragraph.append($createTextNode('!'));
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          prevSnapshot,
          snapshot,
        }),
      );

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">AB</span>
            <span class="y-removed" data-lexical-text="true">C</span>
            <span class="y-added" data-lexical-text="true">123</span>
          </p>
          <p class="y-removed" dir="auto">
            <span class="y-removed" data-lexical-text="true">
              Removed between snapshots
            </span>
          </p>
        `,
      );

      expectHtmlToBeEqual(
        client2.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">AB123!</span>
          </p>
        `,
      );
    });

    it('should diff from start of time if no prevSnapshot is provided', async () => {
      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getFirstChild(),
              $isParagraphNode,
            );
            paragraph.append($createTextNode('Hello'));
          },
          {discrete: true},
        ),
      );
      const snapshot = Y.snapshot(client1.getDoc());

      // Another update that will not be in the snapshot
      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getFirstChild(),
              $isParagraphNode,
            );
            paragraph.append($createTextNode(' world'));
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          snapshot,
        }),
      );

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p class="y-added" dir="auto">
            <span class="y-added" data-lexical-text="true">Hello</span>
          </p>
        `,
      );

      expectHtmlToBeEqual(
        client2.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">Hello world</span>
          </p>
        `,
      );
    });

    it('should diff to latest state if no snapshot is provided', async () => {
      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getFirstChild(),
              $isParagraphNode,
            );
            paragraph.append($createTextNode('Hello'));
          },
          {discrete: true},
        ),
      );
      const prevSnapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.update(
          () => {
            const paragraph = $assertNodeType(
              $getRoot().getFirstChild(),
              $isParagraphNode,
            );
            paragraph.append($createTextNode(' world'));
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          prevSnapshot,
        }),
      );

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">Hello</span>
            <span class="y-added" data-lexical-text="true">world</span>
          </p>
        `,
      );

      expectHtmlToBeEqual(
        client2.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">Hello world</span>
          </p>
        `,
      );
    });

    it('should not include elements that were added and removed between snapshots', async () => {
      await waitForReact(() =>
        editor1.update(
          () => {
            $assertNodeType(
              $getRoot().getFirstChild(),
              $isParagraphNode,
            ).append($createTextNode('First paragraph'));
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.update(
          () => {
            $getRoot().append(
              $createParagraphNode().append(
                $createTextNode('Paragraph that will be removed'),
              ),
            );
          },
          {discrete: true},
        ),
      );

      await waitForReact(() =>
        editor1.update(
          () => {
            $getRoot().splice(1, 1, []);
          },
          {discrete: true},
        ),
      );

      const snapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          snapshot,
        }),
      );

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p class="y-added" dir="auto">
            <span class="y-added" data-lexical-text="true">
              First paragraph
            </span>
          </p>
        `,
      );
    });

    it('should ignore changes from other clients while in diff mode', async () => {
      await waitForReact(() => {
        editor1.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('ABC'));
        });
      });

      const snapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          snapshot,
        }),
      );

      await waitForReact(() => {
        editor2.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('XYZ'));
        });
      });

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p class="y-added" dir="auto">
            <span class="y-added" data-lexical-text="true">ABC</span>
          </p>
        `,
      );

      expectHtmlToBeEqual(
        client2.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">ABCXYZ</span>
          </p>
        `,
      );
    });

    it('should not sync changes to yjs while in diff mode', async () => {
      await waitForReact(() => {
        editor1.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('ABC'));
        });
      });

      const snapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          snapshot,
        }),
      );

      await waitForReact(() => {
        editor1.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('!'));
        });
      });

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p class="y-added" dir="auto">
            <span class="y-added" data-lexical-text="true">ABC</span>
            <span data-lexical-text="true">!</span>
          </p>
        `,
      );

      expectHtmlToBeEqual(
        client2.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">ABC</span>
          </p>
        `,
      );
    });
  });

  describe('CLEAR_DIFF_VERSIONS_COMMAND', () => {
    it('does not replay a pre-synced document when leaving diff mode', async () => {
      client2.stop();
      client2.connect();
      const snapshot = Y.snapshot(client2.getDoc());
      await waitForReact(() => {
        client1.update(() => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Live')));
        });
      });
      await waitForReact(() => {
        client2.start(container!, undefined, {shouldBootstrapEditor: false});
      });
      const editor = client2.getEditor();
      expect(client2.getContainer().textContent).toBe('Live');
      await waitForReact(() =>
        editor.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {snapshot}),
      );
      expect(client2.getContainer().textContent).toBe('');

      // Clearing the diff restores the live nodes. Resubscribing to Yjs
      // must not replace them with another copy of the same content.
      let restoredKeys: string[] = [];
      await waitForReact(() => {
        editor.dispatchCommand(CLEAR_DIFF_VERSIONS_COMMAND__EXPERIMENTAL);
        restoredKeys = editor.read('pending', () =>
          $getRoot().getChildrenKeys(),
        );
      });
      expect(client2.getContainer().textContent).toBe('Live');
      expect(editor.read('latest', () => $getRoot().getChildrenKeys())).toEqual(
        restoredKeys,
      );
    });

    it('recover editor state after clear diff versions command', async () => {
      await waitForReact(() => {
        editor1.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('ABC'));
        });
      });

      const snapshot = Y.snapshot(client1.getDoc());

      await waitForReact(() =>
        editor1.dispatchCommand(DIFF_VERSIONS_COMMAND__EXPERIMENTAL, {
          snapshot,
        }),
      );

      await waitForReact(() => {
        editor2.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('XYZ'));
        });
      });

      await waitForReact(() =>
        editor1.dispatchCommand(CLEAR_DIFF_VERSIONS_COMMAND__EXPERIMENTAL),
      );

      await new Promise(resolve => setTimeout(resolve, 100));

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">ABCXYZ</span>
          </p>
        `,
      );
      expectHtmlToBeEqual(client1.getHTML(), client2.getHTML());

      // Ensure that updates after synced again.
      await waitForReact(() => {
        editor1.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('!'));
        });
      });

      await waitForReact(() => {
        editor2.update(() => {
          const paragraph = $assertNodeType(
            $getRoot().getFirstChild(),
            $isParagraphNode,
          );
          paragraph.append($createTextNode('?'));
        });
      });

      expectHtmlToBeEqual(
        client1.getHTML(),
        html`
          <p dir="auto">
            <span data-lexical-text="true">ABCXYZ!?</span>
          </p>
        `,
      );
      expectHtmlToBeEqual(client1.getHTML(), client2.getHTML());
    });
  });
});
