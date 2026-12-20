/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {Hidden} from './Hidden';
import type {YStorageMismatchData} from './Warnings';

import {blockIdState} from '@lexical/extension';
import invariant from '@lexical/internal/invariant';
import {ContentType, type Doc, type Item, type Node as YNode} from '@y/y';
import {
  $getNodeByKey,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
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
  isHeadLineClass,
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

/**
 * Whether `key` is the key of a body of a head line (see Roles#$segmentsOf):
 * a container of blocks stored inside the line, which no Lexical node is.
 */
export function isBodyKey(key: NodeKey | null): boolean {
  return key !== null && key.charCodeAt(0) === 2;
}

/**
 * The parts of a head line's content, in order, as it is stored (D149): its
 * head (the first run of the line's inline content), then bodies (stored
 * nodes holding blocks) and further runs (each shown as a paragraph of its
 * own) in any order, a run never right after the head or another run.
 */
export type LineSegment =
  | {readonly kind: 'head'; readonly node: ElementNode | null}
  | {readonly kind: 'run'; readonly node: ElementNode}
  | {
      readonly kind: 'body';
      readonly key: NodeKey;
      readonly blocks: LexicalNode[];
      /** Whether no stored body holds it yet (written as a new one). */
      readonly isNew: boolean;
    };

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
  /**
   * The body (see isBodyKey) each block of a head line is stored in, by the
   * block's key, as the last read or write left it (see setUnit).
   */
  readonly bodyOf = new Map<NodeKey, NodeKey>();
  /** The head line each body is stored in, by the body's key. */
  readonly bodyOwner = new Map<NodeKey, NodeKey>();
  /** The other way round: the bodies each head line stores. */
  readonly bodiesOfLine = new Map<NodeKey, Set<NodeKey>>();
  /**
   * Paragraphs a read made for a run of a head line's inline content after
   * a body (see Roles#$segmentsOf): stored as that run, in the line.
   */
  readonly runParas = new Set<NodeKey>();
  /**
   * The head paragraph of each head line, by its key, with its line's key:
   * a head that a join moved into another head line, after a body, is
   * stored there as a run (see $isStoredRun).
   */
  readonly heads = new Map<NodeKey, NodeKey>();
  /** The other way round: each head line's head. */
  readonly headOfLine = new Map<NodeKey, NodeKey>();
  /**
   * Runs that were heads (see $isMovedHead) until a write made them runs:
   * their block id is the one the run's first item derives once a read
   * shows them (see Writer#$lineDesired).
   */
  readonly movedRuns = new Set<NodeKey>();
  private bodyCounter = 0;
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

  /** A new key for a body of a head line (see isBodyKey). */
  newBodyKey(): NodeKey {
    return '\u0002' + (this.bodyCounter++).toString(36);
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
    if (isBodyKey(unit.cs.key)) {
      // The blocks of a body are its units' first and last children.
      if (unit.first !== null) {
        this.bodyOf.set(unit.first, unit.cs.key);
        // A block of a body now, no longer a run of its line.
        this.runParas.delete(unit.first);
      }
      if (unit.last !== null) {
        this.bodyOf.set(unit.last, unit.cs.key);
      }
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
      // A head line gone (its head, if a join moved it, is found before
      // the write drops the line: see $isMovedHead).
      this.forgetDeletedBodies(unit.key);
      const head = this.headOfLine.get(unit.key);
      if (head !== undefined) {
        this.headOfLine.delete(unit.key);
        if (this.heads.get(head) === unit.key) {
          this.heads.delete(head);
        }
      }
    }
    if (isBodyKey(unit.cs.key)) {
      for (const k of [unit.first, unit.last]) {
        if (k !== null && this.bodyOf.get(k) === unit.cs.key) {
          this.bodyOf.delete(k);
        }
      }
    }
  }

  /**
   * Forgets the bodies of head line `line` that a remote change deleted (no
   * read reaches a deleted node; a body a write keeps, in a join, is not
   * deleted).
   */
  forgetDeletedBodies(line: NodeKey): void {
    const bodies = this.bodiesOfLine.get(line);
    for (const body of bodies === undefined ? [] : [...bodies]) {
      const y = this.yByKey.get(body);
      if (y !== undefined && y._item !== null && y._item.deleted) {
        this.unmapTree(y);
      }
    }
  }

  /** Records body `body` as stored by head line `line` (null: by none). */
  setBodyOwner(body: NodeKey, line: NodeKey | null): void {
    const was = this.bodyOwner.get(body);
    if (was !== undefined && was !== line) {
      const set = this.bodiesOfLine.get(was);
      if (set !== undefined) {
        set.delete(body);
        if (set.size === 0) {
          this.bodiesOfLine.delete(was);
        }
      }
    }
    if (line === null) {
      this.bodyOwner.delete(body);
      return;
    }
    this.bodyOwner.set(body, line);
    let set = this.bodiesOfLine.get(line);
    if (set === undefined) {
      set = new Set();
      this.bodiesOfLine.set(line, set);
    }
    set.add(body);
  }

  /** Records `head` as head line `line`'s head (see heads). */
  setHead(head: NodeKey, line: NodeKey): void {
    const was = this.headOfLine.get(line);
    if (was !== undefined && was !== head && this.heads.get(was) === line) {
      this.heads.delete(was);
    }
    const old = this.heads.get(head);
    if (old !== undefined && old !== line) {
      this.headOfLine.delete(old);
    }
    this.heads.set(head, line);
    this.headOfLine.set(line, head);
  }

  /** Forgets `head` as a head (it is a run or a block now). */
  dropHead(head: NodeKey): void {
    const line = this.heads.get(head);
    if (line !== undefined) {
      this.heads.delete(head);
      if (this.headOfLine.get(line) === head) {
        this.headOfLine.delete(line);
      }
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
    this.setBodyOwner(key, null);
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
    const bodyOf = new Map(this.bodyOf);
    const bodyOwner = new Map(this.bodyOwner);
    const bodiesOfLine = new Map(
      [...this.bodiesOfLine].map(([k, v]) => [k, new Set(v)] as const),
    );
    const runParas = new Set(this.runParas);
    const heads = new Map(this.heads);
    const headOfLine = new Map(this.headOfLine);
    const movedRuns = new Set(this.movedRuns);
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
      refill(this.bodyOf, bodyOf);
      refill(this.bodyOwner, bodyOwner);
      refill(this.bodiesOfLine, bodiesOfLine);
      refillSet(this.runParas, runParas);
      refill(this.heads, heads);
      refill(this.headOfLine, headOfLine);
      refillSet(this.movedRuns, movedRuns);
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
      const holder = nodeMap.get(parent);
      if (
        holder !== undefined &&
        isHeadLineClass(klassOf(holder)) &&
        (holder as ElementNode).__first !== n.__key
      ) {
        // A block of a head line's body: the body's container.
        const body = this.bodyOf.get(n.__key);
        if (body !== undefined && this.csByKey.has(body)) {
          return body;
        }
      }
      n = holder;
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
    this.bodyOf.clear();
    this.bodyOwner.clear();
    this.bodiesOfLine.clear();
    this.runParas.clear();
    this.heads.clear();
    this.headOfLine.clear();
    this.movedRuns.clear();
  }
}

// ---------------------------------------------------------------------------
// Roles (what each Lexical node is to the binding, in its context)

export class Roles {
  private readonly memo = new Map<NodeKey, Role>();
  private readonly kinds = new Map<NodeKey, Kind>();
  private readonly segments = new Map<
    NodeKey,
    {segments: LineSegment[]; of: Map<NodeKey, LineSegment>; moved: boolean}
  >();
  constructor(readonly state: State) {}

  /**
   * The parts of head line `line`'s content as this write stores them (see
   * LineSegment), computed once: its head; then each paragraph a read made for
   * a run after a body, where it still is one (right after a body, and
   * holding nothing a run cannot store: alignment, indent, direction,
   * NodeState), as that run; every other block in the body that stores it
   * (see State#bodyOf), while that body is still one of this line's and
   * its blocks are together. A block no body here stores goes into the
   * body before it, else the one right after it, else a new body there.
   * Why: a run is edited where it is stored, and each body keeps its own
   * stored node, so that a collaborator's typing in either is kept; two
   * bodies are never merged into one (that would copy one of them).
   */
  $segmentsOf(line: ElementNode): LineSegment[] {
    return this.$segmentInfo(line).segments;
  }

  /**
   * Whether head line `line`'s children are in other parts than the last
   * read or write stored them in (see $segmentsOf), when its parts were
   * first computed: a new body, a block of another body or of none, a run
   * that is now a block. Its line is then written.
   */
  $segmentsMoved(line: ElementNode): boolean {
    return this.$segmentInfo(line).moved;
  }

  /** The segment of head line `line` that holds its child `child`. */
  $segmentOf(line: ElementNode, child: LexicalNode): LineSegment | null {
    return this.$segmentInfo(line).of.get(child.getKey()) ?? null;
  }

  private $segmentInfo(line: ElementNode): {
    segments: LineSegment[];
    of: Map<NodeKey, LineSegment>;
    moved: boolean;
  } {
    const key = line.getKey();
    let info = this.segments.get(key);
    if (info === undefined) {
      info = $segmentHeadLine(line, this.state);
      this.segments.set(key, info);
    }
    return info;
  }

  /**
   * The key of the container that stores `node`, a line, group, level or
   * block: a body's (see isBodyKey) for a block of a head line's body, else
   * that of $containerOf.
   */
  $containerKeyOf(node: LexicalNode): NodeKey {
    let from: LexicalNode = node;
    for (let p = node.getParent(); p !== null; p = p.getParent()) {
      const r = this.$role(p);
      if (r === 'root' || r === 'container') {
        return p.getKey();
      }
      if (r === 'line' && $isHeadLine(p)) {
        const seg = this.$segmentOf(p, from);
        if (seg !== null && seg.kind === 'body') {
          return seg.key;
        }
      }
      from = p;
    }
    invariant(false, '@lexical/y: node is not attached');
  }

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
    let p = this.$role(parent);
    if (p === 'line' && $isHeadLine(parent)) {
      const seg = this.$segmentOf(parent, node);
      if (seg === null || seg.kind !== 'body') {
        // A head line's head, or a run after a body: the line's own inline
        // content, as a wrapper's content is (no unit of its own).
        return 'wrapper';
      }
      // A block of a body: the body is a container of blocks.
      p = 'container';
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

  /**
   * The container (root or stored node) a line, group or level is in: for a
   * block of a head line's body, the head line (see $containerKeyOf).
   */
  $containerOf(node: LexicalNode): ElementNode {
    let from: LexicalNode = node;
    let p: ElementNode | null = node.getParent();
    while (p !== null) {
      const r = this.$role(p);
      if (r === 'root' || r === 'container') {
        return p;
      }
      if (r === 'line' && $isHeadLine(p)) {
        const seg = this.$segmentOf(p, from);
        if (seg !== null && seg.kind === 'body') {
          return p;
        }
      }
      from = p;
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

/**
 * Whether paragraph `node`, which a read made for a run after a body (see
 * State#runParas), can still be stored as that run: it holds something, and
 * nothing a run cannot store (its alignment, indent, direction, NodeState
 * other than a derived block id).
 */
function $isStoredRun(node: LexicalNode, state: State): node is ElementNode {
  if (!$isParagraphNode(node)) {
    return false;
  }
  if (!state.runParas.has(node.getKey()) && !$isMovedHead(node, state)) {
    return false;
  }
  const p = node.getLatest();
  if (
    p.__format !== 0 ||
    p.__indent !== 0 ||
    p.__dir !== null ||
    p.__first === null
  ) {
    return false;
  }
  const own = (p.exportJSON() as {$?: Record<string, unknown>}).$;
  return (
    own === undefined || Object.keys(own).every(k => k === blockIdState.key)
  );
}

/**
 * Whether paragraph `node` is the head of a head line that is gone, now in
 * another head line (a join of the next item into an item, or of an item
 * into the one before it): its text is stored where it is, the line's
 * marker after it deleted, so it is a run of the line it is in now.
 */
function $isMovedHead(node: ElementNode, state: State): boolean {
  const was = state.heads.get(node.getKey());
  if (was === undefined || was === node.getLatest().__parent) {
    return false;
  }
  const line = $getNodeByKey(was);
  return line === null || !line.isAttached();
}

/**
 * The bodies head line `line` stores, in their stored order (the line's own
 * sequence, from its unit's start to its marker).
 */
function storedBodiesOf(line: ElementNode, state: State): NodeKey[] {
  const unit = state.unitByKey.get(line.getKey());
  if (unit === undefined || unit.end === null) {
    return [];
  }
  const out: NodeKey[] = [];
  for (let it = unit.end.left; it !== null && !isEndItem(it); it = it.left) {
    if (!it.deleted && it.content instanceof ContentType) {
      const key = state.keyByY.get(it.content.type as YNode);
      if (key !== undefined && isBodyKey(key)) {
        out.push(key);
      }
    }
  }
  return out.reverse();
}

/**
 * The body of `stored` (a line's bodies in order) between the last body of
 * `segments` and body `next` (null: the end) that no child of the line is
 * in any more, or null.
 */
function vacatedBody(
  stored: NodeKey[],
  segments: LineSegment[],
  next: NodeKey | undefined,
  children: LexicalNode[],
  state: State,
): NodeKey | null {
  let from = -1;
  for (const seg of segments) {
    if (seg.kind === 'body') {
      from = Math.max(from, stored.indexOf(seg.key));
    }
  }
  const to = next === undefined ? stored.length : stored.indexOf(next);
  for (let i = from + 1; i < (to < 0 ? stored.length : to); i++) {
    const body = stored[i];
    if (!children.some(c => state.bodyOf.get(c.getKey()) === body)) {
      return body;
    }
  }
  return null;
}

/** See Roles#$segmentsOf. */
function $segmentHeadLine(
  line: ElementNode,
  state: State,
): {segments: LineSegment[]; of: Map<NodeKey, LineSegment>; moved: boolean} {
  const children = line.getChildren();
  const segments: LineSegment[] = [];
  const of = new Map<NodeKey, LineSegment>();
  let i = 0;
  if (children.length > 0 && $isHeadOf(children[0])) {
    const head: LineSegment = {kind: 'head', node: children[0] as ElementNode};
    segments.push(head);
    of.set(children[0].getKey(), head);
    state.setHead(children[0].getKey(), line.getKey());
    i = 1;
  } else {
    segments.push({kind: 'head', node: null});
  }
  const lineKey = line.getKey();
  const used = new Set<NodeKey>();
  let stored: NodeKey[] | undefined;
  let movedHead = false;
  const usable = (body: NodeKey | undefined): body is NodeKey => {
    if (body === undefined || used.has(body)) {
      return false;
    }
    const y = state.yByKey.get(body);
    if (y === undefined || (y._item !== null && y._item.deleted)) {
      return false;
    }
    // A body of another line that is still there stays that line's.
    const owner = state.bodyOwner.get(body);
    if (owner === undefined || owner === lineKey) {
      return true;
    }
    const holder = $getNodeByKey(owner);
    return holder === null || !holder.isAttached();
  };
  const push = (seg: LineSegment) => {
    segments.push(seg);
    if (seg.kind === 'body') {
      used.add(seg.key);
    }
  };
  for (; i < children.length; i++) {
    const c = children[i];
    const last = segments[segments.length - 1];
    if (last.kind === 'body' && $isStoredRun(c, state)) {
      if (!state.runParas.has(c.getKey())) {
        // A head a join moved here (see $isMovedHead): a run of this line.
        state.dropHead(c.getKey());
        state.runParas.add(c.getKey());
        state.movedRuns.add(c.getKey());
        movedHead = true;
      }
      const run: LineSegment = {kind: 'run', node: c};
      push(run);
      of.set(c.getKey(), run);
      continue;
    }
    const body = state.bodyOf.get(c.getKey());
    if (last.kind === 'body' && body === last.key) {
      last.blocks.push(c);
      of.set(c.getKey(), last);
      continue;
    }
    if (usable(body)) {
      const seg: LineSegment = {
        blocks: [c],
        isNew: false,
        key: body,
        kind: 'body',
      };
      push(seg);
      of.set(c.getKey(), seg);
      continue;
    }
    if (last.kind === 'body') {
      // A new block (or one of a body it cannot stay in) after a body.
      last.blocks.push(c);
      of.set(c.getKey(), last);
      continue;
    }
    // After the head or a run: a body the line stores there that no block
    // holds any more (its blocks were replaced by new nodes, as Enter at the
    // start of a block makes one), else the body right after it, else a new
    // body takes it.
    let k = i + 1;
    while (
      k < children.length &&
      !usable(state.bodyOf.get(children[k].getKey())) &&
      !$isStoredRun(children[k], state)
    ) {
      k++;
    }
    const next =
      k < children.length && !$isStoredRun(children[k], state)
        ? state.bodyOf.get(children[k].getKey())
        : undefined;
    const vacated = vacatedBody(
      (stored ??= storedBodiesOf(line, state)),
      segments,
      next,
      children,
      state,
    );
    const seg: LineSegment =
      vacated !== null && usable(vacated)
        ? {blocks: [], isNew: false, key: vacated, kind: 'body'}
        : usable(next)
          ? {blocks: [], isNew: false, key: next, kind: 'body'}
          : {blocks: [], isNew: true, key: state.newBodyKey(), kind: 'body'};
    push(seg);
    for (; i < k && i < children.length; i++) {
      seg.blocks.push(children[i]);
      of.set(children[i].getKey(), seg);
    }
    i--;
  }
  let moved = movedHead;
  for (const seg of segments) {
    if (seg.kind === 'body') {
      moved ||=
        seg.isNew ||
        seg.blocks.some(
          b =>
            state.bodyOf.get(b.getKey()) !== seg.key ||
            state.runParas.has(b.getKey()),
        );
    }
  }
  return {moved, of, segments};
}

export type {GroupSpec};
