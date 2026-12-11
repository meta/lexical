/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from an independent review of the change:
// undo and redo across clients, a value an app's own channel applies with
// COLLABORATION_TAG, keys named like the binding's records, and an
// object-valued key edited by two clients (one value wins, as documented).

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getState,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createState,
  stringValue,
} from 'lexical';
import {describe, expect, test} from 'vitest';

import {expectConverged, freshReader, setup} from '../../utils/harness';

const GCS = [false, true] as const;
const title = createState('root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const tags = createState('root_tags', {parse: arraySetValue(stringValue())});
const $title = () => $getState($getRoot(), title);
const $tags = () => [...$getState($getRoot(), tags)];
const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));

describe('undo and redo across clients', () => {
  for (const gc of GCS) {
    test(`redo after a collaborator overwrote the key, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), title, 'A'));
      await t.sync();
      t.a.undo();
      await t.sync();
      t.b.update(() => $setState($getRoot(), title, 'B'));
      await t.sync();
      t.a.binding.redo();
      await t.sync();
      expect(t.a.read($title)).toBe(t.b.read($title));
      await expectConverged(t.peers);
      const fresh = await freshReader(t.a);
      expect(fresh.read($title)).toBe(t.a.read($title));
    });

    test(`undo of an overwritten write, then the collaborator undoes, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), title, 'A'));
      await t.sync();
      t.b.update(() => $setState($getRoot(), title, 'B'));
      await t.sync();
      t.a.undo();
      await t.sync();
      expect(t.a.read($title)).toBe('B');
      t.b.undo();
      await t.sync();
      const v = t.a.read($title);
      expect(t.b.read($title)).toBe(v);
      const fresh = await freshReader(t.a);
      expect(fresh.read($title)).toBe(v);
      await expectConverged(t.peers);
    });

    test(`set members: interleaved add/remove and undo on both, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), tags, ['base']);
        },
        {gc},
      );
      t.a.update(() => $setState($getRoot(), tags, v => [...v, 'x']));
      await t.sync();
      t.b.update(() =>
        $setState($getRoot(), tags, v =>
          v.filter(m => m !== 'x' && m !== 'base'),
        ),
      );
      await t.sync();
      t.offline();
      t.a.undo();
      t.b.undo();
      await t.sync();
      const v = t.a.read($tags);
      expect(t.b.read($tags)).toEqual(v);
      const fresh = await freshReader(t.a);
      expect(fresh.read($tags)).toEqual(v);
      await expectConverged(t.peers);
      t.a.binding.redo();
      t.b.binding.redo();
      await t.sync();
      expect(t.b.read($tags)).toEqual(t.a.read($tags));
      await expectConverged(t.peers);
    });
  }
});

describe('a value applied with COLLABORATION_TAG (an app channel)', () => {
  test('is replaced when a collaborator changes another root key', async () => {
    const t = await setup($one);
    // The app's own channel brings title 'chan' to both editors, tagged.
    for (const p of t.peers) {
      p.update(() => $setState($getRoot(), title, 'chan'), COLLABORATION_TAG);
    }
    await t.sync();
    t.b.update(() => $setState($getRoot(), tags, ['z']));
    await t.sync();
    // Documented in the changeset's Migration paragraph.
    expect(t.a.read($title)).toBe('');
  });
});

describe('reserved-looking keys and odd values', () => {
  const weird = [
    'lexical-y',
    'lexical-y-epoch',
    'k:p',
    's:x',
    'a\u001fb',
    '$',
    'type',
    '__proto__x',
  ].map(k => createState(k, {parse: v => (v === undefined ? null : v)}));
  for (const gc of GCS) {
    test(`round trip to a peer and a fresh reader, records untouched, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const recordsBefore = Object.fromEntries(
        Object.entries(t.a.doc.get('lexical-y').getAttrs() as object).filter(
          ([k]) => !k.startsWith('s:'),
        ),
      );
      t.a.update(() => {
        weird.forEach((c, i) =>
          $setState($getRoot(), c, i % 2 ? {deep: [1, {x: null}], n: i} : i),
        );
      });
      await t.sync();
      const read = () => weird.map(c => $getState($getRoot(), c));
      const want = t.a.read(read);
      expect(want).toEqual(
        weird.map((_, i) => (i % 2 ? {deep: [1, {x: null}], n: i} : i)),
      );
      expect(t.b.read(read)).toEqual(want);
      const fresh = await freshReader(t.a);
      expect(fresh.read(read)).toEqual(want);
      const recordsAfter = Object.fromEntries(
        Object.entries(t.a.doc.get('lexical-y').getAttrs() as object).filter(
          ([k]) => !k.startsWith('s:'),
        ),
      );
      expect(recordsAfter).toEqual(recordsBefore);
      // and B edits text; still the same
      t.b.update(() => $getRoot().getAllTextNodes()[0].spliceText(0, 0, 'x'));
      await t.sync();
      expect(t.a.read(read)).toEqual(want);
      await expectConverged(t.peers);
    });
  }
});

describe('object-valued key: concurrent edits of different entries', () => {
  const statusSets = createState('statusSets', {
    parse: v =>
      v && typeof v === 'object' ? (v as Record<string, string>) : {},
  });
  test('last writer wins on the whole object (one entry lost)', async () => {
    const t = await setup(() => {
      $one();
      $setState($getRoot(), statusSets, {base: 'open'});
    });
    t.offline();
    t.a.update(() =>
      $setState($getRoot(), statusSets, v => ({...v, a: 'done'})),
    );
    t.b.update(() =>
      $setState($getRoot(), statusSets, v => ({...v, b: 'done'})),
    );
    await t.sync();
    const v = t.a.read(() => $getState($getRoot(), statusSets));
    expect(t.b.read(() => $getState($getRoot(), statusSets))).toEqual(v);
    expect(Object.keys(v).sort()).not.toEqual(['a', 'b', 'base']);
  });
});
