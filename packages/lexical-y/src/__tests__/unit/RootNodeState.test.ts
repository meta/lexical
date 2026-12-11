/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// NodeState on the root (D141): stored on the root type as one `s:<key>`
// attribute per key (a set-valued state one `s:<key>\u001f<member>` entry
// per member, as block NodeState), written in the transaction of the update
// that changed it and read as a remote read. Every peer, a fresh reader and
// the headless and server entries show it; the binding's own root records
// (`lexical-y*`, `k:` pins, the epoch) are never touched by it.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getState,
  $hasUpdateTag,
  $setSelection,
  $setState,
  arraySetValue,
  COLLABORATION_TAG,
  createEditor,
  createState,
  type LexicalEditor,
  LexicalWarning,
  stringValue,
  TextNode,
} from 'lexical';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {describe, expect, test} from 'vitest';

import {
  createYDoc,
  SEED_LAYOUT,
  UNSUPPORTED_SCHEMA_WARNING,
  UNSYNCED_VALUE_WARNING,
  YBinding,
  type YDoc,
} from '../..';
import {editYState, readYState, seedYState} from '../../headless';
import {createRawYDoc} from '../../internal/RawYDoc';
import {migrateYState} from '../../migrate';
import step3to4 from '../../migrate/3to4';
import {compactYEmptyRuns, describeYRoom, prepareYRoom} from '../../server';
import {catalogHeadlessConfig} from '../catalog/bind';
import {configLabel, configProduct} from '../catalog/configs';
import {
  expectConverged,
  freshReader,
  NODES,
  type Peer,
  setup,
} from '../utils/harness';
import {layout4Problems} from '../utils/migrate3to4';

const ROOT = 'lexical-y';
const GCS = [false, true] as const;

const title = createState('root_title', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const lang = createState('root_lang', {
  parse: v => (typeof v === 'string' ? v : ''),
});
const tags = createState('root_tags', {parse: arraySetValue(stringValue())});

/** The root type's NodeState attributes (`s:` entries) in `doc`. */
const stored = (doc: Y.Doc, root = ROOT): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(doc.get(root).getAttrs() as Record<string, unknown>)
      .filter(([k]) => k.startsWith('s:'))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

/** The root type's other attributes (the binding's records). */
const records = (doc: Y.Doc, root = ROOT): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(doc.get(root).getAttrs() as Record<string, unknown>).filter(
      ([k]) => !k.startsWith('s:'),
    ),
  );

const $title = () => $getState($getRoot(), title);
const $lang = () => $getState($getRoot(), lang);
const $tags = () => [...$getState($getRoot(), tags)];

const $one = () =>
  $getRoot().append($createParagraphNode().append($createTextNode('one')));

/** Every peer and a fresh reader show `read`'s value `expected`. */
async function expectEverywhere<T>(
  peers: Peer[],
  read: () => T,
  expected: T,
): Promise<void> {
  for (const peer of peers) {
    expect(peer.read(read)).toEqual(expected);
  }
  const fresh = await freshReader(peers[0]);
  expect(fresh.read(read)).toEqual(expected);
}

