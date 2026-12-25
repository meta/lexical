/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Wiring for the size tests that apply one Yjs transaction changing thousands
// of paragraphs. Headless peers are wired directly with the exported
// `@lexical/yjs` APIs: `makePeer` uses the v1 binding, the way
// `useYjsCollaboration` does, and `makePeerV2` uses the experimental v2
// binding. Updates are applied with `Y.applyUpdate`. The tests run in the
// `unit-size` project because a worker thread's larger stack hides the
// overflow.

import {
  type Binding,
  type BindingV2,
  createBinding,
  createBindingV2__EXPERIMENTAL,
  type Provider,
  syncLexicalUpdateToYjs,
  syncLexicalUpdateToYjsV2__EXPERIMENTAL,
  syncYjsChangesToLexical,
  syncYjsChangesToLexicalV2__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  createEditor,
  type LexicalEditor,
} from 'lexical';
import * as Y from 'yjs';

// Enough paragraphs to overflow the stack of a Node main thread (where the
// `unit-size` project runs each file) without the fix, with room to spare:
// a fresh process starts overflowing somewhere past 3,000, and the threshold
// rises once V8 has optimized Yjs's cleanup path or if frame sizes change.
export const N = 10000;

class Awareness {
  clientID: number;
  states = new Map<number, unknown>();
  constructor(clientID: number, name: string) {
    this.clientID = clientID;
    this.states.set(clientID, {
      anchorPos: null,
      awarenessData: {},
      color: '#000',
      focusPos: null,
      focusing: false,
      name,
    });
  }
  getLocalState() {
    return this.states.get(this.clientID) ?? null;
  }
  setLocalState(s: unknown) {
    if (s == null) {
      this.states.delete(this.clientID);
    } else {
      this.states.set(this.clientID, s);
    }
  }
  setLocalStateField(field: string, value: unknown) {
    this.setLocalState({...(this.getLocalState() as object), [field]: value});
  }
  getStates() {
    return this.states;
  }
  on() {}
  off() {}
}

function makeProvider(awareness: Awareness): Provider {
  return {
    awareness,
    connect: () => {},
    disconnect: () => {},
    off: () => {},
    on: () => {},
  } as unknown as Provider;
}

export type Peer = {
  binding: Binding;
  doc: Y.Doc;
  editor: LexicalEditor;
};

export function makePeer(name: string, clientID: number): Peer {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  const editor = createEditor({
    namespace: name,
    onError: (e: Error) => {
      throw e;
    },
  });
  const provider = makeProvider(new Awareness(doc.clientID, name));
  const binding = createBinding(
    editor,
    provider,
    'main',
    doc,
    new Map([['main', doc]]),
  );
  binding.root.getSharedType().observeDeep((events, transaction) => {
    if (transaction.origin !== binding) {
      syncYjsChangesToLexical(
        binding,
        provider,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        events as any,
        transaction.origin instanceof Y.UndoManager,
      );
    }
  });
  editor.registerUpdateListener(
    ({
      prevEditorState,
      editorState,
      dirtyLeaves,
      dirtyElements,
      normalizedNodes,
      tags,
    }) => {
      syncLexicalUpdateToYjs(
        binding,
        provider,
        prevEditorState,
        editorState,
        dirtyElements,
        dirtyLeaves,
        normalizedNodes,
        tags,
      );
    },
  );
  return {binding, doc, editor};
}

export type PeerV2 = {
  binding: BindingV2;
  doc: Y.Doc;
  editor: LexicalEditor;
};

export function makePeerV2(name: string, clientID: number): PeerV2 {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  const editor = createEditor({
    namespace: name,
    onError: (e: Error) => {
      throw e;
    },
  });
  const provider = makeProvider(new Awareness(doc.clientID, name));
  const binding = createBindingV2__EXPERIMENTAL(
    editor,
    'main',
    doc,
    new Map([['main', doc]]),
  );
  binding.root.observeDeep((events, transaction) => {
    if (transaction.origin !== binding) {
      syncYjsChangesToLexicalV2__EXPERIMENTAL(
        binding,
        provider,
        events,
        transaction,
        transaction.origin instanceof Y.UndoManager,
      );
    }
  });
  editor.registerUpdateListener(
    ({
      prevEditorState,
      editorState,
      dirtyLeaves,
      dirtyElements,
      normalizedNodes,
      tags,
    }) => {
      syncLexicalUpdateToYjsV2__EXPERIMENTAL(
        binding,
        provider,
        prevEditorState,
        editorState,
        dirtyElements,
        dirtyLeaves,
        normalizedNodes,
        tags,
      );
    },
  );
  return {binding, doc, editor};
}

type AnyPeer = Pick<Peer, 'doc' | 'editor'>;

export function update(peer: AnyPeer, fn: () => void) {
  peer.editor.update(fn, {discrete: true});
}

export function appendParagraphs(peer: AnyPeer, count: number) {
  update(peer, () => {
    const root = $getRoot();
    for (let i = 0; i < count; i++) {
      root.append($createParagraphNode().append($createTextNode(`p${i}`)));
    }
  });
}

export function setEveryParagraphText(
  peer: AnyPeer,
  text: (i: number) => string,
) {
  update(peer, () => {
    $getRoot()
      .getChildren()
      .forEach((paragraph, i) => {
        const textNode = $isElementNode(paragraph)
          ? paragraph.getFirstChild()
          : null;
        if ($isTextNode(textNode)) {
          textNode.setTextContent(text(i));
        }
      });
  });
}

export function textContent(peer: AnyPeer): string {
  return peer.editor.read(() => $getRoot().getTextContent());
}

export function countUpdateEvents(peer: AnyPeer, fn: () => void): number {
  let count = 0;
  const onUpdate = () => {
    count++;
  };
  peer.doc.on('update', onUpdate);
  try {
    fn();
  } finally {
    peer.doc.off('update', onUpdate);
  }
  return count;
}

export function applyDiff(from: AnyPeer, to: AnyPeer) {
  Y.applyUpdate(
    to.doc,
    Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)),
  );
}
