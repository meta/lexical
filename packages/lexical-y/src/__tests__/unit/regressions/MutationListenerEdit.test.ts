/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @vitest-environment jsdom

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $setSelection,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_EDITOR,
  createCommand,
  IS_ITALIC,
  IS_UNDERLINE,
  TextNode,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {
  $block,
  $locateIn,
  $p,
  $selectIn,
  freshReader,
  setup,
} from '../../utils/harness';

// An app's mutation listener that edits the document (appends '#' to the
// last line, at most four times), in an editor with a DOM root: Lexical runs
// the update it makes at once, while it still notifies the listeners of the
// commit that triggered it.
// `variant`: 'discrete' makes the listener's update discrete; 'burst' applies
// the last remote change as three transactions in one task (each read runs
// the listener); 'queued' adds an app update listener that queues an update
// in the same commit as the listener's.
// 'local': the listener edits after two local commits in one task, with no
// remote change; 'inside': a provider applies a remote change inside a local
// update made after an earlier commit in the task, whose commit runs the
// listener; 'refused': the listener edits on the commit of a follow-up the
// binding refuses and reads again, after an earlier commit in the task.
type Variant =
  'plain' | 'discrete' | 'burst' | 'queued' | 'local' | 'inside' | 'refused';

async function run(gc: boolean, variant: Variant) {
  const discrete = variant === 'discrete';
  const t = await setup(
    () =>
      $getRoot().append(
        $createParagraphNode().append($createTextNode('zero')),
        $createParagraphNode().append($createTextNode('two')),
      ),
    {gc, ids: [1, 2, 3]},
  );
  const {a, b} = t;
  const host = document.createElement('div');
  host.contentEditable = 'true';
  document.body.append(host);
  a.editor.setRootElement(host);
  let made = 0;
  // 'burst': the listener edits only while the three transactions are read.
  let armed =
    variant !== 'burst' &&
    variant !== 'local' &&
    variant !== 'inside' &&
    variant !== 'refused';
  const limit =
    variant === 'burst'
      ? 3
      : variant === 'refused'
        ? 1
        : variant === 'local' || variant === 'inside'
          ? 2
          : 4;
  a.editor.registerMutationListener(
    TextNode,
    mutations => {
      if (armed && made < limit && mutations.size > 0) {
        made++;
        a.editor.update(
          () => {
            const last = $getRoot().getLastChild();
            const text = $isElementNode(last) ? last.getLastDescendant() : null;
            if ($isTextNode(text)) {
              text.setTextContent(text.getTextContent() + '#');
            }
          },
          discrete ? {discrete: true} : undefined,
        );
      }
    },
    {skipInitialization: true},
  );
  if (variant === 'queued') {
    let queued = 0;
    a.editor.registerUpdateListener(({dirtyLeaves}) => {
      if (queued < 2 && dirtyLeaves.size > 0) {
        queued++;
        a.editor.update(() => {
          const selection = $selectIn([0], 0);
          selection.insertText('@');
        });
      }
    });
  }
  b.update(() => {
    $selectIn([0], 0, 2).formatText('bold');
    $setSelection(null);
  });
  await t.sync();
  a.update(() => {
    $selectIn([0], 1, 1);
  });
  await Promise.resolve();
  await t.sync();
  if (variant === 'refused') {
    a.update(() => {
      $selectIn([0], 0, 1).formatText('underline');
      $setSelection(null);
    });
    armed = true;
    // A follow-up (BlockIdExtension's naming) may only set attributes or
    // delete: its text change is refused and read again.
    a.update(() => {
      const first = $getRoot().getFirstChild();
      const text = $isElementNode(first) ? first.getLastDescendant() : null;
      if ($isTextNode(text)) {
        text.setTextContent(text.getTextContent() + 'X');
      }
      $setSelection(null);
    }, 'block-id-repair');
  } else if (variant === 'local') {
    armed = true;
    a.update(() => {
      $selectIn([0], 0, 1).formatText('underline');
      $setSelection(null);
    });
    a.update(() => {
      $selectIn([0], 2, 3).formatText('underline');
      $setSelection(null);
    });
  } else if (variant === 'inside') {
    t.offline();
    b.update(() => {
      $selectIn([0], 2, 3).formatText('italic');
      $setSelection(null);
    });
    const remote = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc));
    a.update(() => {
      $selectIn([0], 0, 1).formatText('underline');
      $setSelection(null);
    });
    armed = true;
    a.update(() => {
      $selectIn([0], 3, 4).formatText('underline');
      $setSelection(null);
      Y.applyUpdate(a.doc, remote, 'provider');
    });
  } else if (variant === 'burst') {
    armed = true;
    for (const [from, to] of [
      [2, 3],
      [0, 1],
      [1, 2],
    ]) {
      b.editor.update(
        () => {
          $selectIn([0], from, to).formatText('italic');
          $setSelection(null);
        },
        {discrete: true},
      );
    }
  } else {
    b.update(() => {
      $selectIn([0], 2, 3).formatText('italic');
      $setSelection(null);
    });
  }
  await t.sync();
  expect(made).toBe(limit);
  // Each listener edit is stored once, as the editor shows it.
  const text = a.read(() => $getRoot().getTextContent());
  expect(text.endsWith('\n\ntwo' + '#'.repeat(limit))).toBe(true);
  expect(a.describe()).toBe((await freshReader(a)).describe());
  expect(b.describe()).toBe(a.describe());
  host.remove();
}

