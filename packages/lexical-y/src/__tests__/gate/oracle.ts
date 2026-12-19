/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- the gate reads Yjs
   internals (the item store) and untyped JSON records */

// The oracle's model and classes. See README.md for what each class means.

import {ContentFormat, ContentString, Item} from '@y/y';

/** The classes a run can have, most severe first (a run's primary class). */
export const CLASS_ORDER = [
  'fixture-error',
  'storage-loss',
  'duplication',
  'typed-loss',
  'divergence',
  'residual-z',
  'editor-error',
  'invariant-paired',
  'invariant-flat',
  'format-new-lost',
  'format-old-back',
  'warning-contract',
  'held-format',
] as const;

/** The gate: a run with one of these fails the gate. */
export const GATE_CLASSES: readonly string[] = [
  'storage-loss',
  'typed-loss',
  'divergence',
];

/** The marker of the faults the gate injects (see faults.ts). */
export const INJECTED_FAULT = 'gate one-shot fault';

/** Characters typed by the burst: private use code points. */
export const isTyped = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return c >= 0xe000 && c < 0xf8ff;
};

export type Bag = Record<string, number>;

export const bag = (s: string): Bag => {
  const out: Bag = {};
  for (const ch of s) {
    out[ch] = (out[ch] ?? 0) + 1;
  }
  return out;
};

export const addBag = (into: Bag, b: Bag, k = 1) => {
  for (const [ch, n] of Object.entries(b)) {
    into[ch] = (into[ch] ?? 0) + k * n;
  }
  return into;
};

export const diffBag = (after: Bag, before: Bag): Bag => {
  const out: Bag = {};
  for (const ch of new Set([...Object.keys(after), ...Object.keys(before)])) {
    const d = (after[ch] ?? 0) - (before[ch] ?? 0);
    if (d) {
      out[ch] = d;
    }
  }
  return out;
};

/**
 * The requested-edit model. `exact` is the requested character delta with
 * every operation applied. Text edits are requested: their typed
 * characters must survive. A refused structural operation may leave
 * characters it removed (`optUp`) or lack characters it added (`optDown`).
 * Characters a text edit deleted may come back only when a refusal was
 * reported (`soft`).
 */
export class Intent {
  base: Bag = {};
  exact: Bag = {};
  optUp: Bag = {};
  optDown: Bag = {};
  soft: Bag = {};
  typed = new Set<string>();
  events: {type: string; kind: string; d: Bag}[] = [];
  text(d: Bag, type: string) {
    addBag(this.exact, d);
    for (const [ch, n] of Object.entries(d)) {
      if (n < 0) {
        this.soft[ch] = (this.soft[ch] ?? 0) - n;
      }
    }
    if (Object.keys(d).length) {
      this.events.push({d, kind: 'text', type});
    }
  }
  structure(d: Bag, type: string) {
    addBag(this.exact, d);
    for (const [ch, n] of Object.entries(d)) {
      if (n < 0) {
        this.optUp[ch] = (this.optUp[ch] ?? 0) - n;
      } else {
        this.optDown[ch] = (this.optDown[ch] ?? 0) + n;
      }
    }
    if (Object.keys(d).length) {
      this.events.push({d, kind: 'structure', type});
    }
  }
  peer(s: string, type: string) {
    addBag(this.exact, bag(s));
    this.events.push({d: bag(s), kind: 'peer', type});
  }
  bounds(refusalReported: boolean) {
    const lo: Bag = {};
    const hi: Bag = {};
    const keys = new Set([
      ...Object.keys(this.base),
      ...Object.keys(this.exact),
      ...Object.keys(this.optUp),
      ...Object.keys(this.soft),
    ]);
    for (const ch of keys) {
      const e = (this.base[ch] ?? 0) + (this.exact[ch] ?? 0);
      lo[ch] = Math.max(0, e - (this.optDown[ch] ?? 0));
      hi[ch] =
        e +
        (this.optUp[ch] ?? 0) +
        (refusalReported ? (this.soft[ch] ?? 0) : 0);
    }
    return {hi, lo};
  }
}

