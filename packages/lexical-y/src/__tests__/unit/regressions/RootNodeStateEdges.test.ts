/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) on the paths an independent check of the change
// enumerated. Three found defects in its first version:
// - an edit of a set-valued state deleted another client's scalar key whose
//   name starts like one of the set's member entries (`<set>\u001f…` set to
//   a value other than `true`), which is not a member (D10);
// - a write the binding recovered from (rewritten whole after a failure)
//   left the root's NodeState out;
// - a value stored in another form (an array with a hole) or not at all (a
//   value that is not plain JSON) while read only was not read back: the
//   read-back compared the editor's value as it would be stored.
// The automated review found a fourth: a first read of a value of another
// type, in an update that sets another root key, was taken for a removal.
// The other cells pin paths that held: held compositions, a whole editor
// state set, nested roots, a read-only remote read's app edit, unusual
// keys and members, structured values with a parse of their own, plain JSON
// values with per-sender delivery, root transforms, and the offline layer's
// report (blocks only, a limit: see y.md, Limits of the offline layer).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setCompositionKey,
  $setSelection,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createEditor,
  createState,
  RootNode,
  stringValue,
  TextNode,
} from 'lexical';
import {describe, expect, test, vi} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {
  describeUnsyncedEdits,
  editYState,
  readYState,
  seedYState,
} from '../../../headless';
import {Writer} from '../../../internal/Write';
import {NODES, setup} from '../../utils/harness';

const GCS = [false, true] as const;
const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const anyValue = createState('edge_value', {
  parse: (v: unknown) => v ?? null,
});
const tags = createState('edge_tags', {parse: arraySetValue(stringValue())});
const title = createState('edge_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const $value = () => $getState($getRoot(), anyValue);
const $title = () => $getState($getRoot(), title);
const fresh = <T>(doc: Y.Doc, read: () => T): T =>
  readYState(Y.encodeStateAsUpdate(doc), config, read);
const setReadOnly = (binding: YBinding) =>
  (binding as unknown as {setStatus(s: string): void}).setStatus('readonly');

describe('root NodeState: a set edit keeps a scalar named like a member', () => {
  for (const gc of GCS) {
    test(`written by another client's editor, gc ${gc}`, async () => {
      const scalar = createState('edge_tags\u001fopaque', {
        parse: (v: unknown) => (typeof v === 'number' ? v : 0),
      });
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), tags, ['base']);
        },
        {gc},
      );
      t.b.update(() => $setState($getRoot(), scalar, 42));
      await t.sync();
      t.a.update(() => {
        $setState($getRoot(), tags, v => [...v, 'added']);
        $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
      });
      await t.sync();
      // A key with U+001F in it is stored under an escaped name, apart
      // from the set's member entries (see rootStateName).
      expect(
        t.a.doc
          .get('lexical-y')
          .getAttr('s:\u001e' + JSON.stringify('edge_tags\u001fopaque')),
      ).toBe(42);
      expect(t.b.read(() => $getState($getRoot(), scalar))).toBe(42);
      expect(fresh(t.a.doc, () => [...$getState($getRoot(), tags)])).toEqual([
        'added',
        'base',
      ]);
    });

    test(`written raw, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), tags, ['base']);
        },
        {gc},
      );
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 501;
      const sv = Y.encodeStateVector(other);
      other.transact(() =>
        other.get('lexical-y').setAttr('s:edge_tags\u001fopaque', 42 as never),
      );
      Y.applyUpdate(t.a.doc, Y.encodeStateAsUpdate(other, sv), 'remote');
      await t.sync();
      t.a.update(() => $setState($getRoot(), tags, v => [...v, 'added']));
      await t.sync();
      expect(t.a.doc.get('lexical-y').getAttr('s:edge_tags\u001fopaque')).toBe(
        42,
      );
    });
  }
});

// A value of another type under a key this editor parses, read for the
// first time in an update that also sets another root key: the parse gives
// the default, which NodeState#toJSON leaves out, and the first version of
// the change took that for a removal and deleted the stored value.
describe('root NodeState: a first read of a value of another type is no change', () => {
  for (const gc of GCS) {
    for (const order of ['set, then read', 'read, then set'] as const) {
      test(`${order}, gc ${gc}`, async () => {
        const t = await setup($one, {gc});
        const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {
          gc: false,
        });
        other.clientID = 503;
        const sv = Y.encodeStateVector(other);
        other.transact(() =>
          other.get('lexical-y').setAttr('s:edge_title', 42 as never),
        );
        for (const peer of t.peers) {
          Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(other, sv), 'remote');
        }
        await t.sync();
        t.a.update(() => {
          if (order === 'read, then set') {
            $title();
          }
          $setState($getRoot(), anyValue, 'set');
          if (order === 'set, then read') {
            $title();
          }
        });
        await t.sync();
        expect(t.a.doc.get('lexical-y').getAttr('s:edge_title')).toBe(42);
        expect(t.b.doc.get('lexical-y').getAttr('s:edge_title')).toBe(42);
        expect(t.a.read($title)).toBe('');
        expect(fresh(t.a.doc, $value)).toBe('set');
      });
    }
  }
});

describe('root NodeState: a recovered write stores it', () => {
  for (const gc of GCS) {
    test(`gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const spy = vi
        .spyOn(Writer.prototype, '$run')
        .mockImplementationOnce(() => {
          throw new Error('edge: write fault');
        });
      try {
        t.a.update(() => {
          $setState($getRoot(), title, 'changed');
          $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
        });
      } finally {
        spy.mockRestore();
      }
      await t.sync();
      expect(t.a.warnings.some(w => w.includes('edge: write fault'))).toBe(
        true,
      );
      expect(t.a.read($title)).toBe('changed');
      expect(t.b.read($title)).toBe('changed');
      expect(fresh(t.a.doc, $title)).toBe('changed');
    });
  }
});