describe('root NodeState: concurrent writes', () => {
  for (const gc of GCS) {
    test(`different keys are both kept, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.offline();
      t.a.update(() => $setState($getRoot(), title, 'Q3 plan'));
      t.b.update(() => $setState($getRoot(), lang, 'en'));
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      await expectEverywhere(t.peers, $lang, 'en');
      expect(stored(t.a.doc)).toEqual({
        's:root_lang': 'en',
        's:root_title': 'Q3 plan',
      });
      await expectConverged(t.peers);
    });

    for (const ids of [
      [1, 2],
      [2, 1],
    ]) {
      test(`the same key converges, ids ${ids}, gc ${gc}`, async () => {
        const t = await setup($one, {gc, ids});
        t.offline();
        t.a.update(() => $setState($getRoot(), title, 'Q3 plan'));
        t.b.update(() => $setState($getRoot(), title, 'Roadmap'));
        await t.sync();
        const winner = t.a.read($title);
        expect(['Q3 plan', 'Roadmap']).toContain(winner);
        await expectEverywhere(t.peers, $title, winner);
        await expectConverged(t.peers);
      });
    }

    test(`first writes from two offline clients at once, gc ${gc}`, async () => {
      // No root NodeState in the document yet: each client's first write
      // is its own attribute, so neither replaces the other (one shared
      // container per document, as @lexical/yjs v1 kept, would lose one).
      const t = await setup($one, {gc, ids: [1, 2, 3]});
      expect(stored(t.a.doc)).toEqual({});
      t.offline();
      t.b.update(() => $setState($getRoot(), title, 'Q3 plan'));
      t.c.update(() => $setState($getRoot(), lang, 'en'));
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      await expectEverywhere(t.peers, $lang, 'en');
      await expectConverged(t.peers);
    });

    test(`set-valued members from two clients merge, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), tags, ['base']);
        },
        {gc},
      );
      expect(stored(t.a.doc)).toEqual({'s:root_tags\u001fbase': true});
      await expectEverywhere(t.peers, $tags, ['base']);
      t.offline();
      t.a.update(() => $setState($getRoot(), tags, v => [...v, 'x']));
      t.b.update(() => $setState($getRoot(), tags, v => [...v, 'y']));
      // Only the member added is written.
      expect(stored(t.a.doc)).toEqual({
        's:root_tags\u001fbase': true,
        's:root_tags\u001fx': true,
      });
      await t.sync();
      await expectEverywhere(t.peers, $tags, ['base', 'x', 'y']);
      // A removal and an addition at once: both apply.
      t.offline();
      t.a.update(() =>
        $setState($getRoot(), tags, v => v.filter(m => m !== 'base')),
      );
      t.b.update(() => $setState($getRoot(), tags, v => [...v, 'z']));
      await t.sync();
      await expectEverywhere(t.peers, $tags, ['x', 'y', 'z']);
      expect(stored(t.a.doc)).toEqual({
        's:root_tags\u001fx': true,
        's:root_tags\u001fy': true,
        's:root_tags\u001fz': true,
      });
      await expectConverged(t.peers);
    });

    for (const ids of [
      [1, 2],
      [2, 1],
    ]) {
      test(`a delete and a set of one key at once converge, ids ${ids}, gc ${gc}`, async () => {
        const t = await setup(
          () => {
            $one();
            $setState($getRoot(), title, 'Q3 plan');
          },
          {gc, ids},
        );
        t.offline();
        // Back to the default: the key is deleted.
        t.a.update(() => $setState($getRoot(), title, ''));
        t.b.update(() => $setState($getRoot(), title, 'Roadmap'));
        expect(stored(t.a.doc)).toEqual({});
        await t.sync();
        const value = t.a.read($title);
        expect(['', 'Roadmap']).toContain(value);
        await expectEverywhere(t.peers, $title, value);
        await expectConverged(t.peers);
      });
    }
  }
});

describe('root NodeState: a queued local update while a change arrives', () => {
  for (const gc of GCS) {
    test(`is written on the document it was made on, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), tags, ['base']);
        },
        {gc},
      );
      // Not discrete: still pending when B's change arrives, so it is
      // committed and written before that change is read (see Unread).
      t.a.editor.update(() => {
        $setState($getRoot(), tags, v => [...v, 'a']);
        $setState($getRoot(), title, 'from a');
      });
      expect(t.a.read($tags)).toEqual(['base']);
      t.b.update(() => {
        $setState($getRoot(), tags, v => [...v.filter(m => m !== 'base'), 'b']);
        $setState($getRoot(), lang, 'en');
      });
      await t.sync();
      await expectEverywhere(t.peers, $tags, ['a', 'b']);
      await expectEverywhere(t.peers, $title, 'from a');
      await expectEverywhere(t.peers, $lang, 'en');
      await expectConverged(t.peers);
    });
  }
});

describe('root NodeState: undo and redo', () => {
  for (const gc of GCS) {
    test(`a root NodeState change alone, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), title, 'Q3 plan'));
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      t.a.undo();
      await t.sync();
      await expectEverywhere(t.peers, $title, '');
      expect(stored(t.a.doc)).toEqual({});
      t.a.binding.redo();
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      await expectConverged(t.peers);
    });

    test(`with a text edit in the same update: one step, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => {
        $setState($getRoot(), title, 'Q3 plan');
        $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!');
      });
      await t.sync();
      await expectEverywhere(
        t.peers,
        () => $getRoot().getTextContent(),
        'one!',
      );
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      t.a.undo();
      await t.sync();
      await expectEverywhere(t.peers, () => $getRoot().getTextContent(), 'one');
      await expectEverywhere(t.peers, $title, '');
      t.a.binding.redo();
      await t.sync();
      await expectEverywhere(
        t.peers,
        () => $getRoot().getTextContent(),
        'one!',
      );
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      await expectConverged(t.peers);
    });

    test(`an undo leaves a collaborator's key, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => $setState($getRoot(), title, 'Q3 plan'));
      await t.sync();
      t.b.update(() => $setState($getRoot(), lang, 'en'));
      await t.sync();
      t.a.undo();
      await t.sync();
      await expectEverywhere(t.peers, $title, '');
      await expectEverywhere(t.peers, $lang, 'en');
      await expectConverged(t.peers);
    });
  }
});

