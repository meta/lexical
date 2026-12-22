/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $onUpdate,
  $setSelection,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_EDITOR,
  createEditor,
  type EditorState,
  type LexicalEditor,
  type LexicalNode,
  type ParagraphNode,
  SELECTION_CHANGE_COMMAND,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

// An update whose callback, nested update, transform or selection listener
// throws is discarded whether onError rethrows the error or only reports it:
// nothing of it stays pending, so the next update starts from the committed
// state and commits only its own changes, with only its own tags.

type Mode = 'rethrows' | 'reports';
const MODES: Mode[] = ['rethrows', 'reports'];

interface Commit {
  tags: string[];
  prev: string;
  next: string;
  dirtyText: string[];
}

const $text = () => $getRoot().getTextContent();
const $p = (text: string) =>
  $createParagraphNode().append($createTextNode(text));
const textOf = (state: EditorState) => state.read($text);
/** The text node of a paragraph. */
const $textOf = (paragraph: LexicalNode) =>
  (paragraph as ParagraphNode).getFirstChildOrThrow() as TextNode;
const $first = () => $textOf($getRoot().getFirstChildOrThrow());
const $last = () => $textOf($getRoot().getLastChildOrThrow());

function setUp(mode: Mode, configure?: (editor: LexicalEditor) => void) {
  const errors: Error[] = [];
  const editor = createEditor({
    onError: error => {
      errors.push(error);
      if (mode === 'rethrows') {
        throw error;
      }
    },
  });
  configure?.(editor);
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode('one')),
        $createParagraphNode().append($createTextNode('two')),
      );
    },
    {discrete: true},
  );
  const commits: Commit[] = [];
  editor.registerUpdateListener(
    ({tags, prevEditorState, editorState, dirtyLeaves}) => {
      commits.push({
        dirtyText: editorState.read(() =>
          [...dirtyLeaves].map(key => {
            const node = editorState._nodeMap.get(key);
            return node instanceof TextNode ? node.getTextContent() : key;
          }),
        ),
        next: textOf(editorState),
        prev: textOf(prevEditorState),
        tags: [...tags].sort(),
      });
    },
  );
  return {commits, editor, errors};
}

/** Runs an update that fails; the app catches what onError rethrows. */
function fail(mode: Mode, run: () => void) {
  if (mode === 'rethrows') {
    expect(run).toThrow('app bug');
  } else {
    run();
  }
}

/** The next update commits alone: its own change, with its own tag. */
function expectNextUpdateAlone(
  editor: LexicalEditor,
  commits: Commit[],
  before: string,
) {
  commits.length = 0;
  editor.update(() => void $last().setTextContent('two!'), {
    discrete: true,
    tag: 'next',
  });
  expect(commits).toEqual([
    {
      dirtyText: ['two!'],
      next: before.replace(/two$/, 'two!'),
      prev: before,
      tags: ['next'],
    },
  ]);
}

describe('a nested update started after a forced commit', () => {
  test.each([false, true])(
    'runs only completed callbacks (throws: %s)',
    async throws => {
      const {editor, errors} = setUp('reports');
      const calls: string[] = [];
      editor.update(
        () => {
          editor.read('force-commit', $text);
          editor.update(
            () => {
              $onUpdate(() => calls.push('inside'));
              if (throws) {
                throw new Error('app bug');
              }
            },
            {onUpdate: () => calls.push('inner')},
          );
        },
        {onUpdate: () => calls.push('outer')},
      );
      await Promise.resolve();
      expect(errors.map(e => e.message)).toEqual(throws ? ['app bug'] : []);
      expect(calls).toEqual(throws ? ['outer'] : ['outer', 'inner', 'inside']);
    },
  );
});

