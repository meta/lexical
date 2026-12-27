/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// A headless collaboration harness for list items that hold blocks: each
// peer is an extension-built editor with a v1 or v2 @lexical/yjs binding,
// wired the way the React collaboration plugins wire it, on its own Y.Doc.
// A peer is either an inline-item client (the default `ListItemNode`) or a
// block-item client (`ListItemBlocksExtension`), with or without
// `NodeStructureExtension`. Peers exchange state-vector diffs only when
// `sync()` or `deliver()` is called, so tests decide which edits are
// concurrent.

import {
  buildEditorFromExtensions,
  type LexicalEditorWithDispose,
  NodeStructureExtension,
} from '@lexical/extension';
import {ListExtension, ListItemBlocksExtension} from '@lexical/list';
import {RichTextExtension} from '@lexical/rich-text';
import {
  type BaseBinding,
  type Binding,
  type BindingV2,
  createBindingV2__EXPERIMENTAL,
  createUndoManager,
  createYjsBinding,
  type Provider,
  syncLexicalUpdateToYjs,
  syncLexicalUpdateToYjsV2__EXPERIMENTAL,
  syncYjsChangesToLexical,
  syncYjsChangesToLexicalV2__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $getRoot,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  type AnyLexicalExtension,
  COLLABORATION_TAG,
  HISTORIC_TAG,
  type LexicalNode,
  SKIP_COLLAB_TAG,
} from 'lexical';
import {
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
  Map as YMap,
  UndoManager,
  XmlElement,
  XmlText,
} from 'yjs';

export type CollabVersion = 1 | 2;

const REMOTE = 'remote';

function createStubProvider(): Provider {
  const awareness = {
    getLocalState: () => null,
    getStates: () => new Map(),
    off: () => {},
    on: () => {},
    setLocalState: () => {},
    setLocalStateField: () => {},
  };
  return {
    awareness,
    connect: () => {},
    disconnect: () => {},
    off: () => {},
    on: () => {},
  } as unknown as Provider;
}

export interface PeerOptions {
  /** A block-item client (`ListItemBlocksExtension`). */
  blocks?: boolean;
  /** Enforce node structure (`NodeStructureExtension`). */
  structure?: boolean;
  /** The Y.Doc client id (decides the order of concurrent inserts). */
  clientID?: number;
  /** More extensions. */
  extensions?: AnyLexicalExtension[];
}

/** A compact text form of a node: `type(children)` or `"text"`. */
export function $describe(node: LexicalNode): string {
  if ($isTextNode(node)) {
    return JSON.stringify(node.getTextContent());
  }
  if ($isLineBreakNode(node)) {
    return 'br';
  }
  if ($isElementNode(node)) {
    return `${node.getType()}(${node.getChildren().map($describe).join(' ')})`;
  }
  return node.getType();
}

/** A compact text form of a shared type, v1 or v2. */
export function describeShared(type: unknown): string {
  if (type instanceof XmlText) {
    const delta = type.toDelta() as {
      insert: string | XmlText | XmlElement | YMap<unknown>;
    }[];
    const name = type.getAttribute('__type');
    const parts: string[] = [];
    for (const {insert} of delta) {
      if (typeof insert === 'string') {
        parts.push(JSON.stringify(insert));
      } else if (insert instanceof YMap) {
        const t = insert.get('__type');
        if (t !== 'text') {
          parts.push(String(t));
        }
      } else {
        parts.push(describeShared(insert));
      }
    }
    return name === undefined ? parts.join(' ') : `${name}(${parts.join(' ')})`;
  }
  if (type instanceof XmlElement) {
    const name = type.nodeName === 'UNDEFINED' ? 'root' : type.nodeName;
    const typeAttr = type.getAttribute('__type');
    if (typeAttr !== undefined && type.length === 0) {
      return String(typeAttr);
    }
    return `${name}(${type
      .toArray()
      .map(child => describeShared(child))
      .join(' ')})`;
  }
  return '?';
}

/** Tags the updates a test makes through {@link Peer.update}. */
export const PEER_UPDATE_TAG = 'test-peer-update';

export class Peer {
  readonly name: string;
  readonly version: CollabVersion;
  readonly doc: Doc;
  readonly editor: LexicalEditorWithDispose;
  readonly binding: BaseBinding;
  readonly undoManager: UndoManager;
  online = true;
  /** Yjs updates this peer produced (not received). */
  localYjsUpdates = 0;
  /** Yjs updates this peer produced while applying a remote change. */
  reactiveYjsUpdates = 0;
  private applyingRemote = false;
  private readonly cleanup: () => void;

