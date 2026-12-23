/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Two or more tabs restoring the same closed writer's unsynced slot at a
// moved epoch must produce at most one capture and recover its edits once
// (J-008). Distinct writers, different epochs, format/deletion changes and
// uncommitted editor edits (`edits.differs`) stay distinct; abandoned-claim
// retake, storage-limit refusals, same-epoch reopens and explicit clears keep
// working without resurrecting cleared copies.
//
// Run with gc off and on (LEXICAL_Y_GC=1).

import {
  BlockIdExtension,
  blockIdState,
  buildEditorFromExtensions,
  getExtensionDependencyFromEditor,
} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';
import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setState,
  defineExtension,
  type ElementNode,
  type LexicalEditor,
  type TextNode,
} from 'lexical';
import {afterEach, describe, expect, test} from 'vitest';

import {
  createYDoc,
  yCollab,
  type YCollabBinding,
  YCollabExtension,
} from '../../..';
import {type HeadlessYConfig, readYState, seedYState} from '../../../headless';
import {
  attachYOfflineSession,
  loadYOffline,
  openYOfflineStore,
  recoverYOfflineEdits,
  wrapLeftoversAsQuote,
  type YOfflineBinding,
  type YOfflineCapture,
  type YOfflineError,
  type YOfflineLoaded,
  type YOfflinePersist,
  type YOfflineResult,
  type YOfflineStore,
} from '../../../offline';
import {
  createFakeIndexedDB,
  type FakeIndexedDB,
} from '../../utils/fakeIndexedDB';
import {WITH_GC} from '../../utils/harness';
import {markSynced, trackVerdicts} from '../../utils/offlineSync';

const withIdsConfig: HeadlessYConfig = {
  extensions: [BlockIdExtension, RichTextExtension],
  onWarn: () => {},
  schemaVersion: 1,
};

const noIdsConfig: HeadlessYConfig = {
  extensions: [RichTextExtension],
  onWarn: () => {},
  schemaVersion: 1,
};

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) {
    fn();
  }
});

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function unwrap<T>(result: YOfflineResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

function $p(text: string, id?: string) {
  const paragraph = $createParagraphNode().append($createTextNode(text));
  if (id !== undefined) {
    $setState(paragraph, blockIdState, id);
  }
  return paragraph;
}

function seedDoc(blocks: [string, string?][], withIds: boolean): Uint8Array {
  return seedYState(withIds ? withIdsConfig : noIdsConfig, () => {
    $getRoot().append(
      ...blocks.map(([text, id]) => $p(text, withIds ? id : undefined)),
    );
  });
}

interface Tab {
  readonly binding: YCollabBinding;
  readonly doc: Y.Doc;
  readonly editor: LexicalEditor;
  appendLine(text: string, id?: string): void;
  editFirst(text: string): void;
  text(): string;
}

function makeTab(state: Uint8Array | null, withIds: boolean): Tab {
  const doc = createYDoc(state, {gc: WITH_GC});
  const editor = buildEditorFromExtensions(
    defineExtension({
      dependencies: [
        ...(withIds ? [BlockIdExtension] : []),
        RichTextExtension,
        yCollab({doc, onStatus: () => {}, schemaVersion: 1, synced: true}),
      ],
      name: 'offline-restore-dedup-test',
      onError: error => {
        throw error;
      },
      onWarn: () => {},
    }),
  );
  cleanup.push(() => {
    editor.dispose();
    doc.destroy();
  });
  const binding = getExtensionDependencyFromEditor(editor, YCollabExtension)
    .output.collab;
  return {
    appendLine: (text, id) =>
      editor.update(
        () => {
          $getRoot().append($p(text, withIds ? id : undefined));
        },
        {discrete: true},
      ),
    binding,
    doc,
    editFirst: text =>
      editor.update(
        () => {
          const first = $getRoot().getFirstChildOrThrow();
          first.replace($p(text, withIds ? 'b1' : undefined));
        },
        {discrete: true},
      ),
    editor,
    text: () => editor.read(() => $getRoot().getTextContent()),
  };
}

function syncDocs(docs: readonly Y.Doc[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < docs.length; i++) {
      for (let j = 0; j < docs.length; j++) {
        if (i !== j) {
          const update = Y.encodeStateAsUpdate(
            docs[i],
            Y.encodeStateVector(docs[j]),
          );
          Y.applyUpdate(docs[j], update, 'provider');
        }
      }
    }
  }
}

function freshText(doc: Y.Doc, withIds: boolean): string {
  return readYState(
    Y.encodeStateAsUpdate(doc),
    withIds ? withIdsConfig : noIdsConfig,
    () => $getRoot().getTextContent(),
  );
}

