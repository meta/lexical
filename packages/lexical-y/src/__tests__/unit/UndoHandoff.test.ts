/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// An undo history handed from one binding to the next on the same document
// and root (YBinding#detachUndo, YBindingOptions.undo.adopt; D141): an app
// that unmounts an editor and binds a new one to the same live document (a
// tab switch) keeps its undo and redo, and what the steps read stays kept
// from garbage collection in between.

import {
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  configExtension,
  createEditor,
  defineExtension,
  type LexicalEditor,
} from 'lexical';
import {describe, expect, test, vi} from 'vitest';

import {
  createYBinding,
  createYDoc,
  LAYOUT_VERSION,
  SEED_LAYOUT,
  YBinding,
  type YBindingOptions,
  YCollabExtension,
  type YDoc,
  type YUndoHandle,
} from '../..';
import {readYState, seedYState} from '../../headless';
import {boundBindingsForTests} from '../../internal/Binding';
import {migrateYDoc, MIGRATION_ORIGIN} from '../../internal/Runner';
import {$selectIn, NODES} from '../utils/harness';
import {STAMP} from '../utils/migrateSteps';

const GC = [true, false];
const IDS = [
  [1, 2],
  [2, 1],
] as const;

type Bound = {editor: LexicalEditor; binding: YBinding};

function bind(
  doc: YDoc,
  options: Partial<YBindingOptions> = {},
  warnings: string[] = [],
): Bound {
  const editor = createEditor({
    namespace: 'undo-handoff',
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: e => warnings.push(String((e as Error).message)),
  });
  const binding = new YBinding(editor, doc, {
    captureTimeout: 2 ** 30,
    onStatus: null,
    schemaVersion: 1,
    selfCheck: true,
    ...options,
  });
  binding.start();
  binding.initialize();
  return {binding, editor};
}

/** One edit, a step of its own. */
function step({editor, binding}: Bound, f: () => void): void {
  binding.undoManager?.stopCapturing();
  editor.update(f, {discrete: true});
  binding.undoManager?.stopCapturing();
}

/** Each paragraph's text nodes, as text with `{b}` for bold. */
function $show(): string[] {
  return $getRoot()
    .getChildren()
    .map(b =>
      $isElementNode(b)
        ? b
            .getChildren()
            .map(c =>
              $isTextNode(c)
                ? `${c.getTextContent()}${c.hasFormat('bold') ? '{b}' : ''}`
                : c.getType(),
            )
            .join('|')
        : b.getType(),
    );
}

const show = (editor: LexicalEditor): string[] =>
  editor.getEditorState().read($show);

/** Remove bold from every text node of the root's `index`th paragraph. */
function $unbold(index: number): void {
  const block = $getRoot().getChildAtIndex(index);
  if ($isElementNode(block)) {
    for (const child of block.getChildren()) {
      if ($isTextNode(child) && child.hasFormat('bold')) {
        child.toggleFormat('bold');
      }
    }
  }
}

const CONFIG = {
  extensions: [RichTextExtension],
  onWarn: null,
  schemaVersion: 1,
};

/** A state whose root holds `paras`, one paragraph each. */
function seeded(paras: string[]): Uint8Array {
  return seedYState(CONFIG, () => {
    $getRoot()
      .clear()
      .append(
        ...paras.map(t => $createParagraphNode().append($createTextNode(t))),
      );
  });
}

/** What a fresh reader of the document shows. */
function stored(doc: YDoc): string[] {
  return readYState(Y.encodeStateAsUpdate(doc), CONFIG, $show);
}

/** Live format items of the document that are kept from garbage collection. */
function keptFormats(doc: YDoc): number {
  let n = 0;
  for (const structs of doc.store.clients.values()) {
    for (const s of structs) {
      if (
        s instanceof Y.Item &&
        !s.deleted &&
        s.content instanceof Y.ContentFormat &&
        s.keep
      ) {
        n++;
      }
    }
  }
  return n;
}