describe('root NodeState: read only', () => {
  for (const gc of GCS) {
    test(`nothing is written and the stored value is read back, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), title, 'Q3 plan');
        },
        {gc},
      );
      (t.a.binding as unknown as {setStatus(s: string): void}).setStatus(
        'readonly',
      );
      const before = Y.encodeStateVector(t.a.doc);
      t.a.update(() => {
        $setState($getRoot(), title, 'mine');
        $setState($getRoot(), lang, 'fr');
      });
      await t.sync();
      expect(Y.encodeStateVector(t.a.doc)).toEqual(before);
      expect(t.a.read($title)).toBe('Q3 plan');
      expect(t.a.read($lang)).toBe('');
      expect(t.b.read($title)).toBe('Q3 plan');
      // A collaborator's change still reads.
      t.b.update(() => $setState($getRoot(), lang, 'en'));
      await t.sync();
      expect(t.a.read($lang)).toBe('en');
    });
  }
});

/** Runs an app's callback in the update of a remote change's read. */
const inRead = new WeakMap<LexicalEditor, () => void>();
class ReadHook extends TextNode {
  $config() {
    return this.config('root_state_read_hook', {extends: TextNode});
  }
  selectionTransform(): void {
    const editor = $getEditor();
    const run = inRead.get(editor);
    if (run !== undefined && $hasUpdateTag(COLLABORATION_TAG)) {
      inRead.delete(editor);
      run();
    }
  }
}

describe("root NodeState: an app's edit in a remote read's update (D111)", () => {
  for (const gc of GCS) {
    test(`is written, out of the undo history, gc ${gc}`, async () => {
      const t = await setup(
        () =>
          $getRoot().append(
            $createParagraphNode().append(
              new ReadHook('one').setTextContent('one'),
            ),
            $createParagraphNode().append($createTextNode('other')),
          ),
        {gc, nodes: [...NODES, ReadHook]},
      );
      t.a.update(() => $getRoot().getAllTextNodes()[0].select(1, 1));
      await t.sync();
      inRead.set(t.a.editor, () =>
        $setState($getRoot(), title, 'set in a read'),
      );
      t.b.update(() => {
        $getRoot().getAllTextNodes().at(-1)!.spliceText(5, 0, '!');
        $setSelection(null);
      });
      await t.sync();
      expect(inRead.has(t.a.editor)).toBe(false);
      await expectEverywhere(t.peers, $title, 'set in a read');
      // Not this client's undo step (D111).
      t.a.undo();
      await t.sync();
      await expectEverywhere(t.peers, $title, 'set in a read');
      await expectConverged(t.peers);
    });

    test(`a value the read itself brought is not written again, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const updates: Uint8Array[] = [];
      t.a.doc.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === t.a.binding) {
          updates.push(u);
        }
      });
      t.b.update(() => $setState($getRoot(), title, 'from b'));
      await t.sync();
      expect(t.a.read($title)).toBe('from b');
      expect(updates).toEqual([]);
    });
  }
});

