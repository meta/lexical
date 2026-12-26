/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// #9572: when typing over a selected chip, undo used to return only a
// caret. The reference below covers HistoryExtension in a headless editor.

import {
  buildEditorFromExtensions,
  configExtension,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $create,
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isNodeSelection,
  $isRangeSelection,
  $nodesOfType,
  $setSelection,
  createEditor,
  DecoratorNode,
  defineExtension,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import {describe, expect, onTestFinished, test} from 'vitest';

import {createYDoc, YBinding, YCollabExtension} from '../../..';

class ChipNode extends DecoratorNode<null> {
  $config() {
    return this.config('prod-chip', {extends: DecoratorNode});
  }
  createDOM(): HTMLElement {
    return document.createElement('span');
  }
  updateDOM(): false {
    return false;
  }
  isInline(): true {
    return true;
  }
  decorate(): null {
    return null;
  }
}

const NODES = [ChipNode];

function $build(): void {
  $getRoot()
    .clear()
    .append(
      $createParagraphNode().append(
        $createTextNode('before '),
        $create(ChipNode),
        $createTextNode(' after'),
      ),
    );
}

function seed(): Uint8Array {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [RichTextExtension],
      name: 'prod-undo-node-seed',
      nodes: NODES,
    }),
  );
  editor.update($build, {discrete: true});
  const doc = createYDoc();
  doc.clientID = 7;
  const binding = new YBinding(editor, doc, {
    captureTimeout: null,
    onStatus: null,
    schemaVersion: 1,
  });
  binding.start();
  binding.initialize();
  binding.dispose();
  return Y.encodeStateAsUpdate(doc);
}

function openY(state: Uint8Array, clientID = 1): LexicalEditor {
  const doc = createYDoc();
  doc.clientID = clientID;
  Y.applyUpdate(doc, state, 'load');
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(YCollabExtension, {
          captureTimeout: 0,
          doc,
          onYStatus: null,
          schemaVersion: 1,
        }),
      ],
      name: 'prod-undo-node',
      nodes: NODES,
      onError: e => {
        throw e;
      },
    }),
  );
  getExtensionDependencyFromEditor(
    editor,
    YCollabExtension,
  ).output.binding.initialize();
  onTestFinished(() => editor.dispose());
  return editor;
}

function adoptHistory(binding: YBinding) {
  const handle = binding.detachUndo()!;
  binding.dispose();

  const editor = createEditor({nodes: NODES});
  const next = new YBinding(editor, binding.doc, {
    onStatus: null,
    schemaVersion: 1,
    undo: {adopt: handle},
  });
  onTestFinished(next.start());
  next.initialize();
  return next;
}

function openHistory(): LexicalEditor {
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        RichTextExtension,
        configExtension(HistoryExtension, {delay: 0}),
      ],
      name: 'prod-undo-node-history',
      nodes: NODES,
      onError: e => {
        throw e;
      },
    }),
  );
  editor.update($build, {discrete: true});
  return editor;
}

/** Select the chip as a node, then type over it (the fuzzer's step). */
function selectChipAndType(editor: LexicalEditor): void {
  editor.update(() => $selectChip(0), {discrete: true});
  editor.update(
    () => {
      // What typing on a selected chip does: the chip is replaced by the
      // typed text, with the caret after it.
      const s = $getSelection();
      if ($isNodeSelection(s)) {
        const text = $createTextNode('fuzz');
        s.getNodes()[0].replace(text);
        text.select(4, 4);
      }
    },
    {discrete: true},
  );
}

const shape = (editor: LexicalEditor) =>
  editor.read(() => {
    const s = $getSelection();
    return {
      selection: $isNodeSelection(s)
        ? `node:${s
            .getNodes()
            .map(n => n.getType())
            .join(',')}`
        : $isRangeSelection(s)
          ? `range:${s.anchor.offset}-${s.focus.offset}`
          : String(s),
      text: $getRoot().getTextContent(),
    };
  });

