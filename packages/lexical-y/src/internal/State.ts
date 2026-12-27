/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {Hidden} from './Hidden';
import type {YStorageMismatchData} from './Warnings';

import invariant from '@lexical/internal/invariant';
import {ContentType, type Doc, type Item, type Node as YNode} from '@y/y';
import {
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isRootNode,
  $isTextNode,
  type ElementNode,
  getDeclaredNodeStructure,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';

import {BlockIdIndex} from './BlockIds';
import {type Formats} from './Cursor';
import {
  $isGroup,
  $isHeadLine,
  $isHeadOf,
  $isInlineChild,
  $isLine,
  $isWrapper,
  $nestedGroupOf,
  BLOCK_PREFIX,
  getGroupSpec,
  getLineSpec,
  type GroupSpec,
  isGroupItemClass,
  klassOf,
  MARKER,
  RUN_END,
} from './Schema';

// The state the reader and the writer share for one binding (State): the
// containers (the root, and every node stored as its own Y.Node) and their
// units, the maps between Lexical keys and Yjs items, segment keys, and the
// index of stored block ids (see BlockIds.ts); and Roles, what each Lexical
// node is to the binding in its context.
//
// Invariant: a container's kind ('b' blocks, 'i' inline content) never
// changes once it exists (see $containerKind). Why: every reader, fresh ones
// included, then reads leftover content of a container the same way.

export type Kind = 'b' | 'i';

/** A shared container: the root, or a node stored as its own Y.Node. */
export type CS = {
  readonly y: YNode;
  key: NodeKey;
  kind: Kind;
  /** Units of a block container, in order. */
  units: Unit[];
};

export type UnitKind = 'line' | 'node' | 'run' | 'implicit';

/**
 * A unit of a block container: a line (inline content + marker), a node
 * (one child Y.Node), a run (inline content of the container itself, ended by
 * a run terminator) or an implicit line (inline content no marker ends, read
 * as a paragraph).
 */
export type Unit = {
  cs: CS;
  kind: UnitKind;
  /** The marker, run terminator or node item; null for an implicit line. */
  end: Item | null;
  /** The line or node key (null for a run). */
  key: NodeKey | null;
  /** First and last top-level Lexical children of the container it covers. */
  first: NodeKey | null;
  last: NodeKey | null;
  /** Group signature (group key attributes and level) of a group item. */
  sig: string;
  /** Formats in effect at the start of the unit (null: none). */
  start: Formats | null;
  /** Its index in its container's units when last looked up (a hint). */
  at?: number;
};

type Role =
  | 'root'
  | 'container'
  | 'line'
  | 'group'
  | 'level'
  | 'wrapper'
  | 'leaf'
  | 'text';

export const EMPTY_FORMATS: Formats = new Map();

/**
 * Whether `key` is the key of a part of a line that holds lines (see
 * Writer#$pushLine): no Lexical node has such a key.
 */
export function isPartKey(key: NodeKey | null): boolean {
  return key !== null && key.includes('\u0001');
}

export function isEndItem(it: Item): boolean {
  if (!(it.content instanceof ContentType)) {
    return false;
  }
  const name = it.content.type.name;
  return (
    name === MARKER ||
    name === RUN_END ||
    (typeof name === 'string' && name.startsWith(BLOCK_PREFIX))
  );
}

export function nameOf(it: Item): string {
  return it.content instanceof ContentType
    ? ((it.content.type.name as string) ?? '')
    : '';
}

export function typeOf(it: Item): YNode {
  return (it.content as ContentType).type;
}

/** Mutable state shared by the read and write paths. */
export class State {
  /**
   * The container of each shared node. A WeakMap, which cannot be cleared:
   * clear() replaces it (and keyByY), so that a binding started again reads
   * the document into new containers, mapped to the editor's nodes.
   */
  containers = new WeakMap<YNode, CS>();
  readonly csByKey = new Map<NodeKey, CS>();
  readonly unitByEnd = new Map<Item, Unit>();
  readonly unitByKey = new Map<NodeKey, Unit>();
  /**
   * Lines a write stored as the lines they hold (see Writer#$pushLine),
   * until a write finds they no longer hold any.
   */
  readonly holders = new Set<NodeKey>();
  /**
   * Per stored container (by key, the root's included): the elements an
   * editor update changed (cloned) in it, and the nodes whose units a read
   * set in it, since a structural write of it last described it (see
   * Writer#$structureWindow): only there may its stored units differ from
   * what the writer would write for the editor's nodes. Kept per container,
   * so that a write reads and settles only its own.
   */
  readonly unsettled = new Map<NodeKey, Set<NodeKey>>();
  /**
   * Stored containers (by key, the root's included) whose next structural
   * write writes all of them (see Writer#$structureWindow): those a commit
   * the binding did not write changed (SKIP_COLLAB_TAG, or a local change
   * kept while it does not write), and every container after BlockIdExtension
   * is turned on or off. Why: such a change leaves stored units that differ
   * from the editor's nodes where nothing written marks them (a line write
   * settles a line by its own fields, not its place), so only the whole
   * write, which compares every child, is sure to write it.
   */
  readonly wholeNext = new Set<NodeKey>();
  /** Stored nodes (b: and i:) by Lexical key, and back. */
  readonly yByKey = new Map<NodeKey, YNode>();
  keyByY = new WeakMap<YNode, NodeKey>();
  /** Segment keys of text nodes Lexical would not merge. */
  readonly segments = new Map<NodeKey, string>();
  private segmentCounter = 0;
  /** Groups whose derived fields need a refresh. */
  readonly refresh = new Set<NodeKey>();
  /**
   * Blocks shown in an earlier item than the one stored before them: a
   * collaborator added an item between (see Reader, Writer#$inStoredOrder).
   */
  readonly displaced = new Set<NodeKey>();
  /**
   * Blocks that name an item a reader did not find, or none in a list stored
   * as a node (see Reader).
   */
  readonly dangling = new Set<NodeKey>();
  /**
   * Paragraphs a read made around a run of inline content in a shadow root
   * (see Reader's $inShadowRoot), where the editor has block ids: the run's
   * first item, which the paragraph's derived block id comes from (see
   * BlockIdSettler#noteInlineRun).
   */
  readonly inlineRunStart = new Map<NodeKey, Item>();
  /**
   * Node types found in the document that this editor does not register:
   * their content cannot be shown or rewritten, so the binding goes read
   * only rather than hide it and then delete it on the next edit.
   */
  readonly unknownTypes = new Set<string>();
  /**
   * Node types whose stored content this editor's classes throw on when they
   * read it (see Reader#$readStored), each with the first error: as with
   * unknownTypes, the binding goes read only.
   */
  readonly unreadable = new Map<string, unknown>();
  /**
   * Stored types whose nodes this editor builds as a class that cannot be
   * stored that way (a node replacement; see Reader#$lineFromMarker): edits
   * to them could not be written, so, as with unknownTypes, the binding
   * goes read only.
   */
  readonly replacedStorage = new Map<
    string,
    Extract<YStorageMismatchData, {reason: 'declaration-changed'}>
  >();
  /**
   * Of unknownTypes, the slots that are not a block node: a slot's key, or
   * the type of the inline node in it (see Slots).
   */
  readonly malformedSlots = new Set<string>();
  /** Remote content of the composing line not shown yet (see Hidden). */
  hidden: Hidden | null = null;
  /**
   * Where the editor has BlockIdExtension (enabled), its
   * `$isIdentifiedBlock`: the reader gives an identified line without a
   * marker an id derived from the document (see BlockIds.ts).
   */
  blockIds: ((node: LexicalNode) => boolean) | null = null;
  /** BlockIdExtension's $getBlockById, where `blockIds` is set. */
  blockIdHolder: ((id: string) => LexicalNode | null) | null = null;
  /** Block ids as stored, for the nodes a read gave one. */
  readonly ids = new BlockIdIndex(this);
  constructor(
    readonly editor: LexicalEditor,
    readonly doc: Doc,
    readonly root: YNode,
  ) {}

  /**
   * Whether the editor may show something other than the document on
   * purpose, for a reason this state holds: remote content held back for a
   * composition (see Hidden), or node types the editor cannot show or read
   * (unknownTypes, unreadable: the binding is read only). A comparison of
   * the two (the self-check, the follow-up check) is skipped then: a
   * difference it found would be no bug. Not a test of whether they differ;
   * a binding that failed closed differs too, and its own checks skip it
   * (see YBinding#writesEdits).
   */
  differsOnPurpose(): boolean {
    return (
      this.hidden !== null ||
      this.unknownTypes.size > 0 ||
      this.unreadable.size > 0 ||
      this.replacedStorage.size > 0
    );
  }

  /**
   * A new state for `doc` and `root` with this one's configuration (what the
   * binding sets when it starts: `blockIds`, `blockIdHolder`), which writes
   * what this one would write.
   */
  configuredLike(doc: Doc, root: YNode): State {
    const state = new State(this.editor, doc, root);
    state.blockIds = this.blockIds;
    state.blockIdHolder = this.blockIdHolder;
    return state;
  }

  /**
   * A new segment key (or link instance key): the client id and a number
   * this client has not used in the document. The number is at least the
   * client's clock (each written key comes before the items written after
   * it, so a later state of this client, an editor bound again to the same
   * document or a read recovery, never reuses one) and above every key of
   * this client read (see setSegment). A value derived from the client id
   * must also be relabeled in SeedRelabel's relabelSeed (seeds are written
   * under client 1, then relabeled).
   */
  newSegment(key: NodeKey): string {
    const n = Math.max(
      this.segmentCounter,
      this.doc.store.getClock(this.doc.clientID),
    );
    this.segmentCounter = n + 1;
    const s = this.doc.clientID.toString(36) + '.' + n.toString(36);
    this.segments.set(key, s);
    return s;
  }

  /** Map a node to the segment key read for it (see newSegment). */
  setSegment(key: NodeKey, segment: string): void {
    this.segments.set(key, segment);
    const prefix = this.doc.clientID.toString(36) + '.';
    if (segment.startsWith(prefix)) {
      const n = parseInt(segment.slice(prefix.length), 36);
      if (n >= this.segmentCounter) {
        this.segmentCounter = n + 1;
      }
    }
  }

  mapNode(key: NodeKey, y: YNode): void {
    this.yByKey.set(key, y);
    this.keyByY.set(y, key);
    // Stored now: no longer a paragraph a read made (see inlineRunStart).
    this.inlineRunStart.delete(key);
    const cs = this.containers.get(y);
    if (cs !== undefined) {
      if (cs.key !== key) {
        if (this.csByKey.get(cs.key) === cs) {
          this.csByKey.delete(cs.key);
        }
        if (this.wholeNext.delete(cs.key)) {
          this.wholeNext.add(key);
        }
        // Its unsettled nodes go with it, under its new key.
        const unsettled = this.unsettled.get(cs.key);
        if (unsettled !== undefined) {
          this.unsettled.delete(cs.key);
          for (const k of unsettled) {
            this.noteUnsettled(key, k);
          }
        }
      }
      cs.key = key;
      this.csByKey.set(key, cs);
    }
  }

  setUnit(unit: Unit): void {
    if (unit.end !== null) {
      this.unitByEnd.set(unit.end, unit);
    }
    if (
      unit.key !== null &&
      (unit.kind === 'line' || unit.kind === 'implicit')
    ) {
      this.unitByKey.set(unit.key, unit);
    }
  }

  dropUnit(unit: Unit): void {
    if (unit.end !== null && this.unitByEnd.get(unit.end) === unit) {
      this.unitByEnd.delete(unit.end);
    }
    if (unit.key !== null && this.unitByKey.get(unit.key) === unit) {
      this.unitByKey.delete(unit.key);
    }
  }

  /**
   * Forget a deleted shared node and everything stored under it, so that no
   * later write goes into it (Yjs drops what is inserted in a deleted node).
   */
  unmapTree(y: YNode): void {
    const key = this.keyByY.get(y);
    if (key === undefined || this.yByKey.get(key) !== y) {
      return;
    }
    this.keyByY.delete(y);
    this.yByKey.delete(key);
    const cs = this.containers.get(y);
    if (cs !== undefined) {
      this.containers.delete(y);
      if (this.csByKey.get(key) === cs) {
        this.csByKey.delete(key);
        this.unsettled.delete(key);
        this.wholeNext.delete(key);
      }
      for (const u of cs.units) {
        this.dropUnit(u);
      }
    }
    for (let it = y._start; it !== null; it = it.right) {
      if (it.content instanceof ContentType) {
        this.unmapTree(it.content.type as YNode);
      }
    }
    // Its named slots (see Slots.ts).
    y._map.forEach(it => {
      if (it.content instanceof ContentType) {
        this.unmapTree(it.content.type as YNode);
      }
    });
  }

  /**
   * What the maps between keys, shared nodes and units hold now, and a
   * function that puts them back (see the recovery of a write that failed
   * part way while a hold is on, in Binding). Segment numbers stay as they
   * went on (never reused).
   */
  snapshotMaps(): () => void {
    const yByKey = new Map(this.yByKey);
    const csByKey = new Map(this.csByKey);
    const unitByEnd = new Map(this.unitByEnd);
    const unitByKey = new Map(this.unitByKey);
    const holders = new Set(this.holders);
    const unsettled = new Map(
      [...this.unsettled].map(([k, keys]) => [k, new Set(keys)] as const),
    );
    const wholeNext = new Set(this.wholeNext);
    const segments = new Map(this.segments);
    const refresh = new Set(this.refresh);
    const inlineRunStart = new Map(this.inlineRunStart);
    const displaced = new Set(this.displaced);
    const dangling = new Set(this.dangling);
    const containers: [CS, NodeKey, Unit[]][] = [];
    const units: [Unit, Unit][] = [];
    for (const cs of csByKey.values()) {
      containers.push([cs, cs.key, [...cs.units]]);
      for (const u of cs.units) {
        units.push([u, {...u}]);
      }
    }
    const ids = this.ids.snapshot();
    const refill = <K, V>(map: Map<K, V>, from: Map<K, V>) => {
      map.clear();
      from.forEach((v, k) => map.set(k, v));
    };
    const refillSet = <V>(set: Set<V>, from: Set<V>) => {
      set.clear();
      from.forEach(v => set.add(v));
    };
    return () => {
      refill(this.yByKey, yByKey);
      refill(this.csByKey, csByKey);
      refill(this.unitByEnd, unitByEnd);
      refill(this.unitByKey, unitByKey);
      refillSet(this.holders, holders);
      this.unsettled.clear();
      unsettled.forEach((keys, k) => this.unsettled.set(k, new Set(keys)));
      refillSet(this.wholeNext, wholeNext);
      refill(this.segments, segments);
      refillSet(this.refresh, refresh);
      refill(this.inlineRunStart, inlineRunStart);
      refillSet(this.displaced, displaced);
      refillSet(this.dangling, dangling);
      yByKey.forEach((y, key) => this.keyByY.set(y, key));
      for (const [cs, key, list] of containers) {
        cs.key = key;
        cs.units = [...list];
        this.containers.set(cs.y, cs);
      }
      for (const [u, saved] of units) {
        Object.assign(u, saved);
      }
      ids();
    };
  }

  /** Note node `key` unsettled in the container keyed `container`. */
  noteUnsettled(container: NodeKey, key: NodeKey): void {
    let keys = this.unsettled.get(container);
    if (keys === undefined) {
      keys = new Set();
      this.unsettled.set(container, keys);
    }
    keys.add(key);
  }

  /**
   * The key of the stored container (or the root) that holds node `key` in
   * `nodeMap`, or null: the container whose structural write settles it.
   */
  containerKeyIn(
    nodeMap: ReadonlyMap<NodeKey, LexicalNode>,
    key: NodeKey,
  ): NodeKey | null {
    for (let n = nodeMap.get(key); n !== undefined;) {
      const parent = n.__parent;
      if (parent === null) {
        return null;
      }
      if (parent === 'root' || this.csByKey.has(parent)) {
        return parent;
      }
      n = nodeMap.get(parent);
    }
    return null;
  }

  newCS(y: YNode, key: NodeKey, kind: Kind): CS {
    const cs: CS = {key, kind, units: [], y};
    this.containers.set(y, cs);
    this.csByKey.set(key, cs);
    return cs;
  }

  clear(): void {
    this.containers = new WeakMap();
    this.keyByY = new WeakMap();
    // What a read found it could not read: the read a binding started
    // again makes finds it anew (read only again where it is still there).
    this.unknownTypes.clear();
    this.unreadable.clear();
    this.replacedStorage.clear();
    this.malformedSlots.clear();
    this.csByKey.clear();
    this.unitByEnd.clear();
    this.unitByKey.clear();
    this.holders.clear();
    this.unsettled.clear();
    this.wholeNext.clear();
    this.yByKey.clear();
    this.segments.clear();
    this.refresh.clear();
    this.inlineRunStart.clear();
    this.displaced.clear();
    this.dangling.clear();
  }
}

// ---------------------------------------------------------------------------
// Roles (what each Lexical node is to the binding, in its context)

// A list item that holds blocks is several units of one sequence: its marker
// ends its first paragraph, and each block after it is a unit whose marker
// (or node) names the item it belongs to (D149).
/** The name of an item, on its marker, once blocks name it. */
export const HEAD_ID = 'headId';
/** On a block's marker or node: the name of the item that holds it. */
export const OWNER = 'owner';

/** The name an item has before its marker stores one: its marker's id. */
export function markerName(end: Item): string {
  return `${end.id.client}:${end.id.clock}`;
}

export class Roles {
  private readonly memo = new Map<NodeKey, Role>();
  private readonly kinds = new Map<NodeKey, Kind>();
  constructor(readonly state: State) {}

  $role(node: LexicalNode): Role {
    const key = node.getKey();
    let role = this.memo.get(key);
    if (role === undefined) {
      role = this.$compute(node);
      this.memo.set(key, role);
    }
    return role;
  }

  private $compute(node: LexicalNode): Role {
    if ($isRootNode(node)) {
      return 'root';
    }
    if ($isTextNode(node) || $isLineBreakNode(node)) {
      return 'text';
    }
    if (!$isElementNode(node) || $isDecoratorNode(node)) {
      return 'leaf';
    }
    if ($isWrapper(node)) {
      return 'wrapper';
    }
    const parent = node.getParent();
    if (parent === null) {
      return 'container';
    }
    const p = this.$role(parent);
    if (p === 'line' && $isHeadLine(parent)) {
      // The item's first paragraph is the line's own inline content, as a
      // wrapper's content is; every block after it is a unit beside the
      // item's (a line, or a node that keeps its content inside it).
      return $isHeadOf(node) ? 'wrapper' : $isLine(node) ? 'line' : 'container';
    }
    if (p === 'line' && !parent.isShadowRoot() && this.$isNestedLine(node)) {
      // A line written inside a line (an update without the normalization,
      // which then lifts it out) is stored as lines of the container, the
      // way the normalization leaves it (see Writer#$pushLine). Invariant:
      // never as a node of its own inside the line. Why: its single sequence
      // could only hold one line, and every later split of it would copy its
      // text.
      return 'line';
    }
    const blocksAllowed =
      p === 'root' ||
      p === 'group' ||
      p === 'level' ||
      (p === 'container' && this.$kind(parent) === 'b');
    if (blocksAllowed && $isLine(node)) {
      if (p === 'group') {
        const spec = getGroupSpec(klassOf(parent))!;
        if ($nestedGroupOf(node, spec) !== null) {
          return 'level';
        }
      }
      if (p !== 'level') {
        return 'line';
      }
    }
    if (blocksAllowed && p !== 'group' && $isGroup(node)) {
      return 'group';
    }
    return 'container';
  }

  /**
   * Whether `node`, a child of a line that is not a shadow root (a shadow
   * root keeps its blocks), is a line stored as lines of the container (see
   * $compute): a line class that is not a group's item (an
   * item outside its group has no marker form) and not already stored as
   * its own node.
   */
  private $isNestedLine(node: ElementNode): boolean {
    if (!$isLine(node) || this.state.yByKey.has(node.getKey())) {
      return false;
    }
    const klass = klassOf(node);
    for (const {klass: k} of this.state.editor._nodes.values()) {
      const spec = getGroupSpec(k);
      if (spec !== null && isGroupItemClass(spec.items, klass)) {
        return false;
      }
    }
    return true;
  }

  /** Whether a container holds blocks ('b') or only inline content ('i'). */
  $kind(node: ElementNode): Kind {
    if ($isRootNode(node)) {
      return 'b';
    }
    const key = node.getKey();
    let kind = this.kinds.get(key);
    if (kind === undefined) {
      kind = $containerKind(node, this.state.csByKey.get(key));
      this.kinds.set(key, kind);
    }
    return kind;
  }

  /** The container (root or stored node) a line, group or level is in. */
  $containerOf(node: LexicalNode): ElementNode {
    let p: ElementNode | null = node.getParent();
    while (p !== null) {
      const r = this.$role(p);
      if (r === 'root' || r === 'container') {
        return p;
      }
      p = p.getParent() as ElementNode | null;
    }
    invariant(false, '@lexical/y: node is not attached');
  }
}

/**
 * What a container holds, fixed when it is created and recorded in the
 * document ('c'): blocks ('b': lines, nodes and terminated inline runs) or
 * inline content ('i'). A block container that later gets inline children
 * stores them as runs; an inline container that gets a block child stores it
 * as an inline node. So the kind never changes, and every reader, fresh ones
 * included, reads leftover inline content of a block container as a line.
 */
function $containerKind(node: ElementNode, cs: CS | undefined): Kind {
  if (cs !== undefined) {
    return cs.kind;
  }
  if ($isRootNode(node)) {
    return 'b';
  }
  if (node.isShadowRoot()) {
    return 'b';
  }
  const declared = getDeclaredNodeStructure(klassOf(node)).children;
  if (declared !== undefined) {
    // What the class may hold: inline content (possibly with nested
    // groups, stored as inline nodes) or blocks.
    return declared === 'inline' ||
      (Array.isArray(declared) && declared.includes('inline'))
      ? 'i'
      : 'b';
  }

  // A line class stored as its own node (inside another line) holds inline
  // content even while it is empty: storage follows the class.
  if (getLineSpec(klassOf(node)) !== null) {
    return 'i';
  }
  const first = node.getFirstChild();
  if (first === null) {
    return 'b';
  }
  for (let c: LexicalNode | null = first; c !== null; c = c.getNextSibling()) {
    if (!$isInlineChild(c)) {
      return 'b';
    }
  }
  return 'i';
}

export type {GroupSpec};