describe('root NodeState: keys this editor does not know (D10)', () => {
  for (const gc of GCS) {
    test(`stay as stored through edits, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      // Only A ever uses `secret`: B reads it as unknown NodeState.
      const secret = createState('root_secret', {
        parse: v => (typeof v === 'string' ? v : ''),
      });
      t.a.update(() => $setState($getRoot(), secret, 'kept'));
      await t.sync();
      const item = () =>
        (t.b.doc.get(ROOT)._map.get('s:root_secret') as Y.Item).id;
      const before = item();
      t.b.update(() => {
        $setState($getRoot(), title, 'Q3 plan');
        $getRoot().getAllTextNodes()[0].spliceText(0, 0, 'x');
      });
      await t.sync();
      expect(item()).toEqual(before);
      expect(t.b.json().root.$).toEqual({
        root_secret: 'kept',
        root_title: 'Q3 plan',
      });
      expect(t.a.read(() => $getState($getRoot(), secret))).toBe('kept');
      await expectConverged(t.peers);
    });
  }
});

describe('root NodeState: stored values this editor cannot show', () => {
  for (const gc of GCS) {
    test(`stay as stored when other keys change, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      // A value of another type under a key this editor parses (as a client
      // of another schema could store), and a binary value no editor writes.
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 78;
      const sv = Y.encodeStateVector(other);
      other.transact(() => {
        other.get(ROOT).setAttr('s:root_title', 42 as never);
        other.get(ROOT).setAttr('s:root_blob', new Uint8Array([1, 2]));
      });
      const update = Y.encodeStateAsUpdate(other, sv);
      for (const peer of t.peers) {
        Y.applyUpdate(peer.doc, update, 'remote');
      }
      await t.sync();
      expect(t.a.read($title)).toBe('');
      t.a.update(() => $setState($getRoot(), lang, 'en'));
      t.b.update(() => $setState($getRoot(), tags, ['x']));
      await t.sync();
      for (const peer of t.peers) {
        const attrs = stored(peer.doc);
        expect(attrs['s:root_title']).toBe(42);
        expect(attrs['s:root_blob']).toEqual(new Uint8Array([1, 2]));
        expect(attrs['s:root_lang']).toBe('en');
        expect(attrs['s:root_tags\u001fx']).toBe(true);
      }
      await expectEverywhere(t.peers, $lang, 'en');
    });
  }
});