describe('ProdUndoNodeSelection: undo of a step that started from a node selection', () => {
  test('ProdUndoNodeSelection reference: HistoryExtension does not restore it either (a caret)', () => {
    const editor = openHistory();
    selectChipAndType(editor);
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(shape(editor).selection).toMatch(/^range:/);
  });

  test('ProdUndoNodeSelection @lexical/y restores the node selection', () => {
    const editor = openY(seed());
    selectChipAndType(editor);
    const typed = shape(editor);
    expect(typed.text).toContain('fuzz');
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(shape(editor).selection).toBe('node:prod-chip');
    editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(shape(editor)).toEqual(typed);
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(shape(editor).selection).toBe('node:prod-chip');
  });

  test('a new editor adopting the history restores the selection on each undo', () => {
    const first = openY(seed());
    selectChipAndType(first);
    const {binding} = getExtensionDependencyFromEditor(
      first,
      YCollabExtension,
    ).output;
    const next = adoptHistory(binding);
    const editor = next.editor;
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(3, 3);
      },
      {discrete: true},
    );
    const typed = shape(editor);
    next.undo();
    expect(shape(editor).selection).toBe('node:prod-chip');
    next.redo();
    expect(shape(editor)).toEqual(typed);
    next.undo();
    expect(shape(editor).selection).toBe('node:prod-chip');
  });
});

function $selectChip(i: number) {
  const selection = $createNodeSelection();
  selection.add($nodesOfType(ChipNode)[i].getKey());
  $setSelection(selection);
}

function editBesideChips(start: 'chip' | 'caret', adopt = false) {
  const editor = openY(seed());
  const {binding} = getExtensionDependencyFromEditor(
    editor,
    YCollabExtension,
  ).output;
  editor.update(
    () => {
      const [before, after] = $getRoot().getAllTextNodes();
      after.insertAfter($create(ChipNode));
      if (start === 'chip') {
        $selectChip(0);
      } else {
        before.select(2, 2);
      }
    },
    {discrete: true},
  );
  const state = Y.encodeStateAsUpdate(binding.doc);
  const removeChip = (i: number) => {
    const peer = openY(state, 2);
    const {doc} = getExtensionDependencyFromEditor(peer, YCollabExtension)
      .output.binding;
    peer.update(() => $nodesOfType(ChipNode)[i].remove(), {discrete: true});
    Y.applyUpdate(binding.doc, Y.encodeStateAsUpdate(doc), 'peer');
  };
  binding.undoManager!.stopCapturing();
  editor.update(
    () => {
      const t = $getRoot().getAllTextNodes()[0];
      t.spliceText(1, 0, 'XXX');
      t.select(4, 4);
    },
    {discrete: true},
  );
  const next = adopt ? adoptHistory(binding) : binding;
  return {binding: next, editor: next.editor, removeChip};
}

test.each([false, true])(
  'redo remembers a pending node selection (adopted: %s)',
  adopted => {
    const {editor, binding} = editBesideChips('caret', adopted);
    editor.update(() => $selectChip(0), {discrete: true});
    editor.update(() => $selectChip(1));
    binding.undo();
    binding.redo();
    editor.read(() => {
      const selection = $getSelection();
      expect(
        $isNodeSelection(selection) &&
          selection.has($nodesOfType(ChipNode)[1].getKey()),
      ).toBe(true);
    });
  },
);

test('redo does not revive an object after a pending selection clear', () => {
  const {editor, binding} = editBesideChips('caret');
  editor.update(() => $selectChip(0), {discrete: true});
  editor.update(() => $setSelection(null));
  binding.undo();
  binding.redo();
  expect(editor.read(() => $isNodeSelection($getSelection()))).toBe(false);
});

test.each([
  [5, 7],
  [7, 5],
  [5, 5],
])(
  'undo maps the current range %i to %i if a peer removed the saved chip',
  (anchor, focus) => {
    const {editor, binding, removeChip} = editBesideChips('chip');
    removeChip(0);
    editor.update(() => $getRoot().getAllTextNodes()[0].select(anchor, focus), {
      discrete: true,
    });
    binding.undo();
    expect(shape(editor)).toEqual({
      selection: `range:${anchor - 3}-${focus - 3}`,
      text: 'before  after',
    });
    expect(editor.read(() => $getSelection()!.getTextContent())).toBe(
      anchor === focus ? '' : 'fo',
    );
  },
);

test.each(['direct', 'commands', 'adopted'])(
  'redo after a peer removes the selected chip (%s)',
  mode => {
    const {editor, binding, removeChip} = editBesideChips(
      'caret',
      mode === 'adopted',
    );
    editor.update(() => $selectChip(1), {discrete: true});
    if (mode === 'commands') {
      editor.dispatchCommand(UNDO_COMMAND, undefined);
    } else {
      binding.undo();
    }
    expect(shape(editor).selection).toBe('range:2-2');
    removeChip(1);
    editor.update(() => $selectChip(0), {discrete: true});
    if (mode === 'commands') {
      editor.dispatchCommand(REDO_COMMAND, undefined);
    } else {
      binding.redo();
    }
    expect(shape(editor)).toEqual({
      selection: 'null',
      text: 'bXXXefore  after',
    });
  },
);
