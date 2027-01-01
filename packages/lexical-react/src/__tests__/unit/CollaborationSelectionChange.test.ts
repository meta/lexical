/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $hasUpdateTag,
  $isRangeSelection,
  $onUpdate,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  HISTORIC_TAG,
  type LexicalEditor,
  SELECTION_CHANGE_COMMAND,
  TextNode,
  UNDO_COMMAND,
} from 'lexical';
import {assert, describe, expect, onTestFinished, test, vi} from 'vitest';

import {createTestConnection, waitForReact} from '../utils';

describe.each([false, true])(
  'selection listener edits (collab V2: %s)',
  useV2 => {
    test.each(['remote', 'undo'])(
      'syncs a deferred local listener edit following a %s caret change',
      async origin => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const connection = createTestConnection(useV2);
        const first = connection.createClient('1');
        const second = connection.createClient('2');
        first.start(container);
        second.start(container);
        onTestFinished(() => {
          first.stop();
          second.stop();
          container.remove();
        });
        await waitForReact(() => {
          first.update(() => {
            $getRoot()
              .clear()
              .append($createParagraphNode().append($createTextNode('hello')));
          });
        });
        if (origin === 'undo') {
          await waitForReact(() => {
            second.update(() => {
              $getRoot().getAllTextNodes()[0].spliceText(0, 0, 'x');
            });
          });
        }
        await waitForReact(() => {
          second.update(() => $getRoot().getAllTextNodes()[0].select(2, 2));
        });
        const tag = origin === 'undo' ? HISTORIC_TAG : COLLABORATION_TAG;
        const edit = vi.fn(() => {
          expect($hasUpdateTag(COLLABORATION_TAG)).toBe(false);
          expect($hasUpdateTag(HISTORIC_TAG)).toBe(false);
          $getRoot().getAllTextNodes()[0].setFormat('bold');
        });
        const editor = second.getEditor();
        let markedAsRemote: boolean | undefined;
        const removeListener = editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            if ($hasUpdateTag(tag)) {
              markedAsRemote = $hasUpdateTag(COLLABORATION_TAG);
              // Local content edits must run after the remote/undo commit, in
              // an update that participates in Yjs synchronization normally.
              $onUpdate(() => editor.update(edit));
            }
            return false;
          },
          COMMAND_PRIORITY_LOW,
        );
        onTestFinished(removeListener);
        await waitForReact(() => {
          if (origin === 'undo') {
            editor.dispatchCommand(UNDO_COMMAND);
          } else {
            first.update(() => {
              $getRoot().getAllTextNodes()[0].spliceText(0, 0, 'x');
            });
          }
        });
        // Listeners that ignore peer edits must still see local undo.
        expect(markedAsRemote).toBe(origin === 'remote');
        expect(edit).toHaveBeenCalledTimes(1);
        expect(
          editor.read(() => $getRoot().getAllTextNodes()[0].hasFormat('bold')),
        ).toBe(true);
        expect(first.getHTML()).toBe(second.getHTML());
        expect(first.getDocJSON()).toEqual(second.getDocJSON());
      },
    );
  },
);