describe.each([false, true])('an edit a mutation listener makes, gc %s', gc => {
  test('is stored as the editor shows it', () => run(gc, 'plain'));
  test('with remote transactions read in one task: is stored as the editor shows it', () =>
    run(gc, 'burst'));
  test('with an update an update listener queues: is stored as the editor shows it', () =>
    run(gc, 'queued'));
  test('after two local commits in one task: is stored as the editor shows it', () =>
    run(gc, 'local'));
  test('with a remote change applied inside the local update: is stored as the editor shows it', () =>
    run(gc, 'inside'));
  test('on the commit of a refused follow-up: is stored as the editor shows it', () =>
    run(gc, 'refused'));
  // An app's own discrete update commits inside Lexical's notification of
  // the commit that triggered the listener, without the binding forcing it:
  // https://github.com/meta/lexical/issues/9799
  test.fails('in a discrete update: is stored as the editor shows it', () =>
    run(gc, 'discrete'),
  );
});

const APPEND_HASH = createCommand<void>('APPEND_HASH');

// A command dispatched by an update listener registered after the binding
// starts immediately. Its edit must not take the queued remote read's tags.
describe.each([false, true])(
  'a command an update listener dispatches, gc %s',
  gc => {
    test(
      // https://github.com/meta/lexical/issues/9805
      'with a remote change applied inside the local update: is stored as the editor shows it',
      async () => {
        const t = await setup(
          () =>
            $getRoot().append(
              $createParagraphNode().append($createTextNode('zero')),
              $createParagraphNode().append($createTextNode('two')),
            ),
          {gc, ids: [1, 2, 3]},
        );
        const {a, b} = t;
        let armed = false;
        let made = 0;
        a.editor.registerCommand(
          APPEND_HASH,
          () => {
            const last = $getRoot().getLastChild();
            const text = $isElementNode(last) ? last.getLastDescendant() : null;
            if ($isTextNode(text)) {
              text.setTextContent(text.getTextContent() + '#');
            }
            return true;
          },
          COMMAND_PRIORITY_EDITOR,
        );
        a.editor.registerUpdateListener(({dirtyLeaves}) => {
          if (armed && made < 1 && dirtyLeaves.size > 0) {
            made++;
            a.editor.dispatchCommand(APPEND_HASH, undefined);
          }
        });
        t.offline();
        b.update(() => {
          $selectIn([0], 2, 3).formatText('italic');
          $setSelection(null);
        });
        const remote = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc));
        a.update(() => {
          $selectIn([0], 0, 1).formatText('underline');
          $setSelection(null);
        });
        armed = true;
        a.update(() => {
          $selectIn([0], 3, 4).formatText('underline');
          $setSelection(null);
          Y.applyUpdate(a.doc, remote, 'provider');
        });
        await t.sync();
        expect(made).toBe(1);
        expect(a.read(() => $getRoot().getTextContent())).toBe('zero\n\ntwo#');
        expect(a.describe()).toBe((await freshReader(a)).describe());
        expect(b.describe()).toBe(a.describe());
      },
    );
  },
);

function $firstLineFormats() {
  return $block([0])
    .getAllTextNodes()
    .flatMap(node => Array.from(node.getTextContent(), () => node.getFormat()));
}