/** Two clients of one seeded state, and a sync of both ways. */
function pair(
  state: Uint8Array,
  ids: readonly [number, number],
  gc: boolean,
): {docA: YDoc; docB: YDoc; sync: () => void} {
  const docA = createYDoc(state, {gc});
  const docB = createYDoc(state, {gc});
  docA.clientID = ids[0];
  docB.clientID = ids[1];
  const sync = () => {
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA, Y.encodeStateVector(docB)));
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, Y.encodeStateVector(docA)));
  };
  return {docA, docB, sync};
}

describe('an undo history handed to the next binding on the same root', () => {
  for (const gc of GC) {
    test(`type, bold, detach, bind a new editor, adopt: undo and redo go on (gc ${gc ? 'on' : 'off'})`, () => {
      const doc = createYDoc(seeded(['one two']), {gc});
      const first = bind(doc);
      step(first, () => {
        $selectIn([0], 7);
        const text = $getRoot().getFirstDescendant();
        if ($isTextNode(text)) {
          text.setTextContent('one two three');
        }
      });
      step(first, () => {
        $selectIn([0], 4, 7).formatText('bold');
      });
      expect(show(first.editor)).toEqual(['one |two{b}| three']);
      const handle = first.binding.detachUndo()!;
      expect(handle.state).toBe('detached');
      // The old binding has no undo any more.
      expect(first.binding.undoManager).toBe(null);
      expect(first.binding.undo()).toBe(false);
      first.binding.dispose();

      const second = bind(doc, {undo: {adopt: handle}});
      expect(handle.state).toBe('adopted');
      expect(show(second.editor)).toEqual(['one |two{b}| three']);
      expect(second.binding.undoManager!.undoStack.length).toBe(2);
      // Undo restores the formatting, then the text.
      expect(second.binding.undo()).toBe(true);
      expect(show(second.editor)).toEqual(['one two three']);
      expect(second.binding.undo()).toBe(true);
      expect(show(second.editor)).toEqual(['one two']);
      expect(second.binding.undo()).toBe(false);
      // Redo brings both back.
      expect(second.binding.redo()).toBe(true);
      expect(second.binding.redo()).toBe(true);
      expect(show(second.editor)).toEqual(['one |two{b}| three']);
      expect(stored(doc)).toEqual(show(second.editor));
      // The adopter's own edits are its steps, in the same stacks.
      step(second, () => {
        $selectIn([0], 0, 3).formatText('bold');
      });
      expect(show(second.editor)).toEqual(['one{b}| |two{b}| three']);
      expect(second.binding.undo()).toBe(true);
      expect(show(second.editor)).toEqual(['one |two{b}| three']);
      second.binding.dispose();
    });
  }

  test('an edit made while no binding owns the history is not captured, and the first edit after adopting is a step of its own', () => {
    const doc = createYDoc(seeded(['one']));
    const first = bind(doc, {captureTimeout: 2 ** 30});
    step(first, () => {
      $selectIn([0], 0, 3).formatText('bold');
    });
    // Within the capture timeout: the next edit would join this step.
    const handle = first.binding.detachUndo()!;
    first.binding.dispose();
    // A binding with its own history writes meanwhile.
    const other = bind(doc);
    step(other, () => {
      $selectIn([0], 3);
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) {
        text.setTextContent('one!');
      }
    });
    other.binding.dispose();
    const second = bind(doc, {undo: {adopt: handle}});
    expect(second.binding.undoManager!.undoStack.length).toBe(1);
    second.editor.update(
      () => {
        $selectIn([0], 0, 4).formatText('italic');
      },
      {discrete: true},
    );
    expect(second.binding.undoManager!.undoStack.length).toBe(2);
    // Undoing the adopter's step leaves the bold; the next undoes it.
    second.binding.undo();
    second.binding.undo();
    expect(show(second.editor)).toEqual(['one!']);
    second.binding.dispose();
  });

  test('a detached history refuses to undo and captures nothing', () => {
    const doc = createYDoc(seeded(['one']));
    const first = bind(doc);
    step(first, () => {
      $selectIn([0], 0, 3).formatText('bold');
    });
    const um = first.binding.undoManager!;
    const handle = first.binding.detachUndo()!;
    // A direct call on the UndoManager an app kept writes nothing.
    expect(um.undo()).toBe(null);
    expect(show(first.editor)).toEqual(['one{b}']);
    // The binding goes on without undo.
    step(first, () => {
      $selectIn([0], 0, 3).formatText('bold');
    });
    expect(um.undoStack.length).toBe(1);
    first.binding.dispose();
    handle.dispose();
  });

  test('a detached history captures nothing an origin the app added writes either, and its redo goes on', () => {
    const doc = createYDoc(seeded(['one']));
    const first = bind(doc);
    step(first, () => {
      $selectIn([0], 0, 3).formatText('bold');
    });
    expect(first.binding.undo()).toBe(true);
    const um = first.binding.undoManager!;
    expect(um.redoStack.length).toBe(1);
    // Another editor of the app's on the same document, whose writes the
    // app asked the UndoManager to track.
    const other = bind(doc, {captureTimeout: null});
    um.addTrackedOrigin(other.binding);
    const handle = first.binding.detachUndo()!;
    first.binding.dispose();
    step(other, () => {
      $selectIn([0], 0, 3).formatText('italic');
    });
    expect([um.undoStack.length, um.redoStack.length]).toEqual([0, 1]);
    const second = bind(doc, {undo: {adopt: handle}});
    expect(second.binding.redo()).toBe(true);
    expect(stored(doc)).toEqual(show(second.editor));
    second.binding.dispose();
    other.binding.dispose();
  });

  for (const gc of GC) {
    for (const ids of IDS) {
      // #9623's repro with the history handed off between the format and
      // the collaborator's removal: the removal's transaction collects what
      // nothing keeps. The undo then reads its own format items.
      test(`garbage collected between detach and adopt: the detached history keeps its format items, and the undo converges without spreading the bold (gc ${gc ? 'on' : 'off'}, ids ${ids})`, () => {
        const PARAS = ['zero zero', 'one one', 'two two two', 'three three'];
        const {docA, docB, sync} = pair(seeded(PARAS), ids, gc);
        const A = bind(docA);
        let B = bind(docB);
        step(B, () => {
          $selectIn([2], 0, 5).formatText('bold');
        });
        sync();
        expect(show(A.editor)[2]).toBe('two t{b}|wo two');
        const handle = B.binding.detachUndo()!;
        B.binding.dispose();
        expect(keptFormats(docB)).toBeGreaterThan(0);
        // A removes the bold; B's document applies the delete while no
        // binding owns its history.
        step(A, () => $unbold(2));
        expect(show(A.editor)[2]).toBe('two two two');
        sync();
        B = bind(docB, {undo: {adopt: handle}});
        expect(show(B.editor)[2]).toBe('two two two');
        B.binding.undo();
        sync();
        A.binding.undoManager!.stopCapturing();
        expect(A.binding.undo()).toBe(true);
        sync();
        const a = show(A.editor);
        expect(show(B.editor)).toEqual(a);
        expect(stored(docA)).toEqual(a);
        expect(stored(docB)).toEqual(a);
        // The bold is on "two t" or nowhere; never on text nobody bolded.
        expect(a.slice(0, 2)).toEqual(PARAS.slice(0, 2));
        expect(a.slice(3)).toEqual(PARAS.slice(3));
        expect(['two two two', 'two t{b}|wo two']).toContain(a[2]);
        A.binding.dispose();
        B.binding.dispose();
      });
    }
  }

  test('the same session without a handoff ends the same (control)', () => {
    const PARAS = ['zero zero', 'one one', 'two two two', 'three three'];
    const state = seeded(PARAS);
    const session = (handoff: boolean) => {
      const {docA, docB, sync} = pair(state, [1, 2], true);
      const A = bind(docA);
      let B = bind(docB);
      step(B, () => {
        $selectIn([2], 0, 5).formatText('bold');
      });
      sync();
      let handle: YUndoHandle | null = null;
      if (handoff) {
        handle = B.binding.detachUndo();
        B.binding.dispose();
      }
      step(A, () => $unbold(2));
      sync();
      if (handle !== null) {
        B = bind(docB, {undo: {adopt: handle}});
      }
      B.binding.undo();
      sync();
      A.binding.undo();
      sync();
      const shown = [show(A.editor), show(B.editor)];
      A.binding.dispose();
      B.binding.dispose();
      return shown;
    };
    expect(session(true)).toEqual(session(false));
  });
});