describe('root NodeState: written by another client, then edited', () => {
  for (const gc of GCS) {
    test(`a raw s: attribute (what a client of this release writes) is read and kept, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      // A stand-in client: the attribute arrives as a remote update.
      const other = createYDoc(Y.encodeStateAsUpdate(t.a.doc), {gc: false});
      other.clientID = 77;
      const sv = Y.encodeStateVector(other);
      other.transact(() =>
        other.get(ROOT).setAttr('s:root_title', 'Q3 plan' as never),
      );
      const update = Y.encodeStateAsUpdate(other, sv);
      for (const peer of t.peers) {
        Y.applyUpdate(peer.doc, update, 'remote');
      }
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      t.b.update(() => $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!'));
      t.a.update(() => $setState($getRoot(), lang, 'en'));
      await t.sync();
      await expectEverywhere(t.peers, $title, 'Q3 plan');
      expect(stored(t.a.doc)).toEqual({
        's:root_lang': 'en',
        's:root_title': 'Q3 plan',
      });
      for (const peer of t.peers) {
        expect(peer.binding.status).toBe('active');
        // (Notes of values that are not plain JSON are made once per
        // process and reach every binding: another test makes them.)
        expect(
          peer.warnings.filter(w => !w.includes('is not plain JSON')),
        ).toEqual([]);
      }
      await expectConverged(t.peers);
    });
  }
});

describe('root NodeState: headless', () => {
  const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
  test('seedYState stores it; readYState reads it; editYState changes it', () => {
    const seed = seedYState(config, () => {
      $one();
      $setState($getRoot(), title, 'Q3 plan');
      $setState($getRoot(), tags, ['a', 'b']);
    });
    const doc = createYDoc(seed);
    expect(stored(doc)).toEqual({
      's:root_tags\u001fa': true,
      's:root_tags\u001fb': true,
      's:root_title': 'Q3 plan',
    });
    expect(readYState(seed, config, $title)).toBe('Q3 plan');
    expect(readYState(seed, config, $tags)).toEqual(['a', 'b']);
    // Seeding is deterministic with root NodeState too.
    const again = seedYState(config, () => {
      $one();
      $setState($getRoot(), title, 'Q3 plan');
      $setState($getRoot(), tags, ['a', 'b']);
    });
    expect(again).toEqual(seed);
    // An edit of something else keeps it.
    const edited = editYState(
      seed,
      config,
      () => $getRoot().getAllTextNodes()[0].spliceText(3, 0, '!'),
      {writer: null},
    );
    expect(readYState(edited.state, config, $title)).toBe('Q3 plan');
    // An edit of it writes it, and only what changed.
    const changed = editYState(
      edited.state,
      config,
      () => {
        $setState($getRoot(), title, 'Roadmap');
        $setState($getRoot(), tags, v => [...v, 'c']);
      },
      {writer: null},
    );
    expect(readYState(changed.state, config, $title)).toBe('Roadmap');
    expect(readYState(changed.state, config, $tags)).toEqual(['a', 'b', 'c']);
    const delta = createYDoc(edited.state, {gc: false});
    const sv = Y.decodeStateVector(Y.encodeStateVector(delta));
    Y.applyUpdate(delta, changed.update!);
    // The update sets the changed key and the added member only.
    const keys: string[] = [];
    delta.store.clients.forEach((structs, client) =>
      structs.forEach(s => {
        if (s instanceof Y.Item && s.id.clock >= (sv.get(client) ?? 0)) {
          keys.push(s.parentSub ?? '(content)');
        }
      }),
    );
    expect(keys.sort()).toEqual(['s:root_tags\u001fc', 's:root_title']);
    // Removed: the key is deleted.
    const cleared = editYState(
      changed.state,
      config,
      () => $setState($getRoot(), title, ''),
      {writer: null},
    );
    expect(stored(createYDoc(cleared.state))).toEqual({
      's:root_tags\u001fa': true,
      's:root_tags\u001fb': true,
      's:root_tags\u001fc': true,
    });
  });

  test('a seed without root NodeState stores the records and content only', () => {
    const seed = seedYState(config, $one);
    expect(stored(createYDoc(seed))).toEqual({});
  });
});

describe('root NodeState: two clients initialize one empty room offline', () => {
  // The root's NodeState is not part of the seed's bytes (D22): it is
  // written right after the seed in the seed's own transaction, as items of
  // its own under an id hashed from them (D141). Two clients that seed the same
  // content merge it whatever their root NodeState; equal root NodeState
  // is the same items too, and different values of one key resolve as two
  // writes of it do, the same on every client.
  type Root = {title?: string; lang?: string; tags?: string[]};
  const $setRoot = (root: Root) => {
    if (root.title !== undefined) {
      $setState($getRoot(), title, root.title);
    }
    if (root.lang !== undefined) {
      $setState($getRoot(), lang, root.lang);
    }
    if (root.tags !== undefined) {
      $setState($getRoot(), tags, root.tags);
    }
  };
  const $root = () => ({lang: $lang(), tags: $tags(), title: $title()});
  /** Two clients that initialize one empty room at once, then sync. */
  const seedTwo = async (gc: boolean, roots: [Root, Root]) => {
    const clients = roots.map((root, i) => {
      const doc = createYDoc(null, {gc});
      doc.clientID = 5 + i;
      const editor = createEditor({
        namespace: 'root-state-seed',
        nodes: NODES,
        onError: e => {
          throw e;
        },
        onWarn: () => {},
      });
      const binding = new YBinding(editor, doc, {
        onStatus: null,
        schemaVersion: 1,
        selfCheck: true,
      });
      binding.start();
      editor.update(
        () => {
          $getRoot().clear();
          $one();
          $setRoot(root);
        },
        {discrete: true},
      );
      binding.initialize();
      return {binding, doc, editor};
    });
    await Promise.resolve();
    const [a, b] = clients;
    // What each wrote, before the sync.
    const written = clients.map(c => Y.encodeStateAsUpdate(c.doc));
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
    await new Promise(resolve => setTimeout(resolve, 0));
    const read = <T>(c: (typeof clients)[number], fn: () => T): T =>
      c.editor.getEditorState().read(fn);
    return {a, b, clients, read, written};
  };

  for (const gc of GCS) {
    test(`different root NodeState: the content once, one value per key, gc ${gc}`, async () => {
      const {a, b, read} = await seedTwo(gc, [
        {lang: 'en', tags: ['x'], title: 'T'},
        {tags: ['y'], title: 'U'},
      ]);
      for (const c of [a, b]) {
        expect(read(c, () => $getRoot().getTextContent())).toBe('one');
        expect(c.binding.status).toBe('active');
      }
      const shown = read(a, $root);
      expect(read(b, $root)).toEqual(shown);
      expect(['T', 'U']).toContain(shown.title);
      // A key only one client set is kept; set members merge.
      expect(shown.lang).toBe('en');
      expect(shown.tags).toEqual(['x', 'y']);
      expect(Y.encodeStateAsUpdate(a.doc)).toEqual(
        Y.encodeStateAsUpdate(b.doc),
      );
      const fresh = readYState(
        Y.encodeStateAsUpdate(a.doc),
        {nodes: NODES, onWarn: null, schemaVersion: 1},
        $root,
      );
      expect(fresh).toEqual(shown);
    });

    test(`equal root NodeState: nothing written twice, gc ${gc}`, async () => {
      const root = {lang: 'en', tags: ['x', 'y'], title: 'T'};
      const {a, b, read, written} = await seedTwo(gc, [root, root]);
      // Each client wrote the same bytes, under ids derived from them (not
      // its own client id), so the sync adds nothing.
      expect(written[0]).toEqual(written[1]);
      expect(Y.encodeStateAsUpdate(a.doc)).toEqual(written[0]);
      const clientsOf = (doc: Y.Doc) => [...doc.store.clients.keys()].sort();
      expect(clientsOf(a.doc)).toEqual(clientsOf(b.doc));
      expect(clientsOf(a.doc)).not.toContain(5);
      expect(clientsOf(a.doc)).not.toContain(6);
      expect(clientsOf(a.doc)).toHaveLength(2);
      for (const c of [a, b]) {
        expect(read(c, () => $getRoot().getTextContent())).toBe('one');
        expect(read(c, $root)).toEqual({
          lang: 'en',
          tags: ['x', 'y'],
          title: 'T',
        });
      }
    });

    test(`the content's bytes do not depend on root NodeState, gc ${gc}`, async () => {
      const without = await seedTwo(gc, [{}, {}]);
      const withState = await seedTwo(gc, [{title: 'T'}, {title: 'T'}]);
      // The seed is the same; the root NodeState is one more update.
      const seedOnly = Y.encodeStateAsUpdate(without.a.doc);
      const doc = createYDoc(seedOnly, {gc: false});
      const vector = Y.encodeStateVector(doc);
      const extra = Y.encodeStateAsUpdate(withState.a.doc, vector);
      Y.applyUpdate(doc, extra);
      expect(Y.encodeStateAsUpdate(doc)).toEqual(
        Y.encodeStateAsUpdate(withState.a.doc),
      );
      expect(stored(doc)).toEqual({'s:root_title': 'T'});
    });

    test(`a seeded room's root NodeState survives a fresh load, gc ${gc}`, async () => {
      const t = await setup(
        () => {
          $one();
          $setState($getRoot(), title, 'seeded');
          $setState($getRoot(), tags, ['a']);
        },
        {gc},
      );
      const fresh = await freshReader(t.a);
      expect(fresh.read($title)).toBe('seeded');
      expect(fresh.read($tags)).toEqual(['a']);
      expect(t.b.read($title)).toBe('seeded');
      await expectConverged([...t.peers, fresh]);
    });
  }

  test('seedYState: the same, headless', () => {
    const headless = {nodes: NODES, onWarn: null, schemaVersion: 1};
    const seed = (root: Root) =>
      seedYState(headless, () => {
        $one();
        $setRoot(root);
      });
    const plain = seed({});
    const t1 = seed({lang: 'en', title: 'T'});
    const t2 = seed({title: 'U'});
    // Deterministic, and equal root NodeState is equal bytes.
    expect(seed({lang: 'en', title: 'T'})).toEqual(t1);
    // The content merges whatever the root NodeState.
    const merged = createYDoc(t1, {gc: false});
    Y.applyUpdate(merged, t2);
    const state = Y.encodeStateAsUpdate(merged);
    expect(readYState(state, headless, () => $getRoot().getTextContent())).toBe(
      'one',
    );
    const shown = readYState(state, headless, $root);
    expect(['T', 'U']).toContain(shown.title);
    expect(shown.lang).toBe('en');
    // Without root NodeState, the seed is what it was: t1 holds it and one
    // update more.
    const fromPlain = createYDoc(plain, {gc: false});
    const extra = Y.encodeStateAsUpdate(
      createYDoc(t1, {gc: false}),
      Y.encodeStateVector(fromPlain),
    );
    Y.applyUpdate(fromPlain, extra);
    expect(
      readYState(Y.encodeStateAsUpdate(fromPlain), headless, $root),
    ).toEqual(readYState(t1, headless, $root));
  });
});

