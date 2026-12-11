/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from an independent review of the change:
// a scalar key named like a set member entry (stored under an escaped
// name, apart), a key named like an Object.prototype property, a lone
// surrogate in a value, values an app's code sets in a remote read's
// update (D111), canonical seed payloads (key order, -0), root NodeState
// that arrives before its seed, and the schema gate of the seed's
// transaction.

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
const value = createState('reviewValue', {
  parse: (v: unknown): unknown => v ?? null,
});
const flag = createState('reviewTags\u001fblue', {parse: v => v === true});
const text = createState('reviewText', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));
// A key that holds U+001F is stored under an escaped name (rootStateName),
// apart from every set member entry.
const escaped = (key: string) => 's:\u001e' + JSON.stringify(key);
const read = <T>(doc: Y.Doc, fn: () => T) =>
  readYState(Y.encodeStateAsUpdate(doc), config, fn);
const seed = (v: unknown) =>
  seedYState(config, () => {
    $one();
    $setState($getRoot(), value, v);
  });

for (const gc of [false, true]) {
  test(`the set encoding does not overwrite another client's exact scalar key (gc ${gc})`, async () => {
    const set = createState('reviewTags', {
      parse: arraySetValue(stringValue()),
    });
    const scalar = createState('reviewTags\u001fblue', {
      parse: v => (typeof v === 'string' ? v : ''),
    });
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), scalar, 'badge'));
    await t.sync();
    t.b.update(() => $setState($getRoot(), set, ['blue']));
    await t.sync();
    expect(t.a.doc.get(rootName).getAttr(escaped(scalar.key))).toBe('badge');
    expect(t.a.doc.get(rootName).getAttr('s:reviewTags\u001fblue')).toBe(true);
    expect(t.a.read(() => $getState($getRoot(), scalar))).toBe('badge');
    expect(t.b.read(() => [...$getState($getRoot(), set)])).toEqual(['blue']);
    expect(read(t.a.doc, () => $getState($getRoot(), scalar))).toBe('badge');
  });

  test(`the first write of a legal Object.prototype-named state round trips (gc ${gc})`, async () => {
    const state = createState('toString', {parse: Boolean});
    const t = await setup($one, {gc});
    const $read = () => $getState($getRoot(), state);
    expect(t.a.read($read)).toBe(false);
    t.a.update(() => $setState($getRoot(), state, true));
    await t.sync();
    expect(t.a.read($read)).toBe(true);
    expect(read(t.a.doc, $read)).toBe(true);
  });

  test(`an ordinary boolean key containing the member delimiter round trips (gc ${gc})`, async () => {
    const t = await setup($one, {gc});
    t.a.update(() => $setState($getRoot(), flag, true));
    await t.sync();
    expect(t.a.doc.get(rootName).getAttr(escaped(flag.key))).toBe(true);
    expect(t.a.read(() => $getState($getRoot(), flag))).toBe(true);
    expect(read(t.a.doc, () => $getState($getRoot(), flag))).toBe(true);
  });

  test(`an ordinary JSON string survives a serialized reload (gc ${gc})`, async () => {
    const t = await setup($one, {gc});
    const input = 'surrogate: \ud800';
    t.a.update(() => $setState($getRoot(), text, input));
    await t.sync();
    expect(t.a.read(() => $getState($getRoot(), text))).toBe(
      read(t.a.doc, () => $getState($getRoot(), text)),
    );
  });

  test.each([
    {
      expected: null,
      input: Infinity,
      label: 'read-only non-JSON edit is reverted',
      readonly: true,
    },
    {
      expected: [null],
      input: new Array(1),
      label: 'writable sparse array is normalized and stored',
      readonly: false,
    },
  ])(`D111 $label (gc ${gc})`, async ({readonly, input, expected}) => {
    const hooks = new WeakMap<object, () => void>();
    class Hook extends TextNode {
      $config() {
        return this.config('review_hook', {extends: TextNode});
      }
      selectionTransform() {
        const editor = $getEditor();
        const fn = hooks.get(editor);
        if (fn && $hasUpdateTag(COLLABORATION_TAG)) {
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
      {gc, nodes: [...NODES, Hook]},
    );
    t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
    await t.sync();
    if (readonly) {
      (t.a.binding as unknown as {setStatus(s: string): void}).setStatus(
        'readonly',
      );
    }
    hooks.set(t.a.editor, () => $setState($getRoot(), value, input));
    t.b.update(() => $getRoot().getAllTextNodes()[1].spliceText(5, 0, '!'));
    await t.sync();
    expect(hooks.has(t.a.editor)).toBe(false);
    expect(t.a.doc.get(rootName).getAttr('s:reviewValue')).toEqual(
      readonly ? undefined : expected,
    );
    expect(t.a.read(() => $getState($getRoot(), value))).toEqual(expected);
  });
}

test('equal seed payloads have identical bytes, including JSON object order', () => {
  const a = seed({a: 1, b: 2});
  const b = seed({a: 1, b: 2});
  expect(Y.decodeStateVector(Y.encodeStateVectorFromUpdate(a))).toEqual(
    Y.decodeStateVector(Y.encodeStateVectorFromUpdate(b)),
  );
  expect(a).toEqual(b);
});

test('a signed zero seed cannot reuse an id with a different payload', () => {
  const a = seed({number: -0});
  const b = seed({number: 0});
  expect(Y.decodeStateVector(Y.encodeStateVectorFromUpdate(a))).toEqual(
    Y.decodeStateVector(Y.encodeStateVectorFromUpdate(b)),
  );
  const first = createYDoc(a);
  const second = createYDoc(b);
  Y.applyUpdate(first, b);
  Y.applyUpdate(second, a);
  expect(first.get(rootName).getAttr('s:reviewValue')).toEqual(
    second.get(rootName).getAttr('s:reviewValue'),
  );
});

/** A state vector holding `clocks` (client -> clock). */
function encodeVector(clocks: Map<number, number>): Uint8Array {
  const parts: number[] = [];
  const writeVarUint = (n: number) => {
    while (n > 0x7f) {
      parts.push((n & 0x7f) | 0x80);
      n = Math.floor(n / 128);
    }
    parts.push(n);
  };
  writeVarUint(clocks.size);
  for (const [client, clock] of clocks) {
    writeVarUint(client);
    writeVarUint(clock);
  }
  return new Uint8Array(parts);
}

function pendingSeed(doc: ReturnType<typeof createYDoc>, initial = 'initial') {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  const binding = new YBinding(editor, doc, {onStatus: null, schemaVersion: 1});
  binding.start();
  editor.update(
    () => {
      $one();
      $setState($getRoot(), text, initial);
    },
    {discrete: true},
  );
  return binding;
}

for (const gc of [false, true]) {
  test(`metadata delivered before content cannot duplicate the content seed (gc ${gc})`, () => {
    const a = createYDoc(null, {gc});
    const b = createYDoc(null, {gc});
    a.clientID = 5;
    b.clientID = 6;
    const updates: Uint8Array[] = [];
    a.on('update', (u: Uint8Array) => updates.push(u));
    pendingSeed(a).initialize();
    // One update (the seed and its root NodeState, in one transaction);
    // a peer can still get the root NodeState's items alone (a relay that
    // splits updates by client), which is what this delivers first.
    expect(updates).toHaveLength(1);
    const content = updates[0];
    const owner = (a.get(rootName)._map.get('s:reviewText') as Y.Item).id
      .client;
    const others = new Map(Y.decodeStateVector(Y.encodeStateVector(a)));
    others.delete(owner);
    // The root NodeState's items alone: everything but the other clients'.
    const only = Y.encodeStateAsUpdate(a, encodeVector(others));
    Y.applyUpdate(b, only);
    expect(b.get(rootName).getAttr('s:reviewText')).toBe('initial');
    expect(b.get(rootName).getAttr('lexical-y:4')).toBeUndefined();
    pendingSeed(b).initialize();
    Y.applyUpdate(b, content);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    const $content = () => $getRoot().getTextContent();
    expect(read(a, $content)).toBe('one');
    expect(read(b, $content)).toBe('one');
  });

  test(`initialize writes no root state when the schema gate changes before its transaction (gc ${gc})`, () => {
    const doc = createYDoc(null, {gc});
    const root = doc.get(rootName);
    const binding = pendingSeed(doc);
    let raised = false;
    const raise = () => {
      if (!raised) {
        raised = true;
        doc.off('beforeTransaction', raise);
        root.setAttr('lexical-y-schema:2', true);
      }
    };
    doc.on('beforeTransaction', raise);
    binding.initialize();
    expect(raised).toBe(true);
    // Not seeded: the root is no longer pristine (it holds a schema record
    // and no layout record), so the binding does not write and waits.
    expect(binding.status).not.toBe('active');
    expect(root.getAttr('s:reviewText')).toBeUndefined();
    expect(root.getAttr('lexical-y:4')).toBeUndefined();
  });

  test(`the seed and its root state are one transaction: a gate cannot fall between them (gc ${gc})`, () => {
    const doc = createYDoc(null, {gc});
    const root = doc.get(rootName);
    const updates: Uint8Array[] = [];
    doc.on('update', (u: Uint8Array) => updates.push(u));
    const binding = pendingSeed(doc);
    binding.initialize();
    expect(updates).toHaveLength(1);
    expect(root.getAttr('lexical-y:4')).toBe(true);
    expect(root.getAttr('s:reviewText')).toBe('initial');
    expect(binding.status).toBe('active');
  });
}