describe('the selection an undo or redo puts back, across a handoff', () => {
  // A redo puts back the selection from when its step was undone (y.md;
  // UndoSelection.test.ts). The step an undo pushes takes that selection
  // while the undo's transaction is read, so it must not depend on which
  // binding's listeners Yjs calls first: on an adopted history the
  // UndoManager was made, and its capture registered, by an earlier binding.
  const $offsets = () => {
    const s = $getSelection();
    return $isRangeSelection(s)
      ? `${s.anchor.offset}-${s.focus.offset}`
      : String(s);
  };
  function session(handoff: boolean, discrete: boolean): string[] {
    const doc = createYDoc(seeded(['abc def']));
    let c = bind(doc);
    // A Backspace at 4.
    step(c, () => {
      $selectIn([0], 4);
    });
    step(c, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) {
        text.spliceText(3, 1, '', true);
      }
    });
    if (handoff) {
      const handle = c.binding.detachUndo()!;
      c.binding.dispose();
      c = bind(doc, {undo: {adopt: handle}});
    }
    // The caret the Backspace left, which a new editor has only once it is
    // put there (as a click puts it).
    c.editor.update(() => void $selectIn([0], 3), discrete ? {discrete} : {});
    const seen: string[] = [];
    const note = () =>
      seen.push(c.editor.read(() => `${show(c.editor)[0]} ${$offsets()}`));
    c.binding.undo();
    note();
    // Discrete, or pending when the redo runs: the redo commits it first.
    c.editor.update(() => void $selectIn([0], 7), discrete ? {discrete} : {});
    c.binding.redo();
    note();
    c.binding.undo();
    note();
    c.binding.redo();
    note();
    c.binding.dispose();
    return seen;
  }

  for (const discrete of [true, false]) {
    test(`is the one it would be with one editor throughout (selection updates ${discrete ? 'discrete' : 'pending'})`, () => {
      const control = session(false, discrete);
      expect(control.slice(0, 2)).toEqual(['abc def 4-4', 'abcdef 3-3']);
      expect(session(true, discrete)).toEqual(control);
    });
  }
});