describe('root NodeState: values stored in another form, or not at all', () => {
  for (const gc of GCS) {
    for (const [name, value] of [
      ['an array hole', new Array(1)],
      ['an undefined array entry', [undefined]],
    ] as const) {
      test(`${name}: the author shows what is stored, gc ${gc}`, async () => {
        const t = await setup($one, {gc});
        t.a.update(() => $setState($getRoot(), anyValue, value));
        await t.sync();
        expect(t.a.read($value)).toEqual([null]);
        expect(t.a.read($value)).toEqual(fresh(t.a.doc, $value));
        expect(t.b.read($value)).toEqual([null]);
      });
    }

    // As NodeState on any node (UNSYNCED_VALUE_WARNING): not stored, and
    // kept by the editor that set it. Control: a block's NodeState set to
    // Infinity shows the same on main and here (author Infinity, peer and
    // fresh reader null).
    test(`not plain JSON: not stored, reported, kept by its author, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), anyValue, Infinity));
      await t.sync();
      expect(t.a.read($value)).toBe(Infinity);
      expect(t.b.read($value)).toBe(null);
      expect(fresh(t.a.doc, $value)).toBe(null);
      expect(t.a.doc.get('lexical-y').getAttr('s:edge_value')).toBeUndefined();
    });

    test(`not plain JSON while read only: read back, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      setReadOnly(t.a.binding);
      t.a.update(() => $setState($getRoot(), anyValue, Infinity));
      await t.sync();
      expect(t.a.read($value)).toBe(null);
    });

    test(`a stored value that is not plain JSON stays as stored, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 502;
      const sv = Y.encodeStateVector(other);
      other.transact(() =>
        other.get('lexical-y').setAttr('s:edge_value', Infinity as never),
      );
      Y.applyUpdate(t.a.doc, Y.encodeStateAsUpdate(other, sv), 'remote');
      await t.sync();
      t.a.update(() => {
        $setState($getRoot(), title, 'other');
        $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
      });
      await t.sync();
      expect(t.a.doc.get('lexical-y').getAttr('s:edge_value')).toBe(Infinity);
    });

    test(`plain JSON values, per-sender delivery, undo and redo, gc ${gc}`, async () => {
      const t = await setup($one, {delivery: 'sender', gc, ids: [1, 2, 3]});
      for (const value of [
        false,
        true,
        0,
        -1,
        'x',
        [],
        [1, 'x', null],
        {},
        {a: {c: false}, b: [1, 2]},
      ]) {
        t.offline();
        t.a.update(() => $setState($getRoot(), anyValue, value));
        t.b.update(() => $setState($getRoot(), title, 'from b'));
        await t.sync();
        for (const p of t.peers) {
          expect(p.read($value)).toEqual(value);
          expect(fresh(p.doc, $value)).toEqual(value);
        }
        t.a.undo();
        await t.sync();
        t.a.binding.redo();
        await t.sync();
        expect(t.a.read($value)).toEqual(value);
      }
    });
  }
});

describe('root NodeState: other paths', () => {
  for (const gc of GCS) {
    test(`a held composition keeps it, and one undo step, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => {
        const n = $getRoot().getAllTextNodes()[0];
        n.select(1, 1);
        $setCompositionKey(n.getKey());
      });
      await t.sync();
      t.b.update(() => {
        $getRoot().getAllTextNodes()[0].spliceText(1, 0, 'R');
        $setState($getRoot(), title, 'remote');
        $setSelection(null);
      });
      await t.sync();
      expect(t.a.read(() => $getRoot().getTextContent())).toBe('one');
      expect(t.a.read($title)).toBe('remote');
      t.a.update(() => {
        $setCompositionKey(null);
        $setState($getRoot(), title, 'local');
        $setSelection(null);
      });
      await t.sync();
      expect(t.a.read($title)).toBe('local');
      expect(t.b.read($title)).toBe('local');
      t.a.undo();
      await t.sync();
      expect(t.a.read($title)).toBe('remote');
      expect(fresh(t.a.doc, $title)).toBe('remote');
    });

    test(`an editor state set whole writes it, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), title, 'base');
        },
        {gc},
      );
      const saved = t.a.editor.getEditorState();
      t.a.update(() => $setState($getRoot(), title, 'later'));
      await t.sync();
      t.a.editor.setEditorState(saved);
      await t.sync();
      expect(t.b.read($title)).toBe('base');
      expect(fresh(t.a.doc, $title)).toBe('base');
    });

    test(`a root transform that sets it on registration, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const before = Y.encodeStateVector(t.a.doc);
      const dispose = t.a.editor.registerNodeTransform(RootNode, () => {
        if ($getState($getRoot(), title) !== 'registration') {
          $setState($getRoot(), title, 'registration');
        }
      });
      await t.sync();
      dispose();
      // Running a newly registered transform over the document is no
      // one's edit: nothing is written, and the editor shows what is
      // stored (as for any node).
      expect(Y.encodeStateVector(t.a.doc)).toEqual(before);
      expect(t.a.read($title)).toBe('');
    });
  }

  test('two roots in one document keep their own', () => {
    const doc = createYDoc();
    const editors = ['main', 'caption'].map(name => {
      const editor = createEditor({
        namespace: name,
        nodes: NODES,
        onError: e => {
          throw e;
        },
        onWarn: () => {},
      });
      const binding = new YBinding(editor, doc, {
        onStatus: null,
        root: doc.get(name),
        schemaVersion: 1,
      });
      binding.start();
      editor.update(
        () => {
          $one();
          $setState($getRoot(), title, name);
        },
        {discrete: true},
      );
      binding.initialize();
      return {binding, editor};
    });
    expect(doc.get('main').getAttr('s:edge_title')).toBe('main');
    expect(doc.get('caption').getAttr('s:edge_title')).toBe('caption');
    expect(doc.get('lexical-y').getAttrs()).toEqual({});
    editors[0].editor.update(() => $setState($getRoot(), title, 'changed'), {
      discrete: true,
    });
    expect(doc.get('main').getAttr('s:edge_title')).toBe('changed');
    editors[0].binding.undo();
    expect(doc.get('main').getAttr('s:edge_title')).toBe('main');
    expect(editors[1].editor.read($title)).toBe('caption');
    editors.forEach(({binding}) => binding.dispose());
  });

  test("a read-only binding's app edit in a remote read is read back", async () => {
    const hooks = new WeakMap<object, () => void>();
    class Hook extends TextNode {
      $config() {
        return this.config('edge_root_hook', {extends: TextNode});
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
    const t = await setup(
      () =>
        $getRoot().append(
          $createParagraphNode().append(new Hook('one')),
          $createParagraphNode().append($createTextNode('other')),
        ),
      {nodes: [...NODES, Hook]},
    );
    t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
    await t.sync();
    setReadOnly(t.a.binding);
    hooks.set(t.a.editor, () => $setState($getRoot(), title, 'callback'));
    t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
    await t.sync();
    expect(hooks.has(t.a.editor)).toBe(false);
    expect(t.a.read($title)).toBe('');
    expect(t.a.doc.get('lexical-y').getAttr('s:edge_title')).toBeUndefined();
  });

  test('unusual keys and members round trip', async () => {
    const t = await setup($one);
    const keys = ['', 'a:b', 'unicode😀', 'a\u001fb', 'lexical-y-epoch', '$'];
    const states = keys.map(key =>
      createState(key, {
        parse: (v: unknown) => (typeof v === 'string' ? v : ''),
      }),
    );
    const escaped = createState('edge_escape_tags', {
      parse: arraySetValue(stringValue()),
    });
    const members = ['', 'a\u001fb', 'a\u0000b', 'a\\b', 'é', '😀'];
    t.a.update(() => {
      states.forEach((cfg, i) => $setState($getRoot(), cfg, `v${i}`));
      $setState($getRoot(), escaped, members);
    });
    await t.sync();
    const read = () => ({
      tags: $getState($getRoot(), escaped),
      values: states.map(cfg => $getState($getRoot(), cfg)),
    });
    expect(t.a.read(read)).toEqual(t.b.read(read));
    expect(fresh(t.a.doc, read)).toEqual(t.a.read(read));
    // The binding's own records are untouched by a key named like one.
    expect(t.a.doc.get('lexical-y').getAttr('lexical-y-epoch')).toBeUndefined();
  });

  test('a value with a parse and unparse of its own round trips', async () => {
    const date = createState('edge_date', {
      isEqual: (a: Date, b: Date) => +a === +b,
      parse: (v: unknown) => new Date(typeof v === 'string' ? v : 0),
      unparse: (v: Date) => v.toISOString(),
    });
    const t = await setup($one);
    t.a.update(() =>
      $setState($getRoot(), date, new Date('2026-12-10T12:00:00Z')),
    );
    await t.sync();
    const read = () => $getState($getRoot(), date).toISOString();
    expect(t.b.read(read)).toBe('2026-12-10T12:00:00.000Z');
    expect(fresh(t.a.doc, read)).toBe('2026-12-10T12:00:00.000Z');
  });

  // A limit (y.md, Limits of the offline layer): the report of edits that
  // did not sync, and its replay, compare top-level blocks; a change of
  // root NodeState alone shows as no change. Control: the same edits with a
  // block changed too report that block, so the report itself works; on
  // main, where root NodeState is not stored, the root-only edit reports
  // nothing as well (the edits' state holds no title there).
  test('the unsynced report compares blocks only (a limit)', () => {
    const base = seedYState(config, () => {
      $one();
      $setState($getRoot(), title, 'base');
    });
    const edits = editYState(
      base,
      config,
      () => $setState($getRoot(), title, 'offline title'),
      {writer: null},
    ).state;
    expect(readYState(edits, config, $title)).toBe('offline title');
    const report = describeUnsyncedEdits({
      base,
      capturedAt: 1,
      config,
      current: base,
      edits: {state: edits},
      reason: 'stale',
    });
    expect(report.blocks).toEqual([]);
    // Control: a block changed with it is reported.
    const withBlock = editYState(
      base,
      config,
      () => {
        $setState($getRoot(), title, 'offline title');
        $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
      },
      {writer: null},
    ).state;
    const control = describeUnsyncedEdits({
      base,
      capturedAt: 1,
      config,
      current: base,
      edits: {state: withBlock},
      reason: 'stale',
    });
    expect(control.blocks.map(b => b.change)).toEqual(['changed']);
  });
});