// ---------------------------------------------------------------------------
// The storage invariant (GATE_INVARIANT=1), checked after every transaction
// on every peer and on the fresh reader:
// - paired grammar (layout 3 covered keys: t, k, f:, p:, w:,
//   s:<state>\u001f<m>; in a root recording layout 4, flat s:<key> too):
//   every live opener has a live end of its key after it in the same
//   container that names it, and every live end names such an opener;
// - flat keys (s:<key> without \u001f): per countable unit the value a Yjs
//   read gives must equal the session's expected value for that character
//   (none, unless the nodestate family requested one). In a layout 4 root
//   the flat values are folded as paired runs.

const isCoveredLayout3 = (key: string) => {
  if (key.length === 1) {
    return key === 't' || key === 'k';
  }
  if (key.charCodeAt(1) !== 58) {
    return false;
  }
  const c = key.charCodeAt(0);
  if (c === 102 || c === 112 || c === 119) {
    return true;
  }
  if (c === 115) {
    return key.indexOf('\u001f', 2) >= 0;
  }
  return false;
};
const isFlat = (key: string) =>
  key.startsWith('s:') && key.indexOf('\u001f', 2) < 0;
const isEndValue = (v: unknown) => Array.isArray(v) && v.length > 0;
const endTarget = (it: any) => {
  const v = it.content.value as unknown[];
  const ok = (x: unknown, m: number) =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= m;
  if (v.length === 1 && ok(v[0], 1)) {
    const c = it.id.clock - (v[0] as number);
    return c >= 0 ? `${it.id.client}:${c}` : null;
  }
  if (v.length === 2 && ok(v[0], 0) && ok(v[1], 0)) {
    return `${v[0]}:${v[1]}`;
  }
  return null;
};

const recordsLayout4 = (c: any): boolean => {
  let n: any = c;
  while (n) {
    try {
      if (n.getAttr && n.getAttr('lexical-y:4') === true) {
        return true;
      }
    } catch {
      // Not readable: keep looking up.
    }
    n = n._item ? n._item.parent : null;
  }
  try {
    for (const t of c.doc?.share?.values?.() ?? []) {
      if ((t as any).getAttr && (t as any).getAttr('lexical-y:4') === true) {
        return true;
      }
    }
  } catch {
    // Not readable: not layout 4.
  }
  return false;
};