describe('the handle', () => {
  function detached(): {doc: YDoc; handle: YUndoHandle} {
    const doc = createYDoc(seeded(['one']));
    const first = bind(doc);
    step(first, () => {
      $selectIn([0], 0, 3).formatText('bold');
    });
    const handle = first.binding.detachUndo()!;
    first.binding.dispose();
    return {doc, handle};
  }

  test('is adopted once: a second adoption throws', () => {
    const {doc, handle} = detached();
    const second = bind(doc, {undo: {adopt: handle}});
    expect(() => bind(doc, {undo: {adopt: handle}})).toThrow(/adopted already/);
    // Disposing an adopted handle leaves the adopter's history alone.
    handle.dispose();
    expect(handle.state).toBe('adopted');
    expect(second.binding.undo()).toBe(true);
    expect(show(second.editor)).toEqual(['one']);
    second.binding.dispose();
  });

  test('a disposed handle, another root or document, and undo off are refused', () => {
    const {doc, handle} = detached();
    expect(() =>
      bind(doc, {root: doc.get('other'), undo: {adopt: handle}}),
    ).toThrow(/same document and root/);
    expect(() =>
      bind(createYDoc(seeded(['one'])), {undo: {adopt: handle}}),
    ).toThrow(/same document and root/);
    expect(() =>
      bind(doc, {captureTimeout: null, undo: {adopt: handle}}),
    ).toThrow(/needs undo on/);
    // None of those took it, and none stays registered on the root.
    expect(handle.state).toBe('detached');
    expect(boundBindingsForTests(doc, doc.get('lexical-y'))).toBe(0);
    expect(boundBindingsForTests(doc, doc.get('other'))).toBe(0);
    handle.dispose();
    expect(handle.state).toBe('disposed');
    expect(() => bind(doc, {undo: {adopt: handle}})).toThrow(
      /disposed already/,
    );
    expect(() =>
      bind(doc, {undo: {adopt: {} as unknown as YUndoHandle}}),
    ).toThrow(/takes a handle/);
    expect(boundBindingsForTests(doc, doc.get('lexical-y'))).toBe(0);
  });

  // D102 while detached: a migration replaced items the stacks name.
  test('a migration epoch while it is detached clears its stacks and releases what it keeps', () => {
    const {doc, handle} = detached();
    expect(keptFormats(doc)).toBeGreaterThan(0);
    // A migration's epoch, written while no binding runs: a step to the next
    // layout, or the record such a step writes while the seed is already at
    // the newest layout (MigrateCore.test.ts does the same).
    if (SEED_LAYOUT < LAYOUT_VERSION) {
      migrateYDoc(doc, [STAMP], {to: SEED_LAYOUT + 1});
    } else {
      doc.transact(() => {
        doc.get('lexical-y').setAttr('lexical-y-epoch', {
          client: 9,
          clock: 0,
          layout: SEED_LAYOUT,
          revision: 1,
          step: `lexical-y/layout/${SEED_LAYOUT - 1}to${SEED_LAYOUT}`,
          v: 1,
        } as never);
      }, MIGRATION_ORIGIN);
    }
    expect(keptFormats(doc)).toBe(0);
    const second = bind(doc, {undo: {adopt: handle}});
    const um = second.binding.undoManager!;
    expect([um.undoStack.length, um.redoStack.length]).toEqual([0, 0]);
    expect(second.binding.undo()).toBe(false);
    expect(second.binding.status).toBe('active');
    second.binding.dispose();
  });

  test('disposing it releases what it keeps', () => {
    const {doc, handle} = detached();
    // The bold's format items stay kept across the gap.
    expect(keptFormats(doc)).toBeGreaterThan(0);
    handle.dispose();
    expect(keptFormats(doc)).toBe(0);
    // A second dispose does nothing.
    handle.dispose();
    expect(handle.state).toBe('disposed');
  });

  test('an adopted history is released when its adopter is disposed', () => {
    const {doc, handle} = detached();
    const second = bind(doc, {undo: {adopt: handle}});
    expect(keptFormats(doc)).toBeGreaterThan(0);
    second.binding.dispose();
    expect(keptFormats(doc)).toBe(0);
  });

  test('a binding that adopted but never started releases it on dispose', () => {
    const {doc, handle} = detached();
    const editor = createEditor({
      nodes: NODES,
      onError: e => {
        throw e;
      },
    });
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
      undo: {adopt: handle},
    });
    expect(keptFormats(doc)).toBeGreaterThan(0);
    binding.dispose();
    expect(keptFormats(doc)).toBe(0);
  });

  test('destroying the document releases a detached history', () => {
    const {doc, handle} = detached();
    expect(keptFormats(doc)).toBeGreaterThan(0);
    doc.destroy();
    expect(keptFormats(doc)).toBe(0);
    expect(handle.state).toBe('disposed');
  });

  test('a binding without undo, or not started, has none to detach', () => {
    const doc = createYDoc(seeded(['one']));
    const off = bind(doc, {captureTimeout: null});
    expect(off.binding.detachUndo()).toBe(null);
    off.binding.dispose();
    const editor = createEditor({
      nodes: NODES,
      onError: e => {
        throw e;
      },
    });
    const notStarted = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
    });
    expect(notStarted.detachUndo()).toBe(null);
  });
});