describe('root NodeState: migration and server entries leave it alone', () => {
  const GOLDEN = path.join(__dirname, 'golden', 'migrate-3to4-r1.json');
  const fixtures = (
    JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as {
      name: string;
      layout: number;
      cfg: Parameters<typeof catalogHeadlessConfig>[0];
      input: string;
      mainNotes?: unknown;
    }[]
  ).filter(f => f.layout === 3 && f.mainNotes === undefined);

  /** `input` with raw root NodeState, as a client of this release writes. */
  const withRootState = (input: Uint8Array): Uint8Array => {
    const doc = createRawYDoc(input, {gc: false});
    doc.clientID = 4242;
    doc.transact(() => {
      const root = doc.get(ROOT);
      root.setAttr('s:root_title', 'Q3 plan' as never);
      root.setAttr('s:root_tags\u001fa', true as never);
    });
    return Y.encodeStateAsUpdate(doc);
  };

  for (const f of fixtures.slice(0, 12)) {
    for (const gc of GCS) {
      test(`3to4 keeps root s: keys: ${f.name}, gc ${gc}`, () => {
        const input = withRootState(
          new Uint8Array(Buffer.from(f.input, 'base64')),
        );
        const out = migrateYState(input, [step3to4], {
          gc,
          pending: 'discard',
        }).state;
        expect(stored(createRawYDoc(out, {gc: false}))).toEqual({
          's:root_tags\u001fa': true,
          's:root_title': 'Q3 plan',
        });
        expect(layout4Problems(out, gc)).toEqual([]);
        const cfg = catalogHeadlessConfig(f.cfg);
        expect(readYState(out, cfg, $title)).toBe('Q3 plan');
        expect(readYState(out, cfg, $tags)).toEqual(['a']);
        // prepareYRoom migrates the same way.
        const room = prepareYRoom(input, {
          gc,
          incarnation: 'inc',
          steps: [step3to4],
          to: 4,
        });
        if (!room.changed) {
          throw new Error('prepareYRoom migrated nothing');
        }
        expect(stored(createRawYDoc(room.write.state, {gc: false}))).toEqual(
          stored(createRawYDoc(out, {gc: false})),
        );
      });
    }
  }

  // A room that holds only a seed's root NodeState (a relay that splits
  // updates by client can deliver it before the seed) holds no content, as
  // the binding's seed counts it: the server reads it as pristine, and the
  // runner leaves it as it is.
  for (const gc of GCS) {
    test(`a room holding only root NodeState is empty to the server and the runner, gc ${gc}`, () => {
      const doc = createYDoc(null, {gc});
      doc.transact(() => {
        const root = doc.get(ROOT);
        root.setAttr('s:root_title', 'Q3 plan' as never);
        root.setAttr('s:root_tags\u001fa', true as never);
      });
      expect(
        describeYRoom(doc, {
          incarnation: 'inc',
          inherited: false,
          seedContract: SEED_LAYOUT,
        }),
      ).toMatchObject({layouts: null, pristine: true, unreadable: []});
      const input = Y.encodeStateAsUpdate(doc);
      const out = migrateYState(input, [step3to4], {gc, pending: 'discard'});
      expect(out.receipt.changed).toBe(false);
      expect(stored(createRawYDoc(out.state, {gc: false}))).toEqual({
        's:root_tags\u001fa': true,
        's:root_title': 'Q3 plan',
      });
      const room = prepareYRoom(input, {
        gc,
        incarnation: 'inc',
        steps: [step3to4],
        to: 4,
      });
      expect(room.changed).toBe(false);
    });
  }

  for (const gc of GCS) {
    test(`compactYEmptyRuns keeps root s: keys, gc ${gc}`, () => {
      const config = {nodes: NODES, onWarn: null, schemaVersion: 1};
      let state = seedYState(config, () => {
        $one();
        $setState($getRoot(), title, 'Q3 plan');
        $setState($getRoot(), tags, ['a']);
      });
      // An empty run to compact: bold on, then the text deleted.
      state = editYState(
        state,
        config,
        () => {
          const text = $getRoot().getAllTextNodes()[0];
          text.toggleFormat('bold');
        },
        {writer: null},
      ).state;
      state = editYState(
        state,
        config,
        () => $getRoot().getAllTextNodes()[0].setTextContent(''),
        {writer: null},
      ).state;
      const before = stored(createRawYDoc(state, {gc: false}));
      const result = compactYEmptyRuns(state, {
        gc,
        settled: 'edits-quiesced',
      });
      expect(result.refused).toBe(null);
      expect(stored(createRawYDoc(result.state, {gc: false}))).toEqual(before);
      expect(readYState(result.state, config, $title)).toBe('Q3 plan');
    });
  }
});