  constructor(name: string, version: CollabVersion, options: PeerOptions = {}) {
    this.name = name;
    this.version = version;
    this.doc = new Doc({gc: false});
    this.doc.clientID = options.clientID ?? 1000 + name.charCodeAt(0);
    this.editor = buildEditorFromExtensions({
      $initialEditorState: null,
      dependencies: [
        RichTextExtension,
        ListExtension,
        ...(options.blocks ? [ListItemBlocksExtension] : []),
        ...(options.structure ? [NodeStructureExtension] : []),
        ...(options.extensions || []),
      ],
      name: `[collab-${name}]`,
      onError: error => {
        throw error;
      },
    });
    const provider = createStubProvider();
    const docMap = new Map([['main', this.doc]]);
    const editor = this.editor;
    this.doc.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE && !(origin instanceof UndoManager)) {
        this.localYjsUpdates++;
        if (this.applyingRemote) {
          this.reactiveYjsUpdates++;
        }
      }
    });
    if (version === 1) {
      const binding = createYjsBinding({
        doc: this.doc,
        docMap,
        editor,
        id: 'main',
      });
      this.binding = binding;
      const sharedRoot = binding.root.getSharedType();
      const onChanges = (
        events: Parameters<typeof syncYjsChangesToLexical>[2],
        transaction: {origin: unknown},
      ) => {
        if (transaction.origin !== binding) {
          this.applyingRemote = true;
          try {
            syncYjsChangesToLexical(
              binding,
              provider,
              events,
              transaction.origin instanceof UndoManager,
              () => {},
            );
          } finally {
            this.applyingRemote = false;
          }
        }
      };
      sharedRoot.observeDeep(onChanges as never);
      const removeListener = editor.registerUpdateListener(
        ({
          prevEditorState,
          editorState,
          dirtyLeaves,
          dirtyElements,
          normalizedNodes,
          tags,
        }) => {
          if (!tags.has(SKIP_COLLAB_TAG)) {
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
          }
        },
      );
      this.undoManager = createUndoManager(binding, sharedRoot as XmlText);
      this.cleanup = () => {
        sharedRoot.unobserveDeep(onChanges as never);
        removeListener();
      };
    } else {
      const binding = createBindingV2__EXPERIMENTAL(
        editor,
        'main',
        this.doc,
        docMap,
      );
      this.binding = binding;
      const root = binding.root as XmlElement;
      const onChanges = (
        events: Parameters<typeof syncYjsChangesToLexicalV2__EXPERIMENTAL>[2],
        transaction: Parameters<
          typeof syncYjsChangesToLexicalV2__EXPERIMENTAL
        >[3],
      ) => {
        if (transaction.origin !== binding) {
          this.applyingRemote = true;
          try {
            syncYjsChangesToLexicalV2__EXPERIMENTAL(
              binding,
              provider,
              events,
              transaction,
              transaction.origin instanceof UndoManager,
            );
          } finally {
            this.applyingRemote = false;
          }
        }
      };
      root.observeDeep(onChanges as never);
      const removeListener = editor.registerUpdateListener(
        ({
          prevEditorState,
          editorState,
          dirtyLeaves,
          dirtyElements,
          normalizedNodes,
          tags,
        }) => {
          if (!tags.has(SKIP_COLLAB_TAG)) {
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
          }
        },
      );
      this.undoManager = createUndoManager(binding, root);
      this.cleanup = () => {
        root.unobserveDeep(onChanges as never);
        removeListener();
      };
    }
    // Every change is its own undo step.
    this.undoManager.captureTimeout = 0;
  }

  get sharedRoot(): XmlText | XmlElement {
    return this.version === 1
      ? (this.binding as Binding).root.getSharedType()
      : (this.binding as BindingV2).root;
  }

  /** Run a discrete local update. */
  update(fn: () => void): void {
    this.editor.update(fn, {discrete: true, tag: PEER_UPDATE_TAG});
    this.flush();
  }

  /** Commit pending updates (remote changes, scheduled repairs). */
  flush(): void {
    for (let i = 0; i < 20; i++) {
      const pending = this.editor._pendingEditorState !== null;
      this.editor.read(() => {});
      if (!pending && this.editor._pendingEditorState === null) {
        return;
      }
    }
  }

  undo(): void {
    this.undoManager.undo();
    this.flush();
  }

  redo(): void {
    this.undoManager.redo();
    this.flush();
  }

  /** The editor tree, root children joined with ` / `. */
  describe(): string {
    this.flush();
    return this.editor.read(() =>
      $getRoot().getChildren().map($describe).join(' / '),
    );
  }

  /** The shared tree. */
  shared(): string {
    return describeShared(this.sharedRoot);
  }

  dispose(): void {
    this.cleanup();
    this.editor.dispose();
  }
}

/** Whether `tag` is one of the tags of a remote change. */
export function isRemoteTag(tags: Set<string>): boolean {
  return tags.has(COLLABORATION_TAG) || tags.has(HISTORIC_TAG);
}

export class Network {
  readonly peers: Peer[] = [];
  readonly version: CollabVersion;

  constructor(version: CollabVersion) {
    this.version = version;
  }

  add(name: string, options?: PeerOptions): Peer {
    const peer = new Peer(name, this.version, options);
    this.peers.push(peer);
    return peer;
  }

  /** Deliver everything `from` has to `to`, regardless of `online`. */
  deliver(from: Peer, to: Peer): void {
    applyUpdate(
      to.doc,
      encodeStateAsUpdate(from.doc, encodeStateVector(to.doc)),
      REMOTE,
    );
    to.flush();
  }

  /**
   * Exchange updates between online peers until nothing changes. Returns the
   * number of rounds that delivered something.
   */
  sync(maxRounds = 50): number {
    let rounds = 0;
    for (let round = 0; round < maxRounds; round++) {
      let delivered = false;
      const online = this.peers.filter(peer => peer.online);
      for (const from of online) {
        for (const to of online) {
          if (from === to) {
            continue;
          }
          const diff = encodeStateAsUpdate(from.doc, encodeStateVector(to.doc));
          const before = encodeStateVector(to.doc);
          applyUpdate(to.doc, diff, REMOTE);
          const after = encodeStateVector(to.doc);
          if (!sameBytes(before, after)) {
            delivered = true;
          }
        }
      }
      for (const peer of this.peers) {
        peer.flush();
      }
      if (!delivered) {
        return rounds;
      }
      rounds++;
    }
    throw new Error(`Network did not settle in ${maxRounds} rounds`);
  }

  dispose(): void {
    for (const peer of this.peers) {
      peer.dispose();
    }
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}
