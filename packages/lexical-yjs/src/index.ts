/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {BaseBinding} from './Bindings';

import './types';

import {createCommand, type LexicalCommand} from 'lexical';
import {
  ContentString,
  ContentType,
  createID,
  type Doc,
  getItem,
  isDeleted,
  Item,
  Map as YMap,
  type RelativePosition,
  type Snapshot,
  type UndoManager,
  UndoManager as YjsUndoManager,
  XmlElement,
  XmlText,
} from 'yjs';

import {CollabElementNode} from './CollabElementNode';
import {CollabTextNode} from './CollabTextNode';

export type UserState = {
  anchorPos: null | RelativePosition;
  color: string;
  focusing: boolean;
  focusPos: null | RelativePosition;
  name: string;
  awarenessData: object;
  [key: string]: unknown;
};
export const CONNECTED_COMMAND: LexicalCommand<boolean> =
  createCommand('CONNECTED_COMMAND');
export const TOGGLE_CONNECT_COMMAND: LexicalCommand<boolean> = createCommand(
  'TOGGLE_CONNECT_COMMAND',
);

export const DIFF_VERSIONS_COMMAND__EXPERIMENTAL: LexicalCommand<{
  // Starting snapshot if defined, otherwise compare since start of time.
  prevSnapshot?: Snapshot;
  // Ending snapshot if defined, otherwise compare against current state of the Yjs document.
  snapshot?: Snapshot;
}> = createCommand('DIFF_VERSIONS_COMMAND');
export const CLEAR_DIFF_VERSIONS_COMMAND__EXPERIMENTAL: LexicalCommand<void> =
  createCommand('CLEAR_DIFF_VERSIONS_COMMAND');
export {$getYChangeState, renderSnapshot__EXPERIMENTAL} from './RenderSnapshot';

export type ProviderAwareness = {
  getLocalState: () => UserState | null;
  getStates: () => Map<number, UserState>;
  off: (type: 'update', cb: () => void) => void;
  on: (type: 'update', cb: () => void) => void;
  setLocalState: (arg0: UserState | null) => void;
  setLocalStateField: (field: string, value: unknown) => void;
};
declare interface Provider {
  awareness: ProviderAwareness;
  connect(): void | Promise<void>;
  disconnect(): void;
  off(type: 'sync', cb: (isSynced: boolean) => void): void;
  off(type: 'update', cb: (arg0: unknown) => void): void;
  off(type: 'status', cb: (arg0: {status: string}) => void): void;
  off(type: 'reload', cb: (doc: Doc) => void): void;
  on(type: 'sync', cb: (isSynced: boolean) => void): void;
  on(type: 'status', cb: (arg0: {status: string}) => void): void;
  on(type: 'update', cb: (arg0: unknown) => void): void;
  on(type: 'reload', cb: (doc: Doc) => void): void;
}
export type Operation = {
  attributes: {
    __type: string;
  };
  insert: string | Record<string, unknown>;
};
export type Delta = Operation[];
export type YjsNode = Record<string, unknown>;
export type YjsEvent = Record<string, unknown>;
export type {Provider};
export type {
  BaseBinding,
  Binding,
  BindingV2,
  ClientID,
  CreateBindingV2Options__EXPERIMENTAL,
  CreateYjsBindingOptions,
  ExcludedProperties,
} from './Bindings';
export {
  createBinding,
  createBindingV2__EXPERIMENTAL,
  createYjsBinding,
} from './Bindings';

