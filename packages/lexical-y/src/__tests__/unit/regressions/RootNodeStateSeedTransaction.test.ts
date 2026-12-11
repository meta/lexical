/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from an independent review of the change:
// the seed and its root NodeState are one transaction (an update listener
// that delivers room state, a schema gate, a pending peer), values an app's
// code sets in a remote read's update (D111), and a value stored in another
// form normalized without touching another client's keys (D10).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setState,
  COLLABORATION_TAG,
  createEditor,
  createState,
  TextNode,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {createYDoc, YBinding, type YDoc} from '../../..';
import {readYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const ROOT = 'lexical-y';
const GCS = [false, true] as const;
const config = {nodes: NODES, onWarn: null, schemaVersion: 1};

const title = createState('rev_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const anyValue = createState('rev_any', {
  parse: (v: unknown) => v ?? null,
});

const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $title = () => $getState($getRoot(), title);
const $any = () => $getState($getRoot(), anyValue);
const fresh = <T>(doc: Y.Doc, read: () => T): T =>
  readYState(Y.encodeStateAsUpdate(doc), config, read);
const setReadOnly = (binding: YBinding) =>
  (binding as unknown as {setStatus(s: string): void}).setStatus('readonly');

function makeClient(doc: YDoc, init?: () => void, schemaVersion = 1) {
  const editor = createEditor({
    namespace: 'rev-blocker',
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  if (init) {
    editor.update(
      () => {
        $getRoot().clear();
        init();
      },
      {discrete: true},
    );
  }
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    schemaVersion,
    selfCheck: true,
  });
  binding.start();
  return {binding, doc, editor};
}

describe('initialize(): the seed and its root NodeState are one transaction', () => {
  test('an update listener that delivers room state during initialize() cannot make two clients write one id with different items', () => {
    const docB = createYDoc(null, {gc: false});
    docB.clientID = 10;
    const b = makeClient(docB, () => {
      $one();
      $setState($getRoot(), title, 'draft');
    });
    b.binding.initialize();
    const seeded = Y.encodeStateAsUpdate(docB);

    const docC = createYDoc(seeded, {gc: false});
    docC.clientID = 20;
    const c = makeClient(docC);
    c.editor.update(() => $setState($getRoot(), title, 'live-C'), {
      discrete: true,
    });
    const roomC = Y.encodeStateAsUpdate(docC);

    const docE = createYDoc(seeded, {gc: false});
    docE.clientID = 30;
    const e = makeClient(docE);
    e.editor.update(() => $setState($getRoot(), title, 'live-E'), {
      discrete: true,
    });
    const roomE = Y.encodeStateAsUpdate(docE);

    const docA = createYDoc(null, {gc: false});
    docA.clientID = 40;
    let deliveredA = false;
    docA.on('update', () => {
      if (!deliveredA) {
        deliveredA = true;
        Y.applyUpdate(docA, roomC, 'sync');
      }
    });
    const a = makeClient(docA, () => {
      $one();
      $setState($getRoot(), title, 'draft');
    });
    a.binding.initialize();

    const docD = createYDoc(null, {gc: false});
    docD.clientID = 50;
    let deliveredD = false;
    docD.on('update', () => {
      if (!deliveredD) {
        deliveredD = true;
        Y.applyUpdate(docD, roomE, 'sync');
      }
    });
    const d = makeClient(docD, () => {
      $one();
      $setState($getRoot(), title, 'draft');
    });
    d.binding.initialize();

    const stateA = Y.encodeStateAsUpdate(docA);
    const stateD = Y.encodeStateAsUpdate(docD);
    Y.applyUpdate(docA, stateD);
    Y.applyUpdate(docD, stateA);

    expect(fresh(docA, $title)).toBe(fresh(docD, $title));
    expect(fresh(docA, $title)).not.toBe('');

    b.binding.dispose();
    c.binding.dispose();
    e.binding.dispose();
    a.binding.dispose();
    d.binding.dispose();
  });

  // Adapted: the seed and its root NodeState are now one transaction, so a
  // gate an update listener applies lands after both (admitted together)
  // and cannot split them; the binding then goes read only.
  test('a schema gate applied by an update listener lands after the seed and its root state, together', () => {
    const docA = createYDoc(null, {gc: false});
    let gated = false;
    docA.on('update', () => {
      if (!gated) {
        gated = true;
        const peer = createYDoc(Y.encodeStateAsUpdate(docA), {gc: false});
        peer.clientID = 999;
        const sv = Y.encodeStateVector(peer);
        peer.transact(() => peer.get(ROOT).setAttr('lexical-y-schema:2', true));
        Y.applyUpdate(docA, Y.encodeStateAsUpdate(peer, sv), 'remote');
      }
    });
    const a = makeClient(
      docA,
      () => {
        $one();
        $setState($getRoot(), title, 'bypass');
      },
      1,
    );
    a.binding.initialize();
    expect(a.binding.status).toBe('readonly');
    expect(docA.get(ROOT).getAttr('lexical-y:4')).toBe(true);
    expect(docA.get(ROOT).getAttr('s:rev_title')).toBe('bypass');
    a.binding.dispose();
  });

  test('initialize() emits one update, so a pending peer becomes active with the seeded root NodeState', () => {
    const docA = createYDoc(null, {gc: false});
    const updates: Uint8Array[] = [];
    docA.on('update', (u: Uint8Array) => updates.push(new Uint8Array(u)));
    const a = makeClient(docA, () => {
      $one();
      $setState($getRoot(), title, 'Q3 plan');
    });
    a.binding.initialize();

    const docB = createYDoc(null, {gc: false});
    let titleWhenActive: string | null = null;
    const editorB = createEditor({
      namespace: 'rev-b',
      nodes: NODES,
      onError: e => {
        throw e;
      },
      onWarn: () => {},
    });
    const bindingB = new YBinding(editorB, docB, {
      onStatus: s => {
        if (s === 'active') {
          titleWhenActive = editorB.getEditorState().read($title);
        }
      },
      schemaVersion: 1,
    });
    bindingB.start();
    Y.applyUpdate(docB, updates[0], 'remote');
    expect(updates.length).toBe(1);
    expect(titleWhenActive).toBe('Q3 plan');
    a.binding.dispose();
    bindingB.dispose();
  });
});