describe.each(MODES)('an update that throws, onError %s', mode => {
  test('a fresh nested failure after a forced commit drops its own callbacks', async () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    fail(mode, () =>
      editor.update(() => {
        $first().setTextContent('committed');
        editor.read('force-commit', $text);
        editor.update(
          () => {
            $last().setTextContent('discarded');
            $onUpdate(() => calls.push('inside'));
            throw new Error('app bug');
          },
          {onUpdate: () => calls.push('failed')},
        );
      }),
    );
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('committed\n\ntwo');
    editor.update(() => void $last().setTextContent('next'), {
      discrete: true,
      onUpdate: () => calls.push('next'),
    });
    expect(calls).toEqual(['next']);
  });

  for (const discrete of [true, false]) {
    test(`a callback that changes text, then throws (discrete: ${discrete})`, () => {
      const {editor, errors, commits} = setUp(mode);
      fail(mode, () =>
        editor.update(
          () => {
            $first().setTextContent('CHANGED');
            throw new Error('app bug');
          },
          discrete ? {discrete, tag: 'failed'} : {tag: 'failed'},
        ),
      );
      expect(errors.map(e => e.message)).toEqual(['app bug']);
      expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
      expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    });
  }

  test('only the next update runs its completion callbacks', () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    fail(mode, () =>
      editor.update(
        () => {
          $first().setTextContent('discarded');
          $onUpdate(() => calls.push('inside'));
          throw new Error('app bug');
        },
        {onUpdate: () => calls.push('option')},
      ),
    );
    expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    expect(calls).toEqual([]);
    editor.update(() => void $last().setTextContent('next'), {
      discrete: true,
      onUpdate: () => calls.push(textOf(editor.getEditorState())),
    });
    expect(calls).toEqual(['one\n\nnext']);
  });

  test('a callback that throws before any change, then an update that changes nothing', async () => {
    // As a collaboration binding's read of a remote change that changes
    // nothing here: an update that reused the failed update's pending state
    // would leave its tag to the next commit.
    const {editor, commits} = setUp(mode);
    fail(mode, () =>
      editor.update(
        () => {
          throw new Error('app bug');
        },
        {discrete: true},
      ),
    );
    editor.update(() => {}, {discrete: true, tag: COLLABORATION_TAG});
    expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    expect(editor._pendingEditorState).toBe(null);
  });

  test('a transform that throws', () => {
    const {editor, commits} = setUp(mode, e =>
      e.registerNodeTransform(TextNode, node => {
        if (node.getTextContent() === 'boom') {
          throw new Error('app bug');
        }
      }),
    );
    fail(mode, () =>
      editor.update(() => void $first().setTextContent('boom'), {
        discrete: true,
      }),
    );
    expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
  });

  test('a nested update that throws discards the update it is part of', () => {
    const {editor, commits} = setUp(mode);
    const calls: string[] = [];
    fail(mode, () =>
      editor.update(
        () => {
          $first().setTextContent('ONE');
          editor.update(
            () => {
              $last().setTextContent('TWO');
              throw new Error('app bug');
            },
            {onUpdate: () => calls.push('inner')},
          );
        },
        {discrete: true, onUpdate: () => calls.push('outer')},
      ),
    );
    expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    expect(calls).toEqual([]);
  });

  test.each(['read', 'setEditorState'] as const)(
    'a completed nested edit keeps its callbacks after %s and a later failure',
    async commitWith => {
      const {editor} = setUp(mode);
      const replacement = editor.getEditorState();
      const calls: string[] = [];
      const record = () => calls.push('nested');
      fail(mode, () =>
        editor.update(() => {
          editor.update(
            () => {
              $first().setTextContent('committed');
              $onUpdate(() => calls.push('inside'));
              if (commitWith === 'read') {
                editor.read('force-commit', $text);
              }
              editor.update(
                () => {
                  if (commitWith === 'setEditorState') {
                    editor.setEditorState(replacement);
                  } else {
                    $last().setTextContent('discarded');
                  }
                  $onUpdate(record);
                  throw new Error('app bug');
                },
                {onUpdate: () => calls.push('failed')},
              );
            },
            {onUpdate: record},
          );
        }),
      );
      await Promise.resolve();
      expect(textOf(editor.getEditorState())).toBe('committed\n\ntwo');
      expect(calls).toEqual(['nested', 'inside']);
      editor.update(() => void $last().setTextContent('next'), {
        discrete: true,
        onUpdate: () => calls.push('next'),
      });
      expect(calls).toEqual(['nested', 'inside', 'next']);
    },
  );

  test('an update batched after another one discards both', async () => {
    const {editor, commits} = setUp(mode);
    const calls: string[] = [];
    editor.update(() => void $first().setTextContent('ONE'), {
      onUpdate: () => calls.push('first'),
    });
    fail(mode, () =>
      editor.update(() => {
        $last().setTextContent('TWO');
        throw new Error('app bug');
      }),
    );
    // The commit the first update scheduled finds nothing to commit.
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    expect(calls).toEqual([]);
  });

  test('keeps the callback of an earlier update committed before the error', async () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    editor.update(() => void $first().setTextContent('ONE'), {
      onUpdate: () => calls.push('first'),
    });
    fail(mode, () =>
      editor.update(
        () => {
          editor.read('force-commit', $text);
          throw new Error('app bug');
        },
        {onUpdate: () => calls.push('failed')},
      ),
    );
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('ONE\n\ntwo');
    expect(calls).toEqual(['first']);
  });

  test('rolling back a later batch keeps callbacks from an earlier commit', async () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    editor.update(
      () => {
        $first().setTextContent('committed');
        editor.read('force-commit', $text);
      },
      {onUpdate: () => calls.push('committed')},
    );
    editor.update(() => void $last().setTextContent('pending'), {
      onUpdate: () => calls.push('pending'),
    });
    fail(mode, () =>
      editor.update(() => {
        $onUpdate(() => calls.push('failed'));
        throw new Error('app bug');
      }),
    );
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('committed\n\ntwo');
    expect(calls).toEqual(['committed']);
  });

  test('keeps callbacks from the state committed by setEditorState', async () => {
    const {editor} = setUp(mode);
    const replacement = editor.getEditorState();
    const calls: string[] = [];
    editor.update(() => void $first().setTextContent('committed'), {
      onUpdate: () => calls.push('committed'),
    });
    editor.update(() => editor.setEditorState(replacement), {
      onUpdate: () => calls.push('replacement'),
    });
    fail(mode, () =>
      editor.update(() => {
        throw new Error('app bug');
      }),
    );
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('committed\n\ntwo');
    expect(calls).toEqual(['committed']);
  });

  test('a fresh nested batch can roll back after the outer edit committed', async () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    editor.update(
      () => {
        $first().setTextContent('committed');
        editor.read('force-commit', $text);
        editor.update(() => void $last().setTextContent('pending'), {
          onUpdate: () => calls.push('pending'),
        });
      },
      {onUpdate: () => calls.push('committed')},
    );
    fail(mode, () =>
      editor.update(() => {
        throw new Error('app bug');
      }),
    );
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('committed\n\ntwo');
    expect(calls).toEqual(['committed']);
  });

  test('a listener edit committed during a failed update completes once', async () => {
    const {editor} = setUp(mode);
    const calls: string[] = [];
    editor.registerUpdateListener(({tags}) => {
      if (tags.has('outer')) {
        editor.update(() => void $last().setTextContent('listener'), {
          discrete: true,
          onUpdate: () => {
            calls.push('listener');
            editor.update(() => void $last().setTextContent('follow-up'), {
              discrete: true,
            });
          },
        });
      }
    });
    fail(mode, () =>
      editor.update(
        () => {
          $first().setTextContent('committed');
          editor.read('force-commit', $text);
          throw new Error('app bug');
        },
        {onUpdate: () => calls.push('failed'), tag: 'outer'},
      ),
    );
    expect(textOf(editor.getEditorState())).toBe('committed\n\nlistener');
    await Promise.resolve();
    expect(textOf(editor.getEditorState())).toBe('committed\n\nfollow-up');
    expect(calls).toEqual(['listener']);
  });

  test('a selection change listener that throws', () => {
    const {editor, commits} = setUp(mode, e =>
      e.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          $first().setTextContent('CHANGED');
          throw new Error('app bug');
        },
        COMMAND_PRIORITY_EDITOR,
      ),
    );
    fail(mode, () =>
      editor.update(
        () => {
          // A NodeSelection notifies its listeners in a headless editor too.
          const selection = $createNodeSelection();
          selection.add($last().getKey());
          $setSelection(selection);
        },
        {discrete: true},
      ),
    );
    expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    expect(editor.getEditorState()._selection).toBe(null);
    expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
  });

  test('what the failed update committed before it threw stays', () => {
    const {editor, commits} = setUp(mode);
    const other = editor.parseEditorState(editor.getEditorState().toJSON());
    fail(mode, () =>
      editor.update(
        () => {
          $first().setTextContent('ONE');
          // Commits what this update changed so far; the state it sets is
          // pending.
          editor.setEditorState(other);
          throw new Error('app bug');
        },
        {discrete: true},
      ),
    );
    // Its listeners saw 'ONE' committed.
    expect(commits.map(c => c.next)).toContain('ONE\n\ntwo');
    expect(textOf(editor.getEditorState())).toBe('ONE\n\ntwo');
    expectNextUpdateAlone(editor, commits, 'ONE\n\ntwo');
  });
});