async function recoverIntoFreshDoc(
  fake: FakeIndexedDB,
  withIds: boolean,
): Promise<string> {
  const store = await openStore(fake);
  const fresh = makeTab(
    seedDoc([['shared base (e2)', 'b1']], withIds),
    withIds,
  );
  await tick();
  unwrap(
    await recoverYOfflineEdits({
      autoReplay: 'none',
      binding: fresh.binding,
      config: withIds ? withIdsConfig : noIdsConfig,
      epoch: 'e2',
      key: 'doc',
      leftovers: QUOTE,
      stage: 'replay',
      store,
    }),
  );
  return fresh.text();
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

async function openStore(
  fake: FakeIndexedDB,
  options: {
    readonly locks?: typeof fake.locks | null;
    readonly limits?: {readonly bytesPerKey?: number};
    readonly now?: () => number;
  } = {},
): Promise<YOfflineStore> {
  const store = unwrap(
    await openYOfflineStore({
      idb: fake.idb,
      limits: options.limits,
      locks: options.locks === undefined ? fake.locks : options.locks,
      now: options.now,
    }),
  );
  cleanup.push(() => store.close());
  return store;
}

function attachTab(
  tab: Tab,
  store: YOfflineStore,
  options: {
    readonly epoch: string | null;
    readonly loaded: YOfflineLoaded | null;
    readonly persist?: YOfflinePersist;
    readonly stage?: 'persist' | 'replay';
    readonly now?: () => number;
  },
) {
  const errors: YOfflineError[] = [];
  const session = trackVerdicts(
    attachYOfflineSession({
      binding: tab.binding,
      epoch: options.epoch,
      key: 'doc',
      loaded: options.loaded,
      now: options.now,
      offline: {
        persist: options.persist ?? 'unsynced',
        stage: options.stage ?? 'replay',
        store,
      },
      onError: error => errors.push(error),
      stopSync: () => {},
    }),
  );
  cleanup.push(() => session.dispose());
  return {errors, session};
}

/** Closed writer at epoch e1 with one synced base and one unsynced offline line. */
async function createClosedWriterSlot(
  fake: FakeIndexedDB,
  options: {
    readonly withIds: boolean;
    readonly persist: YOfflinePersist;
    readonly marker?: string;
    readonly locks?: typeof fake.locks | null;
    readonly now?: () => number;
  },
) {
  const marker = options.marker ?? 'unique offline marker';
  const baseState = seedDoc([['shared base', 'b1']], options.withIds);
  const store = await openStore(fake, {locks: options.locks, now: options.now});
  const writer = makeTab(baseState, options.withIds);
  await tick();
  const {session} = attachTab(writer, store, {
    epoch: 'e1',
    loaded: null,
    now: options.now,
    persist: options.persist,
  });
  await markSynced(session);
  unwrap(await session.flush());
  writer.appendLine(marker, 'b2');
  unwrap(await session.flush());
  session.dispose();
  store.close();
  await tick();
  return {baseState, marker};
}

const QUOTE = {
  wrap: wrapLeftoversAsQuote('Offline edits that did not merge'),
};

describe('concurrent restoration of one closed offline writer (J-008)', () => {
  test.each([
    {count: 2, persist: 'unsynced' as const, withIds: false},
    {count: 2, persist: 'document' as const, withIds: false},
    {count: 3, persist: 'unsynced' as const, withIds: false},
    {count: 2, persist: 'unsynced' as const, withIds: true},
    {count: 2, persist: 'document' as const, withIds: true},
  ])(
    '$count simultaneous restored tabs ($persist, withIds=$withIds) capture once and insert leftovers once',
    async ({count, persist, withIds}) => {
      const fake = createFakeIndexedDB();
      const {baseState, marker} = await createClosedWriterSlot(fake, {
        persist,
        withIds,
      });

      // Open N tabs simultaneously before any of them learns the server moved to e2.
      const stores = await Promise.all(
        Array.from({length: count}, () => openStore(fake)),
      );
      const loads = await Promise.all(
        stores.map(async store =>
          unwrap(await loadYOffline({key: 'doc', store})),
        ),
      );
      for (const loaded of loads) {
        expect(loaded.epoch).toBe('e1');
        expect(loaded.hasUnsyncedEdits).toBe(true);
        expect(loaded.unsyncedInLiveTabs).toBe(false);
      }
      const staleTabs = loads.map(loaded => makeTab(loaded.state, withIds));
      await tick();
      const staleSessions = staleTabs.map((tab, i) =>
        attachTab(tab, stores[i], {
          epoch: loads[i].epoch,
          loaded: loads[i],
          persist,
        }),
      );
      await Promise.all(staleSessions.map(({session}) => session.flush()));

      // Server moved to e2 (new incarnation with conflicting change on b1 when ids exist).
      const verdicts = await Promise.all(
        staleSessions.map(({session}) => session.serverEpoch('e2')),
      );
      for (const verdict of verdicts) {
        expect(verdict.kind).toBe('moved');
        if (verdict.kind === 'moved') {
          expect(verdict.saved.ok).toBe(true);
        }
      }
      const capturedVerdicts = verdicts.filter(
        v => v.kind === 'moved' && v.capture !== null,
      );
      expect(capturedVerdicts).toHaveLength(1);

      const storedCaptures = unwrap(await stores[0].captures('doc'));
      expect(storedCaptures).toHaveLength(1);
      expect(unwrap(await stores[0].slots('doc'))).toEqual([]);

      // All tabs open fresh docs at e2 and recover concurrently.
      const e2State = seedDoc([['shared base (e2)', 'b1']], withIds);
      const freshTabs = Array.from({length: count}, () =>
        makeTab(e2State, withIds),
      );
      await tick();
      const freshSessions = freshTabs.map((tab, i) =>
        attachTab(tab, stores[i], {epoch: 'e2', loaded: null, persist}),
      );
      await Promise.all(freshSessions.map(({session}) => markSynced(session)));

      const recoveries = await Promise.all(
        freshTabs.map((tab, i) =>
          recoverYOfflineEdits({
            autoReplay: 'none',
            binding: tab.binding,
            config: withIds ? withIdsConfig : noIdsConfig,
            epoch: 'e2',
            key: 'doc',
            leftovers: QUOTE,
            session: freshSessions[i].session,
            stage: 'replay',
            store: stores[i],
          }),
        ),
      );
      const replayRuns = recoveries.flatMap(r =>
        unwrap(r).filter(entry => entry.replay !== null),
      );
      expect(replayRuns).toHaveLength(1);

      syncDocs(freshTabs.map(t => t.doc));
      await tick();

      const expectedFresh = freshText(freshTabs[0].doc, withIds);
      expect(countOccurrences(expectedFresh, marker)).toBe(1);
      for (const tab of freshTabs) {
        expect(tab.text()).toBe(expectedFresh);
        expect(countOccurrences(tab.text(), marker)).toBe(1);
      }

      // After sync + markSynced + reload recovery, still exactly one copy and zero captures.
      await Promise.all(freshSessions.map(({session}) => markSynced(session)));
      await Promise.all(
        freshTabs.map((tab, i) =>
          recoverYOfflineEdits({
            autoReplay: 'none',
            binding: tab.binding,
            config: withIds ? withIdsConfig : noIdsConfig,
            epoch: 'e2',
            key: 'doc',
            leftovers: QUOTE,
            session: freshSessions[i].session,
            stage: 'replay',
            store: stores[i],
          }),
        ),
      );
      expect(unwrap(await stores[0].captures('doc'))).toEqual([]);
      const reloaded = makeTab(
        Y.encodeStateAsUpdate(freshTabs[0].doc),
        withIds,
      );
      await tick();
      expect(countOccurrences(reloaded.text(), marker)).toBe(1);
      expect(baseState.length).toBeGreaterThan(0);
    },
  );

  test('stalled second tab waking up after first tab recovered and deleted the capture does not duplicate', async () => {
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    // Tab C moves on, recovers, syncs, and cleans up the resolved capture completely.
    const vC = await sessionC.serverEpoch('e2');
    expect(vC.kind === 'moved' && vC.capture !== null).toBe(true);
    const e2State = seedDoc([['shared base (e2)']], false);
    const freshC = makeTab(e2State, false);
    await tick();
    const freshSessionC = attachTab(freshC, storeC, {
      epoch: 'e2',
      loaded: null,
      persist: 'unsynced',
    }).session;
    await markSynced(freshSessionC);
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshC.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        session: freshSessionC,
        stage: 'replay',
        store: storeC,
      }),
    );
    await markSynced(freshSessionC);
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshC.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        session: freshSessionC,
        stage: 'replay',
        store: storeC,
      }),
    );
    expect(unwrap(await storeC.captures('doc'))).toEqual([]);
    expect(countOccurrences(freshC.text(), marker)).toBe(1);

    // Now stalled Tab D finally learns e2.
    const vD = await sessionD.serverEpoch('e2');
    expect(vD.kind).toBe('moved');
    if (vD.kind === 'moved') {
      expect(vD.capture).toBeNull();
      expect(vD.saved.ok).toBe(true);
    }
    expect(unwrap(await storeD.captures('doc'))).toEqual([]);
  });

  test('tab that loads closed source and closes without editing leaves no orphan copy to re-capture', async () => {
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      persist: 'document',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'document',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      persist: 'document',
    }).session;
    await Promise.all([sessionC.flush(), sessionD.flush()]);

    // Tab C closes before hearing from the server.
    sessionC.dispose();
    storeC.close();
    await tick();

    // Tab D learns e2 and moves on, then recovers at e2.
    const vD = await sessionD.serverEpoch('e2');
    expect(vD.kind === 'moved' && vD.capture !== null).toBe(true);
    expect(unwrap(await storeD.slots('doc'))).toEqual([]);

    const freshD = makeTab(seedDoc([['shared base (e2)']], false), false);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshD.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store: storeD,
      }),
    );
    expect(unwrap(await storeD.captures('doc'))).toHaveLength(1);
    expect(countOccurrences(freshD.text(), marker)).toBe(1);
  });

  test('concurrent moveOn and recoverYOfflineEdits (captureSlot) produce one capture', async () => {
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const loadedC = unwrap(await loadYOffline({key: 'doc', store: storeC}));
    const tabC = makeTab(loadedC.state, false);
    const freshD = makeTab(seedDoc([['shared base (e2)']], false), false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    }).session;

    await Promise.all([
      sessionC.serverEpoch('e2'),
      recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshD.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store: storeD,
      }),
    ]);

    const freshC = makeTab(Y.encodeStateAsUpdate(freshD.doc), false);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshC.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store: storeC,
      }),
    );
    syncDocs([freshC.doc, freshD.doc]);
    await tick();

    expect(unwrap(await storeC.captures('doc'))).toHaveLength(1);
    expect(countOccurrences(freshD.text(), marker)).toBe(1);
    expect(freshC.text()).toBe(freshD.text());
  });

  test('locks: null still deduplicates simultaneous moveOn and preserves an existing claim', async () => {
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      locks: null,
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake, {locks: null});
    const storeD = await openStore(fake, {locks: null});
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    const vC = await sessionC.serverEpoch('e2');
    expect(vC.kind === 'moved' && vC.capture !== null).toBe(true);
    const [cap] = unwrap(await storeC.captures('doc'));
    expect(unwrap(await storeC.claimCapture('doc', cap.id))).toBe(true);

    // Tab D moves on after Tab C's capture is already claimed: must not overwrite claim or duplicate.
    const vD = await sessionD.serverEpoch('e2');
    expect(vD.kind === 'moved' && vD.capture === null).toBe(true);
    const capturesAfter = unwrap(await storeC.captures('doc'));
    expect(capturesAfter).toHaveLength(1);
    expect(capturesAfter[0].id).toBe(cap.id);
    expect(capturesAfter[0].claimed).toBe(true);

    // And captureSlot on the unremoved rows (locks: null) also preserves the claimed capture.
    const fresh = makeTab(seedDoc([['shared base (e2)']], false), false);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: fresh.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'persist',
        store: storeC,
      }),
    );
    const capturesFinal = unwrap(await storeC.captures('doc'));
    expect(capturesFinal).toHaveLength(1);
    expect(capturesFinal[0].claimed).toBe(true);
    expect(marker).toBeTruthy();
  });

  test('control: same-epoch simultaneous reopen merges CRDT once and stays editable', async () => {
    const fake = createFakeIndexedDB();
    const {baseState, marker} = await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const server = makeTab(baseState, false);
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    const [vC, vD] = await Promise.all([
      sessionC.serverEpoch('e1'),
      sessionD.serverEpoch('e1'),
    ]);
    expect(vC.kind).toBe('same');
    expect(vD.kind).toBe('same');
    syncDocs([server.doc, tabC.doc, tabD.doc]);
    await tick();
    if (vC.kind === 'same') {
      vC.markSynced();
    }
    if (vD.kind === 'same') {
      vD.markSynced();
    }
    await Promise.all([sessionC.flush(), sessionD.flush()]);

    expect(tabC.binding.status).toEqual({kind: 'active'});
    expect(tabD.binding.status).toEqual({kind: 'active'});
    expect(countOccurrences(server.text(), marker)).toBe(1);
    expect(tabC.text()).toBe(server.text());
    expect(tabD.text()).toBe(server.text());
    expect(unwrap(await storeC.captures('doc'))).toEqual([]);
  });

  test('control: two distinct offline writers never coalesce, even with identical text, deletion or format changes', async () => {
    const fake = createFakeIndexedDB();
    const baseState = seedDoc([['shared base', 'b1']], true);

    // Writer A and Writer B are two distinct sessions on e1 making distinct edits
    // (one adds identical visible text, one formats, one deletes).
    const storeA = await openStore(fake);
    const storeB = await openStore(fake);
    const tabA = makeTab(baseState, true);
    const tabB = makeTab(baseState, true);
    await tick();
    const sessionA = attachTab(tabA, storeA, {
      epoch: 'e1',
      loaded: null,
      persist: 'document',
    }).session;
    const sessionB = attachTab(tabB, storeB, {
      epoch: 'e1',
      loaded: null,
      persist: 'document',
    }).session;
    await Promise.all([markSynced(sessionA), markSynced(sessionB)]);

    tabA.appendLine('same text', 'bA');
    tabB.appendLine('same text', 'bB');
    await Promise.all([sessionA.flush(), sessionB.flush()]);

    const [vA, vB] = await Promise.all([
      sessionA.serverEpoch('e2'),
      sessionB.serverEpoch('e2'),
    ]);
    expect(vA.kind === 'moved' && vA.capture !== null).toBe(true);
    expect(vB.kind === 'moved' && vB.capture !== null).toBe(true);
    expect(unwrap(await storeA.captures('doc'))).toHaveLength(2);

    // Format-only and deletion-only distinct closed writers at different epochs also stay distinct.
    const fake2 = createFakeIndexedDB();
    const storeF = await openStore(fake2);
    const tabFmt = makeTab(baseState, true);
    const tabDel = makeTab(baseState, true);
    await tick();
    const sFmt = attachTab(tabFmt, storeF, {
      epoch: 'e1',
      loaded: null,
      persist: 'document',
    }).session;
    const sDel = attachTab(tabDel, storeF, {
      epoch: 'e2',
      loaded: null,
      persist: 'document',
    }).session;
    await markSynced(sFmt);
    await markSynced(sDel);
    tabFmt.editor.update(
      () => {
        const text = (
          $getRoot().getFirstChildOrThrow() as ElementNode
        ).getFirstDescendant() as TextNode;
        text.toggleFormat('bold');
      },
      {discrete: true},
    );
    tabDel.editFirst('shared');
    await Promise.all([sFmt.flush(), sDel.flush()]);
    await Promise.all([sFmt.serverEpoch('e3'), sDel.serverEpoch('e3')]);
    expect(unwrap(await storeF.captures('doc'))).toHaveLength(2);
  });

  test('control: an uncommitted editor edit (edits.differs) is never coalesced with the loaded slot capture', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();

    // Tab D's freeze reports uncommitted editor state (`differs: true`).
    const differingBinding: YOfflineBinding = {
      binding: tabD.binding.binding,
      freeze: () => {
        const edits = tabD.binding.freeze();
        return {
          ...edits,
          differs: true,
          json: {
            root: {
              children: [
                {
                  children: [
                    {
                      detail: 0,
                      format: 0,
                      mode: 'normal',
                      style: '',
                      text: 'uncommitted editor text',
                      type: 'text',
                      version: 1,
                    },
                  ],
                  direction: null,
                  format: '',
                  indent: 0,
                  textFormat: 0,
                  textStyle: '',
                  type: 'paragraph',
                  version: 1,
                },
              ],
              direction: null,
              format: '',
              indent: 0,
              type: 'root',
              version: 1,
            },
          },
          text: 'uncommitted editor text',
        };
      },
      get status() {
        return tabD.binding.status;
      },
    };

    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = trackVerdicts(
      attachYOfflineSession({
        binding: differingBinding,
        epoch: loadedD.epoch,
        key: 'doc',
        loaded: loadedD,
        offline: {persist: 'unsynced', stage: 'replay', store: storeD},
        onError: () => {},
        stopSync: () => {},
      }),
    );
    cleanup.push(() => sessionD.dispose());

    const vC = await sessionC.serverEpoch('e2');
    const vD = await sessionD.serverEpoch('e2');
    expect(vC.kind === 'moved' && vC.capture !== null).toBe(true);
    expect(vD.kind === 'moved' && vD.capture !== null).toBe(true);
    expect(unwrap(await storeC.captures('doc'))).toHaveLength(2);
  });

  test('control: abandoned-claim retake still recovers after the first claimant fails before syncing', async () => {
    let now = 1000;
    const clock = () => now;
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      now: clock,
      persist: 'unsynced',
      withIds: true,
    });
    const storeC = await openStore(fake, {now: clock});
    const storeD = await openStore(fake, {now: clock});
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, true);
    const tabD = makeTab(loadedD.state, true);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      now: clock,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      now: clock,
      persist: 'unsynced',
    }).session;

    await Promise.all([sessionC.serverEpoch('e2'), sessionD.serverEpoch('e2')]);
    const [cap] = unwrap(await storeC.captures('doc'));
    expect(cap).toBeDefined();

    // First claimant claims and crashes without writing.
    expect(unwrap(await storeC.claimCapture('doc', cap.id))).toBe(true);

    // After the stale-claim timeout, Tab D retakes and recovers the edit once.
    now += 61000;
    const freshD = makeTab(seedDoc([['shared base (e2)', 'b1']], true), true);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: freshD.binding,
        config: withIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        now: clock,
        stage: 'replay',
        store: storeD,
      }),
    );
    expect(countOccurrences(freshD.text(), marker)).toBe(1);
  });

  test('control: cap/quota refusal keeps source rows reachable for later recovery', async () => {
    const fake = createFakeIndexedDB();
    const {marker} = await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: loadedC.epoch,
      loaded: loadedC,
      persist: 'unsynced',
    });
    const sessionD = attachTab(tabD, storeD, {
      epoch: loadedD.epoch,
      loaded: loadedD,
      persist: 'unsynced',
    });

    // Quota refuses Tab C's moveIntoCapture.
    fake.setQuota(1);
    const vC = await sessionC.session.serverEpoch('e2');
    expect(vC.kind).toBe('moved');
    if (vC.kind === 'moved') {
      expect(vC.saved.ok).toBe(false);
      expect(vC.capture).not.toBeNull();
    }
    expect(unwrap(await storeC.captures('doc'))).toEqual([]);
    expect(unwrap(await storeC.slots('doc'))).toHaveLength(1);

    // Once space is freed, Tab D moves on and succeeds once.
    fake.setQuota(Infinity);
    const vD = await sessionD.session.serverEpoch('e2');
    expect(vD.kind === 'moved' && vD.saved.ok && vD.capture !== null).toBe(
      true,
    );
    expect(unwrap(await storeD.captures('doc'))).toHaveLength(1);

    const fresh = makeTab(seedDoc([['shared base (e2)']], false), false);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: fresh.binding,
        config: noIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store: storeD,
      }),
    );
    expect(countOccurrences(fresh.text(), marker)).toBe(1);
  });

  test('custom store without moveIntoCapture or captureSlot deduplicates restored sessions and preserves claims', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const wrapWithoutAtomic = (real: YOfflineStore): YOfflineStore => ({
      captures: key => real.captures(key),
      claimCapture: (key, id, opts) => real.claimCapture(key, id, opts),
      clear: (key, what) => real.clear(key, what),
      close: () => real.close(),
      deleteCapture: (key, id) => real.deleteCapture(key, id),
      keys: () => real.keys(),
      putCapture: c => real.putCapture(c),
      slot: (key, epoch) => {
        const inner = real.slot(key, epoch);
        return new Proxy(inner, {
          get(target, name) {
            if (name === 'moveIntoCapture') {
              return undefined;
            }
            const value: unknown = Reflect.get(target, name);
            return typeof value === 'function'
              ? (value as (...args: unknown[]) => unknown).bind(target)
              : value;
          },
        });
      },
      slots: key => real.slots(key),
    });
    const realA = await openStore(fake);
    const realB = await openStore(fake);
    const storeA = wrapWithoutAtomic(realA);
    const storeB = wrapWithoutAtomic(realB);
    const [loadedA, loadedB] = await Promise.all([
      loadYOffline({key: 'doc', store: storeA}).then(unwrap),
      loadYOffline({key: 'doc', store: storeB}).then(unwrap),
    ]);
    const tabA = makeTab(loadedA.state, false);
    const tabB = makeTab(loadedB.state, false);
    await tick();
    const sessionA = attachTab(tabA, storeA, {
      epoch: loadedA.epoch,
      loaded: loadedA,
      persist: 'unsynced',
    }).session;
    const sessionB = attachTab(tabB, storeB, {
      epoch: loadedB.epoch,
      loaded: loadedB,
      persist: 'unsynced',
    }).session;

    const vA = await sessionA.serverEpoch('e2');
    expect(vA.kind === 'moved' && vA.capture !== null).toBe(true);
    const [cap] = unwrap(await realA.captures('doc'));
    expect(unwrap(await realA.claimCapture('doc', cap.id))).toBe(true);

    const vB = await sessionB.serverEpoch('e2');
    expect(vB.kind === 'moved' && vB.capture === null).toBe(true);
    const capturesAfter = unwrap(await realA.captures('doc'));
    expect(capturesAfter).toHaveLength(1);
    expect(capturesAfter[0].claimed).toBe(true);
  });

  test('control: explicit store.clear racing moveOn never resurrects cleared copies', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: true,
    });
    const store = await openStore(fake);
    const loaded = unwrap(await loadYOffline({key: 'doc', store}));
    const tab = makeTab(loaded.state, true);
    await tick();
    const {session} = attachTab(tab, store, {
      epoch: loaded.epoch,
      loaded,
      persist: 'unsynced',
    });

    unwrap(await store.clear('doc', {captures: 'all', slots: 'all'}));
    const verdict = await session.serverEpoch('e2');
    expect(verdict.kind).toBe('moved');
    if (verdict.kind === 'moved') {
      expect(verdict.capture).toBeNull();
      expect(verdict.saved.ok).toBe(true);
    }
    expect(unwrap(await store.captures('doc'))).toEqual([]);
  });

  test('control: explicit store.clear racing claim never resurrects cleared copies', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: true,
    });
    const real = await openStore(fake);
    const fresh = makeTab(seedDoc([['shared base (e2)', 'b1']], true), true);
    await tick();
    const clearingAfterClaim: YOfflineStore = new Proxy(real, {
      get(target, name) {
        if (name === 'claimCapture') {
          return async (
            key: string,
            id: string,
            options?: {readonly retake?: {readonly claimedAt: number | null}},
          ) => {
            const result = await target.claimCapture(key, id, options);
            if (result.ok && result.value) {
              unwrap(await target.clear(key, {captures: 'all', slots: 'all'}));
            }
            return result;
          };
        }
        const value: unknown = Reflect.get(target, name);
        return typeof value === 'function'
          ? (value as (...args: unknown[]) => unknown).bind(target)
          : value;
      },
    });
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: fresh.binding,
        config: withIdsConfig,
        epoch: 'e2',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store: clearingAfterClaim,
      }),
    );
    expect(unwrap(await real.captures('doc'))).toEqual([]);
    expect(fresh.text()).toBe('shared base (e2)');
  });

  test('control: explicit store.clear racing claim without block ids or through copying putCapture wrapper never replays or resurrects', async () => {
    for (const withIds of [false, true]) {
      const fake = createFakeIndexedDB();
      await createClosedWriterSlot(fake, {
        persist: 'unsynced',
        withIds,
      });
      const real = await openStore(fake);
      const fresh = makeTab(
        seedDoc([['shared base (e2)', 'b1']], withIds),
        withIds,
      );
      await tick();
      const copyingClearingStore: YOfflineStore = {
        ...real,
        captureSlot: real.captureSlot?.bind(real),
        captures: real.captures.bind(real),
        claimCapture: async (key, id, options) => {
          const result = await real.claimCapture(key, id, options);
          if (result.ok && result.value) {
            unwrap(await real.clear(key, {captures: 'all', slots: 'all'}));
          }
          return result;
        },
        clear: real.clear.bind(real),
        close: real.close.bind(real),
        deleteCapture: real.deleteCapture.bind(real),
        keys: real.keys.bind(real),
        putCapture: capture => real.putCapture({...capture}),
        slot: real.slot.bind(real),
        slots: real.slots.bind(real),
      };
      unwrap(
        await recoverYOfflineEdits({
          autoReplay: 'none',
          binding: fresh.binding,
          config: withIds ? withIdsConfig : noIdsConfig,
          epoch: 'e2',
          key: 'doc',
          leftovers: QUOTE,
          stage: 'replay',
          store: copyingClearingStore,
        }),
      );
      expect(unwrap(await real.captures('doc'))).toEqual([]);
      expect(fresh.text()).toBe('shared base (e2)');
    }
  });

  for (const persist of ['document', 'unsynced', 'captures-only'] as const) {
    test(`review: peer update received after restore is never lost (${persist}, with writeDelay)`, async () => {
      const fake = createFakeIndexedDB();
      await createClosedWriterSlot(fake, {
        persist: 'unsynced',
        withIds: false,
      });
      const storeC = await openStore(fake);
      const storeD = await openStore(fake);
      const [loadedC, loadedD] = await Promise.all([
        loadYOffline({key: 'doc', store: storeC}).then(unwrap),
        loadYOffline({key: 'doc', store: storeD}).then(unwrap),
      ]);
      const tabC = makeTab(loadedC.state, false);
      const tabD = makeTab(loadedD.state, false);
      const peer = makeTab(loadedD.state, false);
      await tick();

      const sessionC = attachTab(tabC, storeC, {
        epoch: 'e1',
        loaded: loadedC,
        persist,
      }).session;
      const sessionD = trackVerdicts(
        attachYOfflineSession({
          binding: tabD.binding,
          compactAfter: 64,
          epoch: 'e1',
          key: 'doc',
          loaded: loadedD,
          offline: {persist, stage: 'persist', store: storeD},
          onError: () => {},
          stopSync: () => {},
          writeDelay: 100000,
        }),
      );
      cleanup.push(() => sessionD.dispose());

      // Remote peer adds PEER_NEW delivered only to D via 'provider'.
      peer.appendLine('PEER_NEW');
      Y.applyUpdate(tabD.doc, Y.encodeStateAsUpdate(peer.doc), 'provider');
      await tick();

      // C moves first and consumes the original closed writer's rows.
      await sessionC.serverEpoch('e2');
      // D then moves on: PEER_NEW must be captured, not skipped as duplicate.
      const verdictD = await sessionD.serverEpoch('e2');
      expect(verdictD.kind).toBe('moved');
      if (verdictD.kind === 'moved') {
        expect(verdictD.capture).not.toBeNull();
      }
      const recovered = await recoverIntoFreshDoc(fake, false);
      expect(countOccurrences(recovered, 'PEER_NEW')).toBe(1);
    });
  }

  test('review: peer deletion-only update received after restore or before attach is preserved', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    const peer = makeTab(loadedD.state, false);
    await tick();

    // Deletion-only peer edit applied BEFORE attachYOfflineSession on D.
    peer.editFirst('shared');
    Y.applyUpdate(
      tabD.doc,
      Y.encodeStateAsUpdate(peer.doc, Y.encodeStateVector(tabD.doc)),
      'provider',
    );
    await tick();

    const sessionC = attachTab(tabC, storeC, {
      epoch: 'e1',
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: 'e1',
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    await sessionC.serverEpoch('e2');
    const verdictD = await sessionD.serverEpoch('e2');
    expect(verdictD.kind).toBe('moved');
    if (verdictD.kind === 'moved') {
      expect(verdictD.capture).not.toBeNull();
    }
    expect(unwrap(await storeD.captures('doc'))).toHaveLength(2);
  });

  test('review: restored tab that types and flushes its own edit is never dropped when sibling captured original source', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const storeC = await openStore(fake);
    const storeD = await openStore(fake);
    const [loadedC, loadedD] = await Promise.all([
      loadYOffline({key: 'doc', store: storeC}).then(unwrap),
      loadYOffline({key: 'doc', store: storeD}).then(unwrap),
    ]);
    const tabC = makeTab(loadedC.state, false);
    const tabD = makeTab(loadedD.state, false);
    await tick();

    const sessionC = attachTab(tabC, storeC, {
      epoch: 'e1',
      loaded: loadedC,
      persist: 'unsynced',
    }).session;
    const sessionD = attachTab(tabD, storeD, {
      epoch: 'e1',
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    // Tab D makes its own edit and flushes so freeze() reports differs: false.
    tabD.appendLine('TAB_D_OWN_EDIT');
    unwrap(await sessionD.flush());

    await sessionC.serverEpoch('e2');
    const verdictD = await sessionD.serverEpoch('e2');
    expect(verdictD.kind).toBe('moved');
    if (verdictD.kind === 'moved') {
      expect(verdictD.capture).not.toBeNull();
    }
    const recovered = await recoverIntoFreshDoc(fake, false);
    expect(countOccurrences(recovered, 'TAB_D_OWN_EDIT')).toBe(1);
  });

  test('review: ordinary public slot.moveIntoCapture with an existing id still replaces it', async () => {
    const fake = createFakeIndexedDB();
    const store = await openStore(fake);
    const firstState = seedDoc([['FIRST']], false);
    const secondState = seedDoc([['SECOND']], false);
    const existing: YOfflineCapture = {
      base: null,
      capturedAt: 1,
      claimed: false,
      differs: false,
      epoch: 'e1',
      id: 'stable-id',
      json: null,
      key: 'doc',
      reason: 'stale',
      state: firstState,
      text: null,
    };
    unwrap(await store.putCapture(existing));
    const slot = store.slot('doc', 'e1');
    unwrap(await slot.append(secondState));
    unwrap(
      await slot.moveIntoCapture!({
        ...existing,
        capturedAt: 2,
        state: secondState,
      }),
    );
    slot.close();
    const captures = unwrap(await store.captures('doc'));
    expect(captures).toHaveLength(1);
    const text = readYState(captures[0].state, noIdsConfig, () =>
      $getRoot().getTextContent(),
    );
    expect(text).toContain('SECOND');
    expect(text).not.toContain('FIRST');
  });

  test('review: dedup skip reconciles byte-limit accounting after concurrent append', async () => {
    // Measure exact bytes of the closed writer row and capture first so we can
    // set a tight bytesPerKey that fails if the skip branch leaves cached bytes stale.
    const measureFake = createFakeIndexedDB();
    await createClosedWriterSlot(measureFake, {
      locks: null,
      persist: 'unsynced',
      withIds: false,
    });
    const measureStore = await openStore(measureFake, {locks: null});
    const measureLoaded = unwrap(
      await loadYOffline({key: 'doc', store: measureStore}),
    );
    const measureTab = makeTab(measureLoaded.state, false);
    await tick();
    const measureSession = attachTab(measureTab, measureStore, {
      epoch: 'e1',
      loaded: measureLoaded,
      persist: 'unsynced',
    }).session;
    const measureVerdict = await measureSession.serverEpoch('e2');
    expect(measureVerdict.kind).toBe('moved');
    const [measuredCap] = unwrap(await measureStore.captures('doc'));
    const capBytes =
      measuredCap.state.byteLength +
      (measuredCap.base === null ? 0 : measuredCap.base.byteLength) +
      (measuredCap.text === null ? 0 : measuredCap.text.length * 2) +
      (measuredCap.json === null
        ? 0
        : JSON.stringify(measuredCap.json).length * 2);

    const d = new Y.Doc();
    d.get('m').setAttr('k', 'v'.repeat(64));
    const extraBytes = Y.encodeStateAsUpdate(d);
    const L = extraBytes.byteLength;
    d.destroy();

    const fake = createFakeIndexedDB();
    const setupStore = await openStore(fake, {locks: null});
    const w1 = setupStore.slot('doc', 'e1');
    unwrap(await w1.append(measureLoaded.state!));
    w1.close();
    setupStore.close();

    // Exact ceiling: capture + slot row (state) + one extra row (L).
    // Once the dedup-skip branch deletes the stale slot row, one more row of
    // size <= slotRowBytes fits and MUST succeed (fails if sizes cache is stale).
    const slotRowBytes = measureLoaded.state!.byteLength;
    const ceiling = capBytes + slotRowBytes + L;
    const store = await openStore(fake, {
      limits: {bytesPerKey: ceiling},
      locks: null,
    });
    const loaded1 = unwrap(await loadYOffline({key: 'doc', store}));
    const loaded2 = unwrap(await loadYOffline({key: 'doc', store}));
    const tab1 = makeTab(loaded1.state, false);
    const tab2 = makeTab(loaded2.state, false);
    await tick();
    const s1 = attachTab(tab1, store, {
      epoch: 'e1',
      loaded: loaded1,
      persist: 'unsynced',
    }).session;
    const s2 = attachTab(tab2, store, {
      epoch: 'e1',
      loaded: loaded2,
      persist: 'unsynced',
    }).session;

    // First tab captures (under locks: null, w1's slot row stays; total = capBytes + slotRowBytes).
    const v1 = await s1.serverEpoch('e2');
    expect(v1.kind).toBe('moved');
    expect(v1.kind === 'moved' && v1.saved.ok).toBe(true);

    // Concurrent append (re-populates sizes cache to capBytes + slotRowBytes + L = ceiling)
    // alongside s2's duplicate-source move (hits existing-capture skip and deletes w1's row).
    const other = store.slot('doc', 'e2');
    const [app1, v2] = await Promise.all([
      other.append(extraBytes),
      s2.serverEpoch('e2'),
    ]);
    expect(app1.ok).toBe(true);
    expect(v2.kind).toBe('moved');
    expect(v2.kind === 'moved' && v2.saved.ok).toBe(true);

    // Actual stored bytes <= capBytes + L (well below ceiling because slotRowBytes >= L).
    // A second append of size <= slotRowBytes must succeed, proving cache was invalidated.
    expect(L).toBeLessThanOrEqual(slotRowBytes);
    const app2 = await other.append(extraBytes);
    expect(app2.ok).toBe(true);
    other.close();
  });

  test('review: overlapping closed sources (W1 and W1+W2) capture each writer once without duplicating W1', async () => {
    const fake = createFakeIndexedDB();
    const baseState = seedDoc([['shared base']], false);
    // W1 writes W1_MARKER and closes.
    {
      const store1 = await openStore(fake);
      const tab1 = makeTab(baseState, false);
      await tick();
      const s1 = attachTab(tab1, store1, {
        epoch: 'e1',
        loaded: null,
        persist: 'unsynced',
      }).session;
      await markSynced(s1);
      tab1.appendLine('W1_MARKER');
      unwrap(await s1.flush());
      s1.dispose();
      store1.close();
      await tick();
    }
    // Tab C loads W1.
    const storeC = await openStore(fake);
    const loadedC = unwrap(await loadYOffline({key: 'doc', store: storeC}));
    const tabC = makeTab(loadedC.state, false);
    await tick();
    const sessionC = attachTab(tabC, storeC, {
      epoch: 'e1',
      loaded: loadedC,
      persist: 'unsynced',
    }).session;

    // Independent W2 writes W2_MARKER at the same epoch and closes.
    {
      const store2 = await openStore(fake);
      const tab2 = makeTab(baseState, false);
      await tick();
      const s2 = attachTab(tab2, store2, {
        epoch: 'e1',
        loaded: null,
        persist: 'unsynced',
      }).session;
      await markSynced(s2);
      tab2.appendLine('W2_MARKER');
      unwrap(await s2.flush());
      s2.dispose();
      store2.close();
      await tick();
    }
    // Tab D loads W1 + W2.
    const storeD = await openStore(fake);
    const loadedD = unwrap(await loadYOffline({key: 'doc', store: storeD}));
    const tabD = makeTab(loadedD.state, false);
    await tick();
    const sessionD = attachTab(tabD, storeD, {
      epoch: 'e1',
      loaded: loadedD,
      persist: 'unsynced',
    }).session;

    // C moves first (captures W1), then D moves (must rebuild capture for W2 only).
    await sessionC.serverEpoch('e2');
    await sessionD.serverEpoch('e2');
    const captures = unwrap(await storeD.captures('doc'));
    expect(captures).toHaveLength(2);

    const recovered = await recoverIntoFreshDoc(fake, false);
    expect(countOccurrences(recovered, 'W1_MARKER')).toBe(1);
    expect(countOccurrences(recovered, 'W2_MARKER')).toBe(1);
  });

  test('review: adopt(epoch) + compaction + epoch move keeps restored closed-writer edits', async () => {
    const fake = createFakeIndexedDB();
    const baseState = seedDoc([['shared base', 'b1']], false);
    {
      const store1 = await openStore(fake);
      const w = makeTab(baseState, false);
      await tick();
      const s1 = attachTab(w, store1, {
        epoch: null,
        loaded: null,
        persist: 'document',
      }).session;
      unwrap(await s1.flush());
      w.appendLine('ADOPT_COMPACT_MARKER');
      unwrap(await s1.flush());
      w.appendLine('ADOPT_COMPACT_SECOND');
      unwrap(await s1.flush());
      s1.dispose();
      store1.close();
      await tick();
    }
    const storeB = await openStore(fake);
    const loadedB = unwrap(await loadYOffline({key: 'doc', store: storeB}));
    const tabB = makeTab(loadedB.state, false);
    const peer = makeTab(loadedB.state, false);
    await tick();
    const sessionB = trackVerdicts(
      attachYOfflineSession({
        binding: tabB.binding,
        compactAfter: 1,
        epoch: loadedB.epoch,
        key: 'doc',
        loaded: loadedB,
        offline: {persist: 'document', stage: 'persist', store: storeB},
        onError: () => {},
        stopSync: () => {},
      }),
    );
    cleanup.push(() => sessionB.dispose());

    // Adopt null -> e1, receive a peer update and flush (triggers compaction),
    // then move e1 -> e2.
    const adopted = await sessionB.serverEpoch('e1');
    expect(adopted.kind).toBe('same');
    peer.appendLine('PEER_AFTER_ADOPT');
    Y.applyUpdate(tabB.doc, Y.encodeStateAsUpdate(peer.doc), 'provider');
    unwrap(await sessionB.flush());
    const moved = await sessionB.serverEpoch('e2');
    expect(moved.kind).toBe('moved');
    if (moved.kind === 'moved') {
      expect(moved.capture).not.toBeNull();
    }
    const recovered = await recoverIntoFreshDoc(fake, false);
    expect(countOccurrences(recovered, 'ADOPT_COMPACT_MARKER')).toBe(1);
    expect(countOccurrences(recovered, 'PEER_AFTER_ADOPT')).toBe(1);
  });

  test('review: persist document clean restore fits under 1.5x bytesPerKey on first update', async () => {
    const fake = createFakeIndexedDB();
    const baseState = seedDoc([['shared base '.repeat(200), 'b1']], false);
    {
      const store1 = await openStore(fake);
      const w = makeTab(baseState, false);
      await tick();
      const s1 = attachTab(w, store1, {
        epoch: 'e1',
        loaded: null,
        persist: 'document',
      }).session;
      await markSynced(s1);
      unwrap(await s1.flush());
      s1.dispose();
      store1.close();
      await tick();
    }
    const errors: YOfflineError[] = [];
    const store2 = await openStore(fake, {
      limits: {bytesPerKey: Math.floor(baseState.byteLength * 1.5)},
    });
    const loaded = unwrap(await loadYOffline({key: 'doc', store: store2}));
    expect(loaded.hasUnsyncedEdits).toBe(false);
    const tab2 = makeTab(loaded.state, false);
    await tick();
    const s2 = trackVerdicts(
      attachYOfflineSession({
        binding: tab2.binding,
        compactAfter: 64,
        epoch: 'e1',
        key: 'doc',
        loaded,
        offline: {persist: 'document', stage: 'persist', store: store2},
        onError: error => errors.push(error),
        stopSync: () => {},
      }),
    );
    cleanup.push(() => s2.dispose());
    unwrap(await s2.flush());
    tab2.appendLine('small edit');
    unwrap(await s2.flush());
    expect(errors).toEqual([]);
  });

  test('review: wrapper hiding moveIntoCapture cannot overwrite an already-claimed capture', async () => {
    const fake = createFakeIndexedDB();
    await createClosedWriterSlot(fake, {
      persist: 'unsynced',
      withIds: false,
    });
    const real = await openStore(fake);
    const [loadedA, loadedB] = await Promise.all([
      loadYOffline({key: 'doc', store: real}).then(unwrap),
      loadYOffline({key: 'doc', store: real}).then(unwrap),
    ]);
    const tabA = makeTab(loadedA.state, false);
    const tabB = makeTab(loadedB.state, false);
    await tick();

    let pauseB!: () => void;
    let bPaused!: () => void;
    const waitBPaused = new Promise<void>(r => (bPaused = r));
    const waitResumeB = new Promise<void>(r => (pauseB = r));

    const hideMove = (pausePut: boolean): YOfflineStore => ({
      captures: real.captures.bind(real),
      claimCapture: real.claimCapture.bind(real),
      clear: real.clear.bind(real),
      close: real.close.bind(real),
      deleteCapture: real.deleteCapture.bind(real),
      keys: real.keys.bind(real),
      putCapture: async capture => {
        if (pausePut) {
          bPaused();
          await waitResumeB;
        }
        return real.putCapture(capture);
      },
      slot: (key, epoch) => {
        const s = real.slot(key, epoch);
        return {
          adopt: s.adopt.bind(s),
          append: s.append.bind(s),
          close: s.close.bind(s),
          compact: s.compact.bind(s),
          confirm: s.confirm.bind(s),
          discard: s.discard.bind(s),
          epoch: s.epoch,
          key: s.key,
          load: s.load.bind(s),
          rowsSinceCompaction: s.rowsSinceCompaction,
        };
      },
      slots: real.slots.bind(real),
    });

    const storeA = hideMove(false);
    const storeB = hideMove(true);
    const loadedA2: YOfflineLoaded = {
      ...loadedA,
      slot: loadedA.slot === null ? null : storeA.slot('doc', 'e1'),
    };
    const loadedB2: YOfflineLoaded = {
      ...loadedB,
      slot: loadedB.slot === null ? null : storeB.slot('doc', 'e1'),
    };
    const sessionA = attachTab(tabA, storeA, {
      epoch: 'e1',
      loaded: loadedA2,
      persist: 'unsynced',
    }).session;
    const sessionB = attachTab(tabB, storeB, {
      epoch: 'e1',
      loaded: loadedB2,
      persist: 'unsynced',
    }).session;

    // B starts moving and pauses right before putCapture (after its captures check).
    const moveB = sessionB.serverEpoch('e2');
    await waitBPaused;
    // A moves and claims the capture.
    await sessionA.serverEpoch('e2');
    const [capA] = unwrap(await real.captures('doc'));
    expect(unwrap(await real.claimCapture('doc', capA.id))).toBe(true);
    // Resume B: built-in Store.putCapture insert-if-absent must NOT reset claimed to false.
    pauseB();
    await moveB;

    const after = unwrap(await real.captures('doc'));
    expect(after).toHaveLength(1);
    expect(after[0].claimed).toBe(true);
  });

  test('review: distinct closed writers captured via captureSlot get distinct deterministic ids', async () => {
    const fake = createFakeIndexedDB();
    const baseState = seedDoc([['shared base']], false);
    for (const [epoch, marker] of [
      ['e1', 'CLOSED_ONE'],
      ['e2', 'CLOSED_TWO'],
    ] as const) {
      const store = await openStore(fake, {locks: null});
      const tab = makeTab(baseState, false);
      await tick();
      const s = attachTab(tab, store, {
        epoch,
        loaded: null,
        persist: 'unsynced',
      }).session;
      await markSynced(s);
      tab.appendLine(marker);
      unwrap(await s.flush());
      s.dispose();
      store.close();
      await tick();
    }
    const store = await openStore(fake, {locks: null});
    const fresh = makeTab(seedDoc([['shared base (e3)']], false), false);
    await tick();
    unwrap(
      await recoverYOfflineEdits({
        autoReplay: 'none',
        binding: fresh.binding,
        config: noIdsConfig,
        epoch: 'e3',
        key: 'doc',
        leftovers: QUOTE,
        stage: 'replay',
        store,
      }),
    );
    expect(countOccurrences(fresh.text(), 'CLOSED_ONE')).toBe(1);
    expect(countOccurrences(fresh.text(), 'CLOSED_TWO')).toBe(1);
  });

  for (const persist of ['document', 'unsynced'] as const) {
    test(`review: partially consumed incremental writer rows are never dropped (${persist})`, async () => {
      const fake = createFakeIndexedDB();
      const baseState = seedDoc([['shared base']], false);
      // Closed writer W1 writes W1_MARKER.
      {
        const storeW1 = await openStore(fake);
        const tabW1 = makeTab(baseState, false);
        await tick();
        const sW1 = attachTab(tabW1, storeW1, {
          epoch: 'e1',
          loaded: null,
          persist,
        }).session;
        await markSynced(sW1);
        tabW1.appendLine('W1_MARKER');
        unwrap(await sW1.flush());
        sW1.dispose();
        storeW1.close();
        await tick();
      }
      // 1. Live Tab L opens, makes first edit L_ONE (stays open).
      const storeL = await openStore(fake);
      const tabL = makeTab(baseState, false);
      await tick();
      const sessionL = attachTab(tabL, storeL, {
        epoch: 'e1',
        loaded: null,
        persist,
      }).session;
      await markSynced(sessionL);
      tabL.appendLine('L_ONE');
      unwrap(await sessionL.flush());

      // 2. Tab B restores slot while L is still live (loads W1 + L_ONE).
      const storeB = await openStore(fake);
      const loadedB = unwrap(await loadYOffline({key: 'doc', store: storeB}));
      const tabB = makeTab(loadedB.state, false);
      await tick();
      const sessionB = attachTab(tabB, storeB, {
        epoch: 'e1',
        loaded: loadedB,
        persist,
      }).session;

      // 3. L appends incremental delta L_TWO (depends on L_ONE) and closes.
      tabL.appendLine('L_TWO');
      unwrap(await sessionL.flush());
      sessionL.dispose();
      storeL.close();
      await tick();

      // 4. Tab A restores slot (loads W1 + L_ONE + L_TWO). Neither B nor A edits.
      const storeA = await openStore(fake);
      const loadedA = unwrap(await loadYOffline({key: 'doc', store: storeA}));
      const tabA = makeTab(loadedA.state, false);
      await tick();
      const sessionA = attachTab(tabA, storeA, {
        epoch: 'e1',
        loaded: loadedA,
        persist,
      }).session;

      // 5. B moves (deletes W1 and L_ONE since L is now closed), then A moves.
      await sessionB.serverEpoch('e2');
      const vA = await sessionA.serverEpoch('e2');
      expect(vA.kind).toBe('moved');
      expect(vA.kind === 'moved' && vA.saved.ok).toBe(true);

      const recovered = await recoverIntoFreshDoc(fake, false);
      expect(recovered).toContain('W1_MARKER');
      expect(recovered).toContain('L_ONE');
      expect(recovered).toContain('L_TWO');
    });
  }
});
