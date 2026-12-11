/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the fourth round of an independent
// review: a default omitted by core's own rule (an explicit null kept, a
// value's default never serialized), the seed's root NodeState write built
// again at admission where its client id was taken since, or the root's
// NodeState changed (a tombstone, which the new value must follow).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  createEditor,
  createState,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {seedYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const ROOT = 'lexical-y';
const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
const title = createState('review_r4_title', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $init = () => {
  $one();
  $setState($getRoot(), title, 'default title');
};
const $title = () => $getState($getRoot(), title);
function pending(doc: ReturnType<typeof createYDoc>, root?: Y.Node) {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root,
    schemaVersion: 1,
  });
  binding.start();
  editor.update($init, {discrete: true});
  return {binding, editor};
}

for (const gc of [false, true]) {
  test(`an explicit null is not the same as an absent default (gc ${gc})`, async () => {
    const nullable = createState('review_r4_nullable', {
      parse: v => (v === null ? null : undefined),
      unparse: v => v ?? null,
    });
    const t = await setup($one, {gc});
    expect(t.b.read(() => $getState($getRoot(), nullable))).toBeUndefined();
    t.a.update(() => $setState($getRoot(), nullable, null));
    await t.sync();
    expect(t.a.read(() => $getState($getRoot(), nullable))).toBeNull();
    expect(t.b.read(() => $getState($getRoot(), nullable))).toBeNull();
  });
  test(`serializing a nondefault state need not serialize its default (gc ${gc})`, async () => {
    const date = createState('review_r4_date', {
      parse: v => (typeof v === 'string' ? new Date(v) : null),
      unparse: v => v!.toISOString(),
    });
    const t = await setup($one, {gc});
    const value = new Date('2026-12-11T00:00:00Z');
    t.a.update(() => $setState($getRoot(), date, value));
    await t.sync();
    expect(t.b.read(() => $getState($getRoot(), date))).toEqual(value);
  });

  test(`admission rechecks occupied ids even if the root's attributes did not change (gc ${gc})`, () => {
    const seeded = createYDoc(seedYState(config, $init));
    const occupied = seeded.get(ROOT)._map.get('s:review_r4_title')!.id.client;
    const remote = createYDoc(null, {gc});
    remote.clientID = occupied;
    remote.get('app-info').setAttr('value', 'unrelated');
    const update = Y.encodeStateAsUpdate(remote);
    const doc = createYDoc(null, {gc});
    doc.clientID = 50;
    const a = pending(doc);
    const apply = () => {
      doc.off('beforeTransaction', apply);
      Y.applyUpdate(doc, update, 'remote');
    };
    doc.on('beforeTransaction', apply);
    a.binding.initialize();
    expect(a.binding.status).toBe('active');
    expect(doc.get('app-info').getAttr('value')).toBe('unrelated');
    expect(a.editor.getEditorState().read($title)).toBe('default title');
  });

  test(`a nested seed rebuild uses tombstones received before admission as origins (gc ${gc})`, () => {
    const doc = createYDoc(null, {gc});
    doc.clientID = 51;
    doc.get('app').setAttr('root', new Y.Node('nested'));
    const rootOf = (d: Y.Doc) => d.get('app').getAttr('root') as Y.Node;
    const remote = createYDoc(Y.encodeStateAsUpdate(doc), {gc});
    remote.clientID = Number.MAX_SAFE_INTEGER;
    const before = Y.encodeStateVector(remote);
    rootOf(remote).setAttr('s:review_r4_title', 'deleted');
    rootOf(remote).deleteAttr('s:review_r4_title');
    const update = Y.encodeStateAsUpdate(remote, before);
    const a = pending(doc, rootOf(doc));
    const apply = () => {
      doc.off('beforeTransaction', apply);
      Y.applyUpdate(doc, update, 'remote');
      expect(rootOf(doc)._map.get('s:review_r4_title')?.deleted).toBe(true);
    };
    doc.on('beforeTransaction', apply);
    a.binding.initialize();
    expect(a.binding.status).toBe('active');
    expect(rootOf(doc).getAttr('s:review_r4_title')).toBe('default title');
  });
}