describe('an app edit in a read (D111) to a value that is not stored as it is', () => {
  const hooks = new WeakMap<object, () => void>();
  class HookText extends TextNode {
    $config() {
      return this.config('rev_hook_text', {extends: TextNode});
    }
    selectionTransform() {
      const editor = $getEditor();
      const fn = hooks.get(editor);
      if (fn !== undefined && $hasUpdateTag(COLLABORATION_TAG)) {
        hooks.delete(editor);
        fn();
      }
    }
  }

  for (const gc of GCS) {
    test(`an array hole is written and read back as stored, gc ${gc}`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          ),
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyValue, [1, undefined, 3]);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(t.b.read($any)).toEqual([1, null, 3]);
      expect(t.a.read($any)).toEqual([1, null, 3]);
    });

    test(`while read only, a value that is not plain JSON is read back, gc ${gc}`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createParagraphNode().append(new HookText('one')),
            $createParagraphNode().append($createTextNode('other')),
          ),
        {gc, nodes: [...NODES, HookText]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      setReadOnly(t.a.binding);
      hooks.set(t.a.editor, () => {
        $setState($getRoot(), anyValue, Infinity);
      });
      t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
      await t.sync();
      expect(t.a.read($any)).toBe(null);
    });
  }
});

describe('reading back a value stored in another form leaves other keys (D10)', () => {
  for (const gc of GCS) {
    test(`an array hole on one key keeps another client's binary s:foreign_blob, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 555;
      const sv = Y.encodeStateVector(other);
      other.transact(() => {
        other.get(ROOT).setAttr('s:foreign_blob', new Uint8Array([1, 2, 3]));
      });
      const u = Y.encodeStateAsUpdate(other, sv);
      for (const peer of t.peers) {
        Y.applyUpdate(peer.doc, u, 'remote');
      }
      await t.sync();
      t.a.update(() => $setState($getRoot(), anyValue, [1, undefined, 3]));
      await t.sync();
      expect(t.a.doc.get(ROOT).getAttr('s:foreign_blob')).toEqual(
        new Uint8Array([1, 2, 3]),
      );
      expect(t.b.doc.get(ROOT).getAttr('s:foreign_blob')).toEqual(
        new Uint8Array([1, 2, 3]),
      );
    });
  }
});