describe('root NodeState: schemaVersion gating is unchanged', () => {
  interface Client {
    binding: YBinding;
    doc: YDoc;
    editor: LexicalEditor;
    warnings: LexicalWarning[];
  }
  const client = (schemaVersion: number): Client => {
    const doc = createYDoc(null, {gc: false});
    const warnings: LexicalWarning[] = [];
    const editor = createEditor({
      namespace: 'root-state-schema',
      nodes: NODES,
      onError: e => {
        throw e;
      },
      onWarn: e => {
        warnings.push(e as LexicalWarning);
      },
    });
    const binding = new YBinding(editor, doc, {
      captureTimeout: null,
      onStatus: null,
      schemaVersion,
      selfCheck: true,
    });
    binding.start();
    return {binding, doc, editor, warnings};
  };
  const sync = (...clients: Client[]) => {
    for (const a of clients) {
      for (const b of clients) {
        if (a !== b) {
          Y.applyUpdate(
            b.doc,
            Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)),
          );
        }
      }
    }
  };
  const read = <T>(c: Client, fn: () => T): T =>
    c.editor.getEditorState().read(fn);

  test('an older client opens read only, shows root NodeState, writes none', async () => {
    const newer = client(2);
    newer.editor.update(
      () => {
        $getRoot().clear();
        $one();
        $setState($getRoot(), title, 'v2 title');
      },
      {discrete: true},
    );
    newer.binding.initialize();
    const older = client(1);
    sync(newer, older);
    await Promise.resolve();
    expect(older.binding.status).toBe('readonly');
    expect(
      older.warnings.some(w => w.code === UNSUPPORTED_SCHEMA_WARNING),
    ).toBe(true);
    expect(read(older, $title)).toBe('v2 title');
    const sv = Y.encodeStateVector(older.doc);
    older.editor.update(() => $setState($getRoot(), title, 'v1 change'), {
      discrete: true,
    });
    await Promise.resolve();
    expect(Y.encodeStateVector(older.doc)).toEqual(sv);
    expect(read(older, $title)).toBe('v2 title');
    // The newer client's records are unchanged by root NodeState.
    expect(Object.keys(records(newer.doc)).sort()).toEqual(
      Object.keys(records(older.doc)).sort(),
    );
  });
});