export function invariantHits(
  doc: any,
  expectFlat: (ch: string) => Record<string, unknown> | null,
  checkFlat: boolean,
  flatOnly: boolean,
): string[] {
  const containers = new Set<any>();
  for (const structs of doc.store.clients.values()) {
    for (const it of structs) {
      if (it instanceof Item && it.parentSub === null && it.parent) {
        containers.add(it.parent);
      }
    }
  }
  const hits: string[] = [];
  for (const c of containers) {
    const openers = new Map<string, any>();
    const paired = new Set<string>();
    const flat = new Map<string, unknown>();
    const layout4 = recordsLayout4(c);
    const isCovered = (key: string) =>
      isCoveredLayout3(key) || (layout4 && isFlat(key));
    const flatStacks = new Map<
      string,
      {id: string; v: unknown; p: boolean}[]
    >();
    const flatPaired = new Set<string>();
    if (layout4) {
      const pos = new Map<string, {i: number; key: string; ok: boolean}>();
      let i = 0;
      for (let x = c._start; x !== null; x = x.right) {
        if (x.deleted || !(x.content instanceof ContentFormat)) {
          continue;
        }
        const k = (x.content as any).key;
        const v = (x.content as any).value;
        const xid = `${x.id.client}:${x.id.clock}`;
        if (isFlat(k)) {
          if (isEndValue(v)) {
            const t = endTarget(x);
            const o = t ? pos.get(t) : undefined;
            if (o && o.key === k && o.ok && o.i < i) {
              flatPaired.add(t!);
            }
          } else {
            pos.set(xid, {i, key: k, ok: v !== null});
          }
        }
        i++;
      }
    }
    const flatTop = () => {
      flat.clear();
      for (const [k, st] of flatStacks) {
        const t = st.length ? st[st.length - 1].v : null;
        if (t !== null && t !== undefined) {
          flat.set(k, t);
        }
      }
    };
    for (let it = c._start; it !== null; it = it.right) {
      if (it.deleted) {
        continue;
      }
      if (it.content instanceof ContentFormat) {
        const {key, value} = it.content as any;
        const id = `${it.id.client}:${it.id.clock}`;
        if (checkFlat && layout4 && isFlat(key)) {
          const st = flatStacks.get(key) ?? [];
          flatStacks.set(key, st);
          const topPaired = () => {
            for (let j = st.length - 1; j >= 0; j--) {
              if (st[j].p) {
                return j;
              }
            }
            return -1;
          };
          const dropUnpairedAbove = (j: number) => {
            for (let q = st.length - 1; q > j; q--) {
              if (!st[q].p) {
                st.splice(q, 1);
              }
            }
          };
          if (isEndValue(value)) {
            if (st.length) {
              const t = endTarget(it);
              const i = t ? st.findIndex(e => e.id === t) : -1;
              if (i >= 0) {
                for (let q = st.length - 1; q > i; q--) {
                  if (!st[q].p) {
                    st.splice(q, 1);
                  }
                }
                st.splice(i, 1);
              } else {
                dropUnpairedAbove(topPaired());
              }
            }
          } else {
            const pd = flatPaired.has(id);
            if (!pd) {
              dropUnpairedAbove(topPaired());
            }
            st.push({id, p: pd, v: Array.isArray(value) ? null : value});
          }
          flatTop();
        }
        if (!flatOnly && isCovered(key)) {
          if (isEndValue(value)) {
            const t = endTarget(it);
            const o = t ? openers.get(t) : undefined;
            if (!o || (o.content as any).key !== key) {
              hits.push(`dangling-end ${key} ${id}->${t}`);
            } else {
              paired.add(t!);
            }
          } else {
            openers.set(id, it);
          }
        } else if (checkFlat && isFlat(key) && !layout4) {
          if (value === null) {
            flat.delete(key);
          } else {
            flat.set(key, value);
          }
        }
      } else if (checkFlat && it.countable && !it.deleted) {
        if (it.content instanceof ContentString) {
          const str = (it.content as any).str as string;
          for (const ch of str) {
            const want = expectFlat(ch) ?? {};
            const got = Object.fromEntries(flat);
            if (
              JSON.stringify(Object.entries(got).sort()) !==
              JSON.stringify(Object.entries(want).sort())
            ) {
              hits.push(
                `flat ${JSON.stringify(got)} on '${ch
                  .codePointAt(0)!
                  .toString(16)}' expected ${JSON.stringify(want)}`,
              );
              break;
            }
          }
        } else if (flat.size) {
          const ct = it.content as any;
          const ty = ct.type ?? ct.embed;
          let name = '';
          try {
            name =
              ty?.getAttr?.('t') ?? ty?.name ?? ty?.constructor?.name ?? '';
          } catch {
            // No readable name.
          }
          hits.push(
            `flat ${JSON.stringify(Object.fromEntries(flat))} on an embed (${
              ct.constructor.name
            }${name ? ' ' + name : ''} ${it.id.client}:${it.id.clock})`,
          );
        }
      }
    }
    for (const [id, o] of openers) {
      if (!paired.has(id)) {
        hits.push(
          `unpaired-opener ${(o.content as any).key}=${JSON.stringify(
            (o.content as any).value,
          )} ${id}`,
        );
      }
    }
  }
  return hits;
}