describe.each([false, true])(
  "a collaborator's change that moves the caret (collab V2: %s)",
  useV2 => {
    // The text after a `|` goes to a paragraph of its own.
    const $splitAtBar = (node: TextNode) => {
      const text = node.getTextContent();
      const at = text.indexOf('|');
      if (at !== -1) {
        node.setTextContent(text.slice(0, at));
        node
          .getParentOrThrow()
          .insertAfter(
            $createParagraphNode().append($createTextNode(text.slice(at + 1))),
          );
      }
    };
    const $textOf = (text: string) => {
      const node = $getRoot()
        .getAllTextNodes()
        .find(n => n.getTextContent() === text);
      assert(node !== undefined, text);
      return node;
    };

    /** Two editors of `hello` and `other`, the second one's caret in `hello`. */
    async function open() {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const connection = createTestConnection(useV2);
      const first = connection.createClient('1');
      const second = connection.createClient('2');
      first.start(container);
      second.start(container);
      onTestFinished(() => {
        first.stop();
        second.stop();
        container.remove();
      });
      await waitForReact(() => {
        first.update(() => {
          $getRoot()
            .clear()
            .append(
              $createParagraphNode().append($createTextNode('hello')),
              $createParagraphNode().append($createTextNode('other')),
            );
        });
      });
      await waitForReact(() => {
        second.update(() => $textOf('hello').select(3, 3));
      });
      const editor = second.getEditor();
      const seen: string[] = [];
      onTestFinished(
        editor.registerNodeTransform(TextNode, node => {
          seen.push(node.getTextContent());
          $splitAtBar(node);
        }),
      );
      await waitForReact(() => {});
      seen.length = 0;
      const texts = (client: typeof first) =>
        client.getEditor().read(() =>
          $getRoot()
            .getChildren()
            .map(node => node.getTextContent()),
        );
      return {editor, first, second, seen, texts};
    }

    test('runs no transform, and what is typed next is stored once', async () => {
      const {first, second, seen, texts} = await open();
      await waitForReact(() => {
        first.update(() => void $textOf('hello').spliceText(0, 0, 'x|'));
      });
      expect(seen).toEqual([]);
      expect(texts(second)).toEqual(['x|hello', 'other']);

      await waitForReact(() => {
        second.update(() => {
          $textOf('x|hello').selectEnd().insertText('!');
        });
      });
      expect(texts(first)).toEqual(['x', 'hello!', 'other']);
      expect(texts(second)).toEqual(['x', 'hello!', 'other']);
    });

    test('is announced once, in the commit that brings it, and an undo too', async () => {
      const {editor, first, second, seen} = await open();
      const log: string[] = [];
      onTestFinished(
        editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            const selection = $getSelection();
            assert($isRangeSelection(selection), 'a range');
            const {anchor} = selection;
            log.push(`${anchor.getNode().getTextContent()}@${anchor.offset}`);
            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
      );
      onTestFinished(
        editor.registerUpdateListener(({tags}) => {
          log.push(
            tags.has(COLLABORATION_TAG)
              ? 'collaboration'
              : tags.has(HISTORIC_TAG)
                ? 'historic'
                : 'local',
          );
        }),
      );
      await waitForReact(() => {
        first.update(() => void $textOf('hello').spliceText(0, 0, 'x'));
      });
      expect(log).toEqual(['xhello@4', 'collaboration']);
      // A change that leaves the caret where it is announces nothing.
      await waitForReact(() => {
        first.update(() => void $textOf('other').spliceText(0, 0, 'an'));
      });
      expect(log.slice(2)).toEqual(['collaboration']);
      await waitForReact(() => {
        second.update(() => $textOf('xhello').selectEnd().insertText('y'));
      });
      log.length = 0;
      seen.length = 0;
      await waitForReact(() => {
        editor.dispatchCommand(UNDO_COMMAND);
      });
      expect(log).toEqual(['xhello@6', 'historic']);
      expect(seen).toEqual([]);
    });

    test('runs no transform either if a listener moves the caret, or commits', async () => {
      for (const $listener of [
        () => void $textOf('other').select(1, 1),
        (editor: LexicalEditor) =>
          editor.update(() => void $textOf('other').select(1, 1)),
        (editor: LexicalEditor) => editor.read(() => {}),
      ]) {
        const {editor, first, second, seen, texts} = await open();
        let done = false;
        onTestFinished(
          editor.registerCommand(
            SELECTION_CHANGE_COMMAND,
            () => {
              if (!done) {
                done = true;
                $listener(editor);
              }
              return false;
            },
            COMMAND_PRIORITY_LOW,
          ),
        );
        await waitForReact(() => {
          first.update(() => void $textOf('hello').spliceText(0, 0, 'x|'));
        });
        expect(done).toBe(true);
        expect(seen).toEqual([]);
        expect(texts(second)).toEqual(['x|hello', 'other']);
        const root = editor.getRootElement();
        assert(root !== null, 'the root element');
        expect([...root.children].map(child => child.textContent)).toEqual([
          'x|hello',
          'other',
        ]);
      }
    });

    test('runs no transform either if the change merges with the text of the caret', async () => {
      const {first, second, seen, texts} = await open();
      await waitForReact(() => {
        first.update(() => void $textOf('hello').remove());
      });
      await waitForReact(() => {
        first.disconnect();
        second.disconnect();
      });
      const $type = (text: string) => () =>
        void $getRoot().selectStart().insertText(text);
      await waitForReact(() => first.update($type('x|y')));
      await waitForReact(() => second.update($type('bee')));
      seen.length = 0;
      await waitForReact(() => {
        first.connect();
        second.connect();
      });
      await waitForReact(() => {});
      expect(seen).toEqual([]);
      expect(texts(second)).toEqual(texts(first));
      expect(texts(second)[1]).toBe('other');
    });

    test('runs no transform either if a listener stops the command, and adds no listener per change', async () => {
      const {editor, first, second, seen, texts} = await open();
      onTestFinished(
        editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => true,
          COMMAND_PRIORITY_CRITICAL,
        ),
      );
      const listeners = () =>
        (editor._commands.get(SELECTION_CHANGE_COMMAND) || []).reduce(
          (sum, {size}) => sum + size,
          0,
        );
      await waitForReact(() => {
        first.update(() => void $textOf('hello').spliceText(0, 0, 'x|'));
      });
      const before = listeners();
      await waitForReact(() => {
        first.update(() => void $textOf('x|hello').spliceText(0, 0, 'y'));
      });
      expect(listeners()).toBe(before);
      expect(seen).toEqual([]);
      expect(texts(second)).toEqual(['yx|hello', 'other']);
    });

    test('leaves the updates of this editor alone: transforms run on what a listener edits', async () => {
      const {editor, first, second, texts} = await open();
      await waitForReact(() => {
        first.update(() => void $textOf('hello').spliceText(0, 0, 'x'));
      });
      let done = false;
      onTestFinished(
        editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            if (!done) {
              done = true;
              $textOf('other').setTextContent('a|b');
            }
            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
      );
      await waitForReact(() => {
        second.update(() => void $textOf('xhello').select(0, 0));
      });
      expect(texts(second)).toEqual(['xhello', 'a', 'b']);
      expect(texts(first)).toEqual(['xhello', 'a', 'b']);
    });

    test.each([false, true])(
      'an edit that a listener queues after a commit runs as any other (the command is dispatched again first: %s)',
      async again => {
        const {editor, first, second, seen, texts} = await open();
        let done = false;
        onTestFinished(
          editor.registerCommand(
            SELECTION_CHANGE_COMMAND,
            () => {
              if (!done) {
                done = true;
                if (again) {
                  editor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
                }
                editor.read(() => {});
                editor.update(
                  () => void $textOf('other').setTextContent('a|b'),
                );
              }
              return false;
            },
            COMMAND_PRIORITY_LOW,
          ),
        );
        await waitForReact(() => {
          first.update(() => void $textOf('hello').spliceText(0, 0, 'x'));
        });
        await waitForReact(() => {});
        expect(seen).toContain('a|b');
        expect(texts(second)).toEqual(['xhello', 'a', 'b']);
        expect(texts(first)).toEqual(['xhello', 'a', 'b']);
      },
    );

    test('later local updates that commit while others are queued run once each', async () => {
      const {editor, first, second, texts} = await open();
      await waitForReact(() => {
        first.update(() => void $textOf('hello').spliceText(0, 0, 'x'));
      });
      await waitForReact(() => {
        editor.update(() => {
          editor.update(() => editor.read(() => {}));
          editor.update(() => {
            $getRoot().append(
              $createParagraphNode().append($createTextNode('new')),
            );
          });
        });
      });
      expect(texts(second)).toEqual(['xhello', 'other', 'new']);
      expect(texts(first)).toEqual(['xhello', 'other', 'new']);
    });

    test('a listener finds no node that the change removed, and a read there leaves none behind', async () => {
      const {editor, first} = await open();
      const removed = editor.read(() => $textOf('other').getKey());
      const found: unknown[] = [];
      onTestFinished(
        editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            found.push($getNodeByKey(removed));
            editor.read(() => {});
            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
      );
      await waitForReact(() => {
        first.update(() => {
          $textOf('other').getParentOrThrow().remove();
          $textOf('hello').spliceText(0, 0, 'x');
        });
      });
      expect(found).toEqual([null]);
      // The root, a paragraph and its text.
      expect(editor.getEditorState()._nodeMap.size).toBe(3);
    });
  },
);