export function createUndoManager(
  binding: BaseBinding,
  root: XmlText | XmlElement,
): UndoManager {
  const initialParagraphProperties = new WeakSet<Item>();
  let paragraphProperties: {item: Item; paragraph: Item}[] = [];
  const undoManager = new YjsUndoManager(root, {
    // Bootstrapping the initial editor state is not a user edit, so it must not
    // become an undo entry (matching a non-collab editor, where the initial
    // state is applied with HISTORY_MERGE_TAG). See #7110.
    captureTransaction: transaction => {
      // Collect only this transaction's new paragraph attributes. Whether
      // they belong to the paragraph's creation capture is known after the
      // UndoManager has added or merged the transaction into its stack.
      paragraphProperties = [];
      if (!transaction.local || binding.isBootstrapping) return false;
      transaction.afterState.forEach((end, client) => {
        let clock = transaction.beforeState.get(client) || 0;
        while (clock < end) {
          const struct = getItem(
            transaction.doc.store,
            createID(client, clock),
          );
          clock = struct.id.clock + struct.length;
          if (!(struct instanceof Item) || struct.parentSub === null) continue;
          let parent = struct.parent;
          // V1 NodeState entries are stored in a nested __state map.
          if (
            parent instanceof YMap &&
            parent._item !== null &&
            parent._item.parentSub === '__state'
          ) {
            parent = parent._item.parent;
          }
          if (
            ((parent instanceof XmlElement &&
              parent.nodeName === 'paragraph') ||
              (parent instanceof XmlText &&
                parent._collabNode instanceof CollabElementNode &&
                parent._collabNode._type === 'paragraph')) &&
            parent._item !== null
          ) {
            paragraphProperties.push({item: struct, paragraph: parent._item});
          }
        }
      });
      return !binding.isBootstrapping;
    },

    deleteFilter: item => {
      if (initialParagraphProperties.has(item)) return false;
      // Limit preservation to the paragraph type and its first text node.
      // Headings, quotes, and custom paragraph replacements are out of scope.
      // A later text node can be the suffix of an inline/formatting split;
      // keeping that split alive changes normalization and invalidates Redo.
      const retainedType =
        item.content instanceof ContentType ? item.content.type : item.parent;
      if (
        retainedType instanceof YMap ||
        retainedType instanceof XmlText ||
        retainedType instanceof XmlElement
      ) {
        const collabNode = retainedType._collabNode;
        if (collabNode instanceof CollabElementNode) {
          if (collabNode._type !== 'paragraph') return true;
        } else if (retainedType instanceof XmlElement) {
          if (retainedType.nodeName !== 'paragraph') return true;
        } else {
          const marker = retainedType._item;
          const parent = marker === null ? null : marker.parent;
          const parentIsParagraph =
            parent instanceof XmlElement
              ? parent.nodeName === 'paragraph'
              : parent instanceof XmlText &&
                parent._collabNode instanceof CollabElementNode &&
                parent._collabNode._type === 'paragraph';
          if (!parentIsParagraph) return true;
          let previous = marker === null ? null : marker.left;
          while (previous) {
            if (!previous.deleted && previous.countable) return true;
            previous = previous.left;
          }
        }
      }

      // Initial V1 text-node properties survive as long as the node does.
      if (
        item.left === null &&
        item.parentSub !== null &&
        item.parent instanceof YMap &&
        item.parent._collabNode instanceof CollabTextNode
      ) {
        return false;
      }
      if (item.content instanceof ContentType) {
        const type = item.content.type;
        // Children are undone first; remaining content belongs to another edit.
        if (type instanceof XmlText || type instanceof XmlElement) {
          return type.length === 0;
        }
        if (
          type instanceof YMap &&
          type._collabNode instanceof CollabTextNode
        ) {
          let next = item.right;
          while (next !== null) {
            if (!next.deleted && next.countable) {
              return !(next.content instanceof ContentString);
            }
            next = next.right;
          }
        }
      }
      return true;
    },
    trackedOrigins: new Set([binding, null]),
  });
  const rememberInitialProperties = ({
    stackItem,
    origin,
  }: {
    stackItem: UndoManager['undoStack'][number];
    origin: unknown;
  }) => {
    for (const {item, paragraph} of paragraphProperties) {
      // A property assigned in a later, separate capture must remain undoable.
      if (isDeleted(stackItem.insertions, paragraph.id)) {
        initialParagraphProperties.add(item);
      } else if (origin === undoManager) {
        // Undo/Redo restores an attribute as a new item. Follow only an exact
        // restoration link, so a later assignment on the same key stays undoable.
        let previous = item.left;
        while (previous !== null) {
          const redone = previous.redone;
          if (
            initialParagraphProperties.has(previous) &&
            redone !== null &&
            redone.client === item.id.client &&
            redone.clock === item.id.clock
          ) {
            initialParagraphProperties.add(item);
            break;
          }
          previous = previous.left;
        }
      }
    }
    paragraphProperties = [];
  };
  undoManager.on('stack-item-added', rememberInitialProperties);
  undoManager.on('stack-item-updated', rememberInitialProperties);
  return undoManager;
}

export function initLocalState(
  provider: Provider,
  name: string,
  color: string,
  focusing: boolean,
  awarenessData: object,
): void {
  provider.awareness.setLocalState({
    anchorPos: null,
    awarenessData,
    color,
    focusPos: null,
    focusing: focusing,
    name,
  });
}

export function setLocalStateFocus(
  provider: Provider,
  name: string,
  color: string,
  focusing: boolean,
  awarenessData: object,
): void {
  const {awareness} = provider;
  let localState = awareness.getLocalState();

  if (localState === null) {
    localState = {
      anchorPos: null,
      awarenessData,
      color,
      focusPos: null,
      focusing: focusing,
      name,
    };
  }

  localState.focusing = focusing;
  awareness.setLocalState(localState);
}
export {
  $getAnchorAndFocusForUserState,
  getAnchorAndFocusCollabNodesForUserState,
  removeCursorHighlightRule,
  syncCursorPositions,
  type SyncCursorPositionsFn,
} from './SyncCursors';
export {
  syncLexicalUpdateToYjs,
  syncLexicalUpdateToYjsV2__EXPERIMENTAL,
  syncYjsChangesToLexical,
  syncYjsChangesToLexicalV2__EXPERIMENTAL,
  syncYjsStateToLexicalV2__EXPERIMENTAL,
} from './SyncEditorStates';