async function dispatchWithDeferredRead(
  gc: boolean,
  variant: 'provider' | 'listener' | 'before' | 'after' | 'undo' | 'reentrant',
) {
  const t = await setup(() => $getRoot().append($p('zero'), $p('two')), {
    gc,
    ids: [1, 2, 3],
  });
  const {a, b} = t;
  onTestFinished(() => t.peers.forEach(peer => peer.stop()));
  let armed = false;
  let made = 0;
  let sawItalic = false;
  const deliverRemote = () => {
    const updates = a.pending.get(b) ?? [];
    expect(updates).toHaveLength(1);
    a.pending.delete(b);
    Y.applyUpdate(a.doc, updates[0], a.net);
  };
  const queueEdit = () =>
    a.editor.update(() => {
      sawItalic = $locateIn($block([0]), 2)[0].hasFormat('italic');
      $selectIn([1], 0).insertText('@');
    });
  onTestFinished(
    a.editor.registerCommand(
      APPEND_HASH,
      () => {
        const text = $block([1]).getAllTextNodes().at(-1)!;
        text.setTextContent(text.getTextContent() + '#');
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    ),
  );
  onTestFinished(
    a.editor.registerUpdateListener(({dirtyLeaves, tags}) => {
      const reentrant = variant === 'reentrant';
      if (
        !armed ||
        dirtyLeaves.size === 0 ||
        (reentrant && tags.has(COLLABORATION_TAG))
      ) {
        return;
      }
      made++;
      expect(made).toBe(1);
      // Only the re-entry check leaves the listener armed until dispatch returns.
      armed = reentrant;
      if (variant === 'listener') {
        deliverRemote();
      }
      if (variant === 'before') {
        queueEdit();
      }
      a.editor.dispatchCommand(APPEND_HASH, undefined);
      armed = false;
      if (variant === 'after') {
        queueEdit();
      }
    }),
  );
  t.offline();
  b.update(() => {
    $selectIn([0], 2, 3).formatText('italic');
    $setSelection(null);
  });
  a.update(() => {
    $selectIn([0], 0, 1).formatText('underline');
    $setSelection(null);
  });
  armed = true;
  a.update(() => {
    $selectIn([0], 3, 4).formatText('underline');
    $setSelection(null);
    if (variant !== 'listener') {
      deliverRemote();
    }
  });
  expect(a.pending.has(b)).toBe(false);
  await t.sync();
  const queued = variant === 'before' || variant === 'after';
  if (queued) {
    expect(sawItalic).toBe(true);
  }
  expect(made).toBe(1);
  expect(a.read(() => $getRoot().getTextContent())).toBe(
    queued ? 'zero\n\n@two#' : 'zero\n\ntwo#',
  );
  expect(a.read($firstLineFormats)).toEqual([
    IS_UNDERLINE,
    0,
    IS_ITALIC,
    IS_UNDERLINE,
  ]);
  const stored = a.describe();
  const checkPeers = async () => {
    expect.soft((await freshReader(a)).describe()).toBe(stored);
    expect.soft(b.describe()).toBe(stored);
  };
  await checkPeers();
  if (variant === 'undo') {
    expect(a.binding.undo()).toBe(true);
    await t.sync();
    // The command may share a step with the underline on 'o'.
    expect.soft(a.read(() => $getRoot().getTextContent())).toBe('zero\n\ntwo');
    expect(a.read($firstLineFormats).slice(0, 3)).toEqual([
      IS_UNDERLINE,
      0,
      IS_ITALIC,
    ]);
    expect(a.binding.redo()).toBe(true);
    await t.sync();
    expect(a.describe()).toBe(stored);
    await checkPeers();
  } else if (variant === 'provider' || variant === 'listener') {
    let writes = 0;
    for (const peer of t.peers) {
      const count = (_update: Uint8Array, origin: unknown) => {
        if (origin !== peer.net) {
          writes++;
        }
      };
      peer.doc.on('update', count);
      onTestFinished(() => peer.doc.off('update', count));
    }
    await t.sync();
    expect(writes).toBe(0);
    expect(made).toBe(1);
    expect(a.describe()).toBe(stored);
    await checkPeers();
  }
}

describe.each([false, true])(
  'a listener command with a deferred read, gc %s',
  gc => {
    test('the provider applies the change during the local edit', () =>
      dispatchWithDeferredRead(gc, 'provider'));
    test('the listener applies the change just before dispatch', () =>
      dispatchWithDeferredRead(gc, 'listener'));
    test('an edit queued before dispatch sees the remote format', () =>
      dispatchWithDeferredRead(gc, 'before'));
    test('an edit queued after dispatch sees the remote format', () =>
      dispatchWithDeferredRead(gc, 'after'));
    test('undo and redo preserve the remote format', () =>
      dispatchWithDeferredRead(gc, 'undo'));
    test('the command does not re-enter the listener before returning', () =>
      dispatchWithDeferredRead(gc, 'reentrant'));
  },
);
