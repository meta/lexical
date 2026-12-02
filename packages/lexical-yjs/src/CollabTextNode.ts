/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {Binding} from '.';
import type {CollabElementNode} from './CollabElementNode';
import type {Map as YMap} from 'yjs';

import {
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  type NodeKey,
  type NodeMap,
  type TextNode,
} from 'lexical';

import simpleDiffWithCursor from './simpleDiffWithCursor';
import {
  $syncPropertiesFromYjs,
  spliceString,
  syncPropertiesFromLexical,
} from './Utils';

function $diffTextContent(key: NodeKey, prevText: string, nextText: string) {
  const selection = $getSelection();
  let cursorOffset = nextText.length;

  if ($isRangeSelection(selection) && selection.isCollapsed()) {
    const anchor = selection.anchor;

    if (anchor.key === key) {
      cursorOffset = anchor.offset;
    }
  }

  return simpleDiffWithCursor(prevText, nextText, cursorOffset);
}

export class CollabTextNode {
  _map: YMap<unknown>;
  _key: NodeKey;
  _parent: CollabElementNode;
  _text: string;
  _type: string;
  _normalized: boolean;

  constructor(
    map: YMap<unknown>,
    text: string,
    parent: CollabElementNode,
    type: string,
  ) {
    this._key = '';
    this._map = map;
    this._parent = parent;
    this._text = text;
    this._type = type;
    this._normalized = false;
  }

  getPrevNode(nodeMap: null | NodeMap): null | TextNode {
    if (nodeMap === null) {
      return null;
    }

    const node = nodeMap.get(this._key);
    return $isTextNode(node) ? node : null;
  }

  getNode(): null | TextNode {
    const node = $getNodeByKey(this._key);
    return $isTextNode(node) ? node : null;
  }

  getSharedType(): YMap<unknown> {
    return this._map;
  }

  getType(): string {
    return this._type;
  }

  getKey(): NodeKey {
    return this._key;
  }

  getSize(): number {
    return this._text.length + (this._normalized ? 0 : 1);
  }

  getOffset(): number {
    const collabElementNode = this._parent;
    return collabElementNode.getChildOffset(this);
  }

  spliceText(index: number, delCount: number, newText: string): void {
    const collabElementNode = this._parent;
    const xmlText = collabElementNode._xmlText;
    const offset = this.getOffset() + 1 + index;

    if (delCount !== 0) {
      xmlText.delete(offset, delCount);
    }

    if (newText !== '') {
      xmlText.insert(offset, newText);
    }
  }

  syncPropertiesAndTextFromLexical(
    binding: Binding,
    nextLexicalNode: TextNode,
    prevNodeMap: null | NodeMap,
  ): void {
    const previous = this.getPrevNode(prevNodeMap);
    const normalized = this._parent._normalizedText;
    if (normalized !== null && previous === nextLexicalNode) {
      return;
    }
    const next = nextLexicalNode.__text;
    const change =
      previous !== null && previous.__text !== next
        ? $diffTextContent(nextLexicalNode.__key, previous.__text, next)
        : null;
    if (normalized === null || previous === null) {
      syncPropertiesFromLexical(binding, this._map, previous, nextLexicalNode);
      if (change !== null) {
        this.spliceText(change.index, change.remove, change.insert);
        this._text = next;
      }
      return;
    }

    // A single Lexical text node can span several Yjs runs after the empty
    // run between them was removed locally. Apply edits to their characters,
    // leaving the original format markers in place for other peers.
    let offset = 0;
    for (const run of this._parent._children) {
      if (!(run instanceof CollabTextNode)) {
        continue;
      }
      const position = normalized.get(run);
      if (run !== this && (position === undefined || position.node !== this)) {
        continue;
      }
      if (position !== undefined) {
        position.offset = offset;
      }
      const size = run._text.length;
      if (size > 0 || run === this) {
        syncPropertiesFromLexical(binding, run._map, previous, nextLexicalNode);
        if (change !== null) {
          if (change.index <= size) {
            const count = Math.min(change.remove, size - change.index);
            run.spliceText(change.index, count, change.insert);
            run._text = spliceString(
              run._text,
              change.index,
              count,
              change.insert,
            );
            change.remove -= count;
            change.insert = '';
          }
          change.index = Math.max(0, change.index - size);
        }
      }
      offset += run._text.length;
    }
  }

  syncPropertiesAndTextFromYjs(
    binding: Binding,
    keysChanged: null | Set<string>,
  ): void {
    const lexicalNode = this.getNode();
    if (lexicalNode === null) {
      // Concurrently removed from Lexical; nothing to sync.
      return;
    }

    $syncPropertiesFromYjs(binding, this._map, lexicalNode, keysChanged);

    const collabText = this._text;

    if (lexicalNode.__text !== collabText) {
      lexicalNode.setTextContent(collabText);
    }
  }

  destroy(binding: Binding): void {
    const collabNodeMap = binding.collabNodeMap;
    if (collabNodeMap.get(this._key) === this) {
      collabNodeMap.delete(this._key);
    }
  }
}

export function $createCollabTextNode(
  map: YMap<unknown>,
  text: string,
  parent: CollabElementNode,
  type: string,
): CollabTextNode {
  const collabNode = new CollabTextNode(map, text, parent, type);
  map._collabNode = collabNode;
  return collabNode;
}