describe.each(MODES)(
  'error handling of an update that throws, onError %s',
  mode => {
    test('a read in onError sees the committed state and commits nothing of the failed update', () => {
      const reads: string[] = [];
      const errors: Error[] = [];
      const editor = createEditor({
        onError: error => {
          errors.push(error);
          reads.push(editor.read($text));
          if (mode === 'rethrows') {
            throw error;
          }
        },
      });
      editor.update(() => void $getRoot().append($p('one'), $p('two')), {
        discrete: true,
      });
      fail(mode, () =>
        editor.update(
          () => {
            $first().setTextContent('FAILED');
            throw new Error('app bug');
          },
          {discrete: true},
        ),
      );
      expect(reads).toEqual(['one\n\ntwo']);
      expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    });

    test('the updates it queued are dropped with it', async () => {
      const {editor, commits} = setUp(mode);
      fail(mode, () =>
        editor.update(
          () => {
            $first().setTextContent('ONE');
            editor.update(() => void $last().setTextContent('TWO'));
            throw new Error('app bug');
          },
          {discrete: true},
        ),
      );
      await Promise.resolve();
      expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
      expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    });

    test('the updates queued before it still run', async () => {
      const {editor} = setUp(mode);
      editor.registerUpdateListener(({tags}) => {
        if (tags.has('queue')) {
          editor.update(() => {
            throw new Error('app bug');
          });
          editor.update(() => void $last().setTextContent('TWO'));
        }
      });
      fail(mode, () =>
        editor.update(() => void $first().setTextContent('ONE'), {
          discrete: true,
          tag: 'queue',
        }),
      );
      await Promise.resolve();
      expect(textOf(editor.getEditorState())).toBe('ONE\n\nTWO');
    });

    test('an error thrown while the editor is restored is reported too', () => {
      const {editor, errors} = setUp(mode);
      let armed = true;
      editor.registerUpdateListener(() => {
        if (armed) {
          armed = false;
          throw new Error('listener bug');
        }
      });
      const run = () =>
        editor.update(
          () => {
            $first().setTextContent('FAILED');
            throw new Error('app bug');
          },
          {discrete: true},
        );
      if (mode === 'rethrows') {
        // The caller gets the error onError rethrew.
        expect(run).toThrow('app bug');
        expect(errors.map(e => e.message)).toEqual(['app bug', 'listener bug']);
      } else {
        expect(run).toThrow('listener bug');
        expect(errors.map(e => e.message)).toEqual(['app bug']);
      }
      expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
    });

    test('an update onError queues runs, also when restoring the editor throws', async () => {
      const errors: Error[] = [];
      const editor = createEditor({
        onError: error => {
          errors.push(error);
          if (error.message === 'app bug') {
            editor.update(() => void $first().setTextContent('repaired'), {
              discrete: true,
            });
          }
          if (mode === 'rethrows') {
            throw error;
          }
        },
      });
      editor.update(() => void $getRoot().append($p('one'), $p('two')), {
        discrete: true,
      });
      let armed = true;
      editor.registerUpdateListener(() => {
        if (armed) {
          armed = false;
          throw new Error('listener bug');
        }
      });
      expect(() =>
        editor.update(
          () => {
            $first().setTextContent('FAILED');
            throw new Error('app bug');
          },
          {discrete: true},
        ),
      ).toThrow(mode === 'rethrows' ? 'app bug' : 'listener bug');
      await Promise.resolve();
      expect(textOf(editor.getEditorState())).toBe('repaired\n\ntwo');
    });

    test('a nested update sharing its pending state: reported once, discarded as a whole', () => {
      const {editor, errors, commits} = setUp(mode, e =>
        e.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            throw new Error('app bug');
          },
          COMMAND_PRIORITY_EDITOR,
        ),
      );
      const other = createEditor({onError: e => void errors.push(e)});
      other.update(() => void $getRoot().append($p('other')), {discrete: true});
      const otherState = editor.parseEditorState(
        other.getEditorState().toJSON(),
      );
      fail(mode, () =>
        editor.update(
          () => {
            $first().setTextContent('ONE');
            const selection = $createNodeSelection();
            selection.add($last().getKey());
            $setSelection(selection);
            // Commits this update so far: its selection change notifies the
            // listener, which throws.
            editor.setEditorState(otherState);
          },
          {discrete: true},
        ),
      );
      expect(errors.map(e => e.message)).toEqual(['app bug']);
      expect(textOf(editor.getEditorState())).toBe('one\n\ntwo');
      expectNextUpdateAlone(editor, commits, 'one\n\ntwo');
    });
  },
);

describe('an update listener that throws', () => {
  test('does not undo the commit, whatever onError does', () => {
    for (const mode of MODES) {
      const {editor, errors} = setUp(mode);
      const remove = editor.registerUpdateListener(() => {
        throw new Error('listener bug');
      });
      expect(() =>
        editor.update(() => void $first().setTextContent('ONE'), {
          discrete: true,
        }),
      ).toThrow('listener bug');
      remove();
      // Not an error of the update: onError is not called.
      expect(errors).toEqual([]);
      expect(editor._pendingEditorState).toBe(null);
      expect(textOf(editor.getEditorState())).toBe('ONE\n\ntwo');
    }
  });
});