describe('root NodeState: a value that is not plain JSON', () => {
  class Opaque {
    constructor(readonly v: string) {}
  }
  const opaque = createState('root_opaque', {
    parse: v => (v instanceof Opaque ? v : new Opaque('')),
    unparse: v => v as unknown,
  });
  for (const gc of GCS) {
    test(`is not stored and is reported with UNSYNCED_VALUE_WARNING, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      t.a.update(() => {
        $setState($getRoot(), opaque, new Opaque('x'));
        $setState($getRoot(), title, 'Q3 plan');
      });
      await t.sync();
      expect(stored(t.a.doc)).toEqual({'s:root_title': 'Q3 plan'});
      expect(t.b.read($title)).toBe('Q3 plan');
      expect(
        t.a.warningEvents.some(
          e =>
            e instanceof LexicalWarning &&
            e.code === UNSYNCED_VALUE_WARNING &&
            (e.data as {property?: string}).property ===
              'NodeState root_opaque',
        ),
      ).toBe(true);
    });
  }
});

describe('root NodeState: the binding never touches its own root records', () => {
  for (const gc of GCS) {
    test(`records stay as written through root NodeState changes, gc ${gc}`, async () => {
      const t = await setup($one, {gc});
      const before = records(t.a.doc);
      t.a.update(() => {
        $setState($getRoot(), title, 'Q3 plan');
        $setState($getRoot(), tags, ['x']);
      });
      t.a.update(() => {
        $setState($getRoot(), title, '');
        $setState($getRoot(), tags, []);
      });
      await t.sync();
      expect(records(t.a.doc)).toEqual(before);
      expect(stored(t.a.doc)).toEqual({});
    });
  }
});

// The configuration catalog's dimensions that apply to root NodeState: how
// the document is made and how updates are batched.
describe('root NodeState over catalog configurations', () => {
  for (const config of configProduct(['updates'])) {
    for (const gc of GCS) {
      test(`${configLabel(config)}, gc ${gc}`, async () => {
        const t = await setup($one, {gc});
        const write = (peer: Peer, fn: () => void) =>
          config.updates === 'batched'
            ? peer.editor.update(fn)
            : peer.update(fn);
        write(t.a, () => $setState($getRoot(), title, 'a1'));
        write(t.a, () => $setState($getRoot(), tags, v => [...v, 'm']));
        write(t.b, () => $setState($getRoot(), lang, 'en'));
        await Promise.resolve();
        await t.sync();
        await expectEverywhere(t.peers, $title, 'a1');
        await expectEverywhere(t.peers, $tags, ['m']);
        await expectEverywhere(t.peers, $lang, 'en');
        await expectConverged(t.peers);
      });
    }
  }
});
