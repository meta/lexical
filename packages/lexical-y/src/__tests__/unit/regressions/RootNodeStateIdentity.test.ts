/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the second round of an independent
// review: root NodeState that arrives before its seed in nested and reused
// roots (the seed's id ignores it), a derived id another client already
// holds, an escaped key's set merging by member, a value an app's code sets
// in a remote read's update that cannot alias a stored one, and -0 (stored
// and read back as 0).

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createEditor,
  createState,
  stringValue,
  TextNode,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {readYState, seedYState} from '../../../headless';
import {NODES, setup} from '../../utils/harness';

const rootName = 'lexical-y';
const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
const json = createState('review_json', {parse: v => v ?? null});
const text = createState('review_text', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
const $json = () => $getState($getRoot(), json);
const $text = () => $getState($getRoot(), text);
const read = <T>(doc: Y.Doc, fn: () => T) =>
  readYState(Y.encodeStateAsUpdate(doc), config, fn);
const seed = () =>
  seedYState(config, () => {
    $one();
    $setState($getRoot(), text, 'initial');
  });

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
  editor.update(
    () => {
      $one();
      $setState($getRoot(), text, 'initial');
    },
    {discrete: true},
  );
  return {binding, editor};
}

function encodeClocks(clocks: ReadonlyMap<number, number>): Uint8Array {
  const out: number[] = [];
  const write = (initial: number) => {
    let n = initial;
    while (n > 127) {
      out.push((n & 127) | 128);
      n = Math.floor(n / 128);
    }
    out.push(n);
  };
  write(clocks.size);
  for (const [id, clock] of clocks) {
    write(id);
    write(clock);
  }
  return new Uint8Array(out);
}