describe('YCollabExtension', () => {
  test('stops reporting history to its editor once that editor is disposed', () => {
    const doc = createYDoc(seeded(['one']));
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(YCollabExtension, {
            doc,
            onYStatus: null,
            schemaVersion: 1,
            synced: true,
          }),
        ],
        name: 'undo-handoff-extension',
        onError: e => {
          throw e;
        },
      }),
    );
    const {binding} = getExtensionDependencyFromEditor(
      editor,
      YCollabExtension,
    ).output;
    let reports = 0;
    editor.registerCommand(
      CAN_UNDO_COMMAND,
      () => {
        reports++;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    editor.update(
      () => {
        $selectIn([0], 0, 3).formatText('bold');
      },
      {discrete: true},
    );
    expect(reports).toBeGreaterThan(0);
    const handle = binding.detachUndo()!;
    editor.dispose();
    const before = reports;
    const second = bind(doc, {undo: {adopt: handle}});
    expect(second.binding.undo()).toBe(true);
    expect(show(second.editor)).toEqual(['one']);
    expect(reports).toBe(before);
    second.binding.dispose();
  });
  test("tells its editor it has nothing to undo once detached, and reports none of the adopter's steps to it", () => {
    const doc = createYDoc(seeded(['one']));
    const editor = buildEditorFromExtensions(
      defineExtension({
        dependencies: [
          RichTextExtension,
          configExtension(YCollabExtension, {
            doc,
            onYStatus: null,
            schemaVersion: 1,
            synced: true,
          }),
        ],
        name: 'undo-handoff-can-undo',
        onError: e => {
          throw e;
        },
      }),
    );
    const {binding} = getExtensionDependencyFromEditor(
      editor,
      YCollabExtension,
    ).output;
    let canUndo: boolean | null = null;
    let canRedo: boolean | null = null;
    editor.registerCommand(
      CAN_UNDO_COMMAND,
      payload => {
        canUndo = payload;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    editor.registerCommand(
      CAN_REDO_COMMAND,
      payload => {
        canRedo = payload;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    editor.update(
      () => {
        $selectIn([0], 0, 3).formatText('bold');
      },
      {discrete: true},
    );
    expect(binding.undo()).toBe(true);
    expect(binding.redo()).toBe(true);
    expect(binding.undo()).toBe(true);
    expect([canUndo, canRedo]).toEqual([false, true]);
    expect(binding.redo()).toBe(true);
    expect([canUndo, canRedo]).toEqual([true, false]);
    expect(binding.undo()).toBe(true);
    const handle = binding.detachUndo()!;
    expect([canUndo, canRedo]).toEqual([false, false]);
    // The editor stays mounted while the adopter undoes and edits.
    const second = bind(doc, {undo: {adopt: handle}});
    expect(second.binding.redo()).toBe(true);
    expect(second.binding.undo()).toBe(true);
    step(second, () => {
      $selectIn([0], 0, 3).formatText('italic');
    });
    expect([canUndo, canRedo]).toEqual([false, false]);
    second.binding.dispose();
    editor.dispose();
  });

  test('a createYBinding binding hands its history off too: its editor and its history view stop following it', () => {
    const doc = createYDoc(seeded(['one']));
    const editor = createEditor({
      namespace: 'undo-handoff-collab',
      nodes: NODES,
      onError: e => {
        throw e;
      },
    });
    const collab = createYBinding(editor, {
      doc,
      history: {captureTimeout: 0},
      onStatus: () => {},
      schemaVersion: 1,
      synced: true,
    });
    let canUndo: boolean | null = null;
    editor.registerCommand(
      CAN_UNDO_COMMAND,
      payload => {
        canUndo = payload;
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    const history = collab.history!;
    let notified = 0;
    // What a subscriber reads when told (as useSyncExternalStore does).
    const seen: unknown[] = [];
    history.subscribe(() => {
      notified++;
      seen.push([history.canUndo, collab.history === null]);
    });
    editor.update(() => void $selectIn([0], 0, 3).formatText('bold'), {
      discrete: true,
    });
    expect([canUndo, history.canUndo]).toEqual([true, true]);
    seen.length = 0;
    notified = 0;
    const handle = collab.binding.detachUndo()!;
    expect(canUndo).toBe(false);
    expect(collab.history).toBe(null);
    // Its subscribers hear that canUndo changed, and read the new state.
    expect([history.canUndo, notified, seen]).toEqual([
      false,
      1,
      [[false, true]],
    ]);
    const second = bind(doc, {undo: {adopt: handle}});
    notified = 0;
    step(second, () => {
      $selectIn([0], 0, 3).formatText('italic');
    });
    expect(second.binding.undoManager!.undoStack.length).toBe(2);
    // The view kept from before the handoff reads, clears and undoes
    // nothing of the adopter's.
    expect([canUndo, history.canUndo, notified]).toEqual([false, false, 0]);
    history.clear();
    expect(history.undo()).toBe(false);
    expect(second.binding.undoManager!.undoStack.length).toBe(2);
    second.binding.dispose();
    collab.dispose();
  });

  test("a createYBinding binding's history view tells its subscribers when the binding stops", () => {
    const doc = createYDoc(seeded(['one']));
    const editor = createEditor({
      namespace: 'undo-handoff-collab-dispose',
      nodes: NODES,
      onError: e => {
        throw e;
      },
    });
    const collab = createYBinding(editor, {
      doc,
      history: {captureTimeout: 0},
      onStatus: () => {},
      schemaVersion: 1,
      synced: true,
    });
    const history = collab.history!;
    let notified = 0;
    const seen: unknown[] = [];
    history.subscribe(() => {
      notified++;
      seen.push([history.canUndo, collab.history === null]);
    });
    editor.update(() => void $selectIn([0], 0, 3).formatText('bold'), {
      discrete: true,
    });
    expect(history.canUndo).toBe(true);
    notified = 0;
    seen.length = 0;
    // A subscriber that throws stops neither the others nor the dispose:
    // its error is rethrown in a microtask.
    history.subscribe(() => {
      throw new Error('subscriber');
    });
    const later: (() => void)[] = [];
    const microtask = vi
      .spyOn(globalThis, 'queueMicrotask')
      .mockImplementation(fn => later.push(fn));
    try {
      collab.dispose();
    } finally {
      microtask.mockRestore();
    }
    expect([history.canUndo, notified, seen, collab.history]).toEqual([
      false,
      1,
      [[false, true]],
      null,
    ]);
    expect(later.length).toBe(1);
    expect(() => later[0]()).toThrow('subscriber');
  });

  test("a createYBinding binding's history view tells its subscribers when the document is destroyed first", () => {
    const doc = createYDoc(seeded(['one']));
    const editor = createEditor({
      namespace: 'undo-handoff-collab-destroy',
      nodes: NODES,
      onError: e => {
        throw e;
      },
    });
    const collab = createYBinding(editor, {
      doc,
      history: {captureTimeout: 0},
      onStatus: () => {},
      schemaVersion: 1,
      synced: true,
    });
    const history = collab.history!;
    let notified = 0;
    const seen: unknown[] = [];
    history.subscribe(() => {
      notified++;
      seen.push([history.canUndo, collab.history === null]);
    });
    editor.update(() => void $selectIn([0], 0, 3).formatText('bold'), {
      discrete: true,
    });
    expect(history.canUndo).toBe(true);
    notified = 0;
    seen.length = 0;
    doc.destroy();
    collab.dispose();
    expect([history.canUndo, notified, seen, collab.history]).toEqual([
      false,
      1,
      [[false, true]],
      null,
    ]);
  });
});
