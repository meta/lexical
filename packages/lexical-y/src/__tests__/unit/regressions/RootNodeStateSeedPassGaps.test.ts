/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node

// Root NodeState (D141) cases from the sixth round of an independent
// review: a root NodeState item integrated past a gap in its client's
// clocks (client 1, the seed's first pass id, and another), and the seed's
// id against a control without the item, trailing or between other items,
// with and without a gap.

import * as Y from '@y/y';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $setState,
  createEditor,
  createState,
} from 'lexical';
import {expect, test} from 'vitest';

import {createYDoc, YBinding} from '../../..';
import {NODES} from '../../utils/harness';

const late = createState('review_r6_late', {
  parse: (v: unknown) => (typeof v === 'string' ? v : ''),
});
const $text = () => $getRoot().getTextContent();
const rootOf = (doc: Y.Doc) => doc.get('app').getAttr('root') as Y.Node;
function client(doc: ReturnType<typeof createYDoc>) {
  const editor = createEditor({
    nodes: NODES,
    onError: e => {
      throw e;
    },
    onWarn: () => {},
  });
  const binding = new YBinding(editor, doc, {
    onStatus: null,
    root: rootOf(doc),
    schemaVersion: 1,
  });
  binding.start();
  editor.update(
    () =>
      $getRoot().append($createParagraphNode().append($createTextNode('one'))),
    {discrete: true},
  );
  return {binding, editor};
}

for (const gc of [false, true]) {
  test.each([1, 901])(
    `integrated root metadata after a gap under client %d does not change the content seed (gc ${gc})`,
    writerId => {
      const base = createYDoc(null, {gc});
      base.clientID = 51;
      base.get('app').setAttr('root', new Y.Node('nested'));
      const baseBytes = Y.encodeStateAsUpdate(base);
      const docA = createYDoc(baseBytes, {gc});
      docA.clientID = writerId;
      const a = client(docA);
      a.binding.initialize();
      docA.get('app-info').setAttr('value', 'unrelated'); // clock 0, delivered later
      const before = Y.encodeStateVector(docA);
      a.editor.update(() => $setState($getRoot(), late, 'later'), {
        discrete: true,
      });
      const early = Y.encodeStateAsUpdate(docA, before);
      expect(rootOf(docA)._map.get('s:review_r6_late')?.id).toMatchObject({
        client: writerId,
        clock: 1,
      });

      const docB = createYDoc(baseBytes, {gc});
      docB.clientID = 53;
      Y.applyUpdate(docB, early);
      expect(docB.store.pendingStructs).toBeNull();
      expect(docB.store.skips.clients.has(writerId)).toBe(true);
      expect(rootOf(docB).getAttr('s:review_r6_late')).toBe('later');
      expect(rootOf(docB).getAttr('lexical-y:4')).toBeUndefined();
      const b = client(docB);
      b.binding.initialize();
      const ua = Y.encodeStateAsUpdate(docA);
      const ub = Y.encodeStateAsUpdate(docB);
      Y.applyUpdate(docB, ua);
      Y.applyUpdate(docA, ub);
      expect(a.editor.getEditorState().read($text)).toBe('one');
      expect(b.editor.getEditorState().read($text)).toBe('one');
    },
  );
}

// The seed's id against a control: the same document without the root
// NodeState item. Client 1 (the id the seed's first pass writes under) and
// another id; the root NodeState item last of its client's structs or
// between two items of another type; its client's earlier structs
// delivered or not (a gap, which @y/y integrates past).
for (const gc of [false, true]) {
  for (const writerId of [1, 901]) {
    for (const shape of ['trailing', 'interleaved'] as const) {
      for (const gap of [false, true]) {
        test(`the seed's id ignores a root NodeState item: client ${writerId}, ${shape}, gap ${gap} (gc ${gc})`, () => {
          const base = createYDoc(null, {gc});
          base.clientID = 51;
          base.get('app').setAttr('root', new Y.Node('nested'));
          const bytes = Y.encodeStateAsUpdate(base);
          const writer = createYDoc(bytes, {gc: false});
          writer.clientID = writerId;
          const steps: Uint8Array[] = [];
          const step = (fn: () => void) => {
            const sv = Y.encodeStateVector(writer);
            fn();
            steps.push(Y.encodeStateAsUpdate(writer, sv));
          };
          step(() => writer.get('app-info').setAttr('first', 1 as never));
          step(() =>
            rootOf(writer).setAttr('s:review_r6_late', 'late' as never),
          );
          if (shape === 'interleaved') {
            step(() => writer.get('app-info').setAttr('after', 2 as never));
          }
          const [first, meta, after] = steps;
          const seedId = (withMeta: boolean) => {
            const doc = createYDoc(bytes, {gc});
            doc.clientID = 53;
            if (!gap) {
              Y.applyUpdate(doc, first);
            }
            if (withMeta) {
              Y.applyUpdate(doc, meta);
            }
            if (after !== undefined) {
              Y.applyUpdate(doc, after);
            }
            const before = new Set(doc.store.clients.keys());
            client(doc).binding.initialize();
            return [...doc.store.clients.keys()].find(
              k =>
                !before.has(k) &&
                doc.store.clients
                  .get(k)!
                  .some(
                    st =>
                      st instanceof Y.Item &&
                      (st.content as {str?: string}).str === 'one',
                  ),
            );
          };
          const control = seedId(false);
          expect(control).toBeDefined();
          expect(seedId(true)).toBe(control);
        });
      }
    }
  }
}

// The same against a control, with root NodeState items deleted or
// overwritten: the control holds the structs after them (a full state of
// their client, which carries their deletes) or nothing of their client.
for (const gc of [false, true]) {
  for (const writerId of [1, 901]) {
    for (const shape of ['trailing', 'interleaved'] as const) {
      for (const change of ['deleted', 'overwritten'] as const) {
        test(`the seed's id ignores ${change} root NodeState items: client ${writerId}, ${shape} (gc ${gc})`, () => {
          const base = createYDoc(null, {gc});
          base.clientID = 51;
          base.get('app').setAttr('root', new Y.Node('nested'));
          const bytes = Y.encodeStateAsUpdate(base);
          const writer = createYDoc(bytes, {gc: false});
          writer.clientID = writerId;
          const sv0 = Y.encodeStateVector(writer);
          rootOf(writer).setAttr('s:review_r6_late', 'first' as never);
          if (change === 'deleted') {
            rootOf(writer).deleteAttr('s:review_r6_late');
          } else {
            rootOf(writer).setAttr('s:review_r6_late', 'second' as never);
          }
          const sv1 = Y.encodeStateVector(writer);
          if (shape === 'interleaved') {
            writer.get('app-info').setAttr('after', 2 as never);
          }
          const all = Y.encodeStateAsUpdate(writer, sv0);
          const rest = Y.encodeStateAsUpdate(writer, sv1);
          const seedId = (update: Uint8Array | null) => {
            const doc = createYDoc(bytes, {gc});
            doc.clientID = 53;
            if (update !== null) {
              Y.applyUpdate(doc, update);
            }
            const before = new Set(doc.store.clients.keys());
            client(doc).binding.initialize();
            return [...doc.store.clients.keys()].find(
              k =>
                !before.has(k) &&
                doc.store.clients
                  .get(k)!
                  .some(
                    st =>
                      st instanceof Y.Item &&
                      (st.content as {str?: string}).str === 'one',
                  ),
            );
          };
          const control = seedId(shape === 'interleaved' ? rest : null);
          expect(control).toBeDefined();
          expect(seedId(all)).toBe(control);
        });
      }
    }
  }
}