for (const gc of [false, true]) {
  test.each([
    ['nested', false],
    ['reused', false],
    ['nested', true],
    ['reused', true],
  ] as const)(
    `metadata first must not duplicate a %s room seed, A changed it since: %s (gc ${gc})`,
    (shape, changed) => {
      const base = createYDoc(null, {gc});
      base.clientID = 65;
      const rootOf = (d: Y.Doc): Y.Node =>
        shape === 'nested'
          ? (d.get('app').getAttr('editor') as Y.Node)
          : d.get(rootName);
      if (shape === 'nested') {
        base.get('app').setAttr('editor', new Y.Node('editor-root'));
      } else {
        rootOf(base).setAttr('other', true);
        rootOf(base).deleteAttr('other');
      }
      const a = createYDoc(Y.encodeStateAsUpdate(base), {gc});
      const b = createYDoc(Y.encodeStateAsUpdate(base), {gc});
      a.clientID = 70;
      b.clientID = 71;
      const aa = pending(a, rootOf(a));
      aa.binding.initialize();
      const clocks = Y.decodeStateVector(Y.encodeStateVector(a));
      clocks.delete(rootOf(a)._map.get('s:review_text')!.id.client);
      if (changed) {
        // A changes the value since: its new item (under A's own id) and
        // the delete of the seeded one travel with the root NodeState.
        aa.editor.update(() => $setState($getRoot(), text, 'renamed'), {
          discrete: true,
        });
        clocks.delete(a.clientID);
      }
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a, encodeClocks(clocks)));
      expect(rootOf(b).getAttr('s:review_text')).toBe(
        changed ? 'renamed' : 'initial',
      );
      expect(rootOf(b).getAttr('lexical-y:4')).toBeUndefined();
      const bb = pending(b, rootOf(b));
      bb.binding.initialize();
      const fromA = Y.encodeStateAsUpdate(a);
      const fromB = Y.encodeStateAsUpdate(b);
      Y.applyUpdate(b, fromA);
      Y.applyUpdate(a, fromB);
      const $content = () => $getRoot().getTextContent();
      expect(aa.editor.getEditorState().read($content)).toBe('one');
      expect(bb.editor.getEditorState().read($content)).toBe('one');
    },
  );

  test(`a peer's unknown escaped scalar survives an unrelated write (gc ${gc})`, async () => {
    const escaped = createState('\u001e\ud800label', {
      parse: v => (typeof v === 'string' ? v : ''),
    });
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), escaped, 'badge'));
    await t.sync();
    const name = 's:\u001e' + JSON.stringify(escaped.key);
    const root = t.b.doc.get(rootName);
    const item = root._map.get(name);
    expect(root.getAttr(name)).toBe('badge');
    t.b.update(() => $setState($getRoot(), text, 'unrelated'));
    await t.sync();
    expect(root._map.get(name)).toBe(item);
    expect(read(t.b.doc, () => $getState($getRoot(), escaped))).toBe('badge');
  });
  test(`a seed cannot reuse the id of an existing unrelated shared type (gc ${gc})`, () => {
    const seeded = createYDoc(seed());
    const occupied = seeded.get(rootName)._map.get('s:review_text')!.id.client;
    const doc = createYDoc(null, {gc});
    doc.clientID = occupied;
    doc.get('app-info').setAttr('value', 'unrelated');
    doc.clientID = 123;
    const editor = createEditor({
      nodes: NODES,
      onError: e => {
        throw e;
      },
      onWarn: () => {},
    });
    const binding = new YBinding(editor, doc, {
      onStatus: null,
      schemaVersion: 1,
    });
    binding.start();
    editor.update(
      () => {
        $one();
        $setState($getRoot(), text, 'initial');
      },
      {discrete: true},
    );
    binding.initialize();
    expect(binding.status).toBe('active');
    expect(doc.get('app-info').getAttr('value')).toBe('unrelated');
    expect(read(doc, $text)).toBe('initial');
  });

  test(`a scalar -0 after 0 agrees with the serialized document (gc ${gc})`, async () => {
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), json, 0));
    await t.sync();
    t.a.update(() => $setState($getRoot(), json, -0));
    await t.sync();
    expect(Object.is(t.a.read($json), 0)).toBe(true);
    expect(Object.is(read(t.a.doc, $json), 0)).toBe(true);
    expect(Object.is(t.b.read($json), 0)).toBe(true);
  });

  test(`a local signed-zero change agrees with the serialized document (gc ${gc})`, async () => {
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), json, {n: 0}));
    await t.sync();
    t.a.update(() => $setState($getRoot(), json, {n: -0}));
    await t.sync();
    expect(t.a.read($json)).toEqual(read(t.a.doc, $json));
  });

  test(`an escaped set key still merges members independently (gc ${gc})`, async () => {
    const set = createState('\u001ereview_tags', {
      parse: arraySetValue(stringValue()),
    });
    const t = await setup($one, {gc, ids: [1, 2]});
    t.offline();
    t.a.update(() => $setState($getRoot(), set, ['a']));
    t.b.update(() => $setState($getRoot(), set, ['b']));
    await t.sync();
    expect(read(t.a.doc, () => $getState($getRoot(), set))).toEqual(['a', 'b']);
  });

  test(`a D111 sparse edit cannot alias an ordinary JSON array (gc ${gc})`, async () => {
    const hooks = new WeakMap<object, () => void>();
    class Hook extends TextNode {
      $config() {
        return this.config('review_r2_hook', {extends: TextNode});
      }
      selectionTransform() {
        const fn = hooks.get($getEditor());
        if (fn !== undefined && $hasUpdateTag(COLLABORATION_TAG)) {
          hooks.delete($getEditor());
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
      {gc, nodes: [...NODES, Hook]},
    );
    t.a.update(() => {
      $setState($getRoot(), json, ['\u0000unstored']);
      $getRoot().getAllTextNodes()[0].select(1, 1);
    });
    await t.sync();
    expect(t.a.doc.get(rootName).getAttr('s:review_json')).toEqual([
      '\u0000unstored',
    ]);
    hooks.set(t.a.editor, () => $setState($getRoot(), json, new Array(1)));
    t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
    await t.sync();
    expect(hooks.has(t.a.editor)).toBe(false);
    expect(t.a.doc.get(rootName).getAttr('s:review_json')).toEqual([null]);
    expect(t.a.read($json)).toEqual([null]);
  });
}
