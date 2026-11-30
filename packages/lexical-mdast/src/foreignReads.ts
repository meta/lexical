/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {
  Construct,
  Effects,
  Event,
  Extension as MicromarkExtension,
  ParseContext,
  Point,
  Resolver,
  TokenizeContext,
} from 'micromark-util-types';

import {parseEvents} from './cjkFriendly';
import {isForeignSyntax} from './cmarkGfmModel';
import {
  type AttemptRead,
  endAttempt,
  inheriting,
  readInAttempts,
} from './labelLookups';

// A parse that records what the constructs of syntax the pairing model of
// the cmark-gfm pass does not read (see `isForeignSyntax`) read, so that the
// model may judge an edit that none of them read: their tokens, and what
// they leave in the parser, are then as before, and so is how micromark
// reads the rest. Each attempt reads from the character before it, which it
// may test, to the furthest character it or an attempt inside it consumed,
// and the one after, which it looked at; and what it serializes, and all of
// the content before it where it looks at the events.

/** What a parse of a document read through the constructs of foreign syntax. */
export interface ForeignReads {
  /** micromark's reading of the document. */
  readonly events: Event[];
  /** Whether such a construct read the character at each offset. */
  readonly isRead: Uint8Array;
  /**
   * For each offset, one more than where the latest attempt that read it
   * started, or 0 where none read it: which construct start an edit there
   * tells apart, for learning per construct start what parses find; null
   * where the records are not known.
   */
  readonly readBy: Int32Array | null;
  /**
   * The spans of the attempts that succeeded with a resolver of their own,
   * which may change the events of more than they read.
   */
  readonly resolved: readonly [start: number, end: number][];
}

// What the parse under way records, the attempts it is inside of, and how
// many resolvers of foreign syntax run, whose reads it does not record. A
// parse that starts inside another, from a construct of syntax of your own,
// keeps the other's to give back as it ends.
let reads: [start: number, end: number, owner: number][] | null = null;
let resolved: [start: number, end: number][] | null = null;
const attempts: (AttemptRead & {start: number})[] = [];
let resolving = 0;
// The context that foreign syntax is given for each of micromark's, so that
// its tokenizer, its check before an attempt and its resolvers are given the
// same one, as micromark gives them.
let contexts: WeakMap<TokenizeContext, TokenizeContext> | null = null;
// The construct that each copy of a construct tracked is of, which the
// context of an attempt gives as its current construct.
let originals: WeakMap<Construct, Construct> | null = null;
// The copy of each `resolveAll` tracked: micromark runs one once, however
// many constructs or codes hold it, by its identity.
let resolveAlls: WeakMap<Resolver, Resolver> | null = null;
// The effects of each tokenizer whose `consume` records the attempts.
let trackedEffects: WeakSet<Effects> | null = null;
// Each strict extension list, with the constructs of foreign syntax tracked,
// or null without one. Made on first use, so nothing runs as the module
// loads.
let trackedSyntax: WeakMap<
  MicromarkExtension[],
  MicromarkExtension[] | null
> | null = null;

/**
 * Records that the parse under way read from `start` to `end`, for the
 * attempt that started at `owner`: by default the innermost attempt under
 * way, or `start` outside any.
 */
function record(start: number, end: number, owner?: number): void {
  if (reads) {
    reads.push([
      start,
      end,
      owner !== undefined
        ? owner
        : attempts.length > 0
          ? attempts[attempts.length - 1].start
          : start,
    ]);
  }
}

/** `context` with what a construct reads of its events and text recorded. */
function trackContext(context: TokenizeContext): TokenizeContext {
  contexts ||= new WeakMap();
  let tracked = contexts.get(context);
  if (!tracked) {
    tracked = new Proxy(context, {
      get(target, key, receiver) {
        if (key === 'currentConstruct') {
          const current = Reflect.get(target, key, receiver);
          return (current && originals && originals.get(current)) || current;
        }
        if (resolving > 0) {
          return Reflect.get(target, key, receiver);
        }
        if (key === 'events') {
          const {events} = target;
          if (events.length > 0) {
            record(events[0][1].start.offset - 1, target.now().offset);
          }
        } else if (key === 'sliceSerialize' || key === 'sliceStream') {
          const slice: unknown = Reflect.get(target, key, receiver);
          return (token: {end: Point; start: Point}, ...rest: unknown[]) => {
            record(token.start.offset - 1, token.end.offset);
            return Reflect.apply(slice as () => unknown, target, [
              token,
              ...rest,
            ]);
          };
        }
        return Reflect.get(target, key, receiver);
      },
    });
    contexts.set(context, tracked);
  }
  return tracked;
}

/**
 * `resolver`, given the context that the tokenizer of its construct is, and
 * called on `receiver` where micromark calls it on the construct.
 */
function trackResolver(
  resolver: Resolver,
  receiver: Construct | undefined,
): Resolver {
  return function (this: unknown, events, context) {
    resolving++;
    try {
      return resolver.call(receiver ?? this, events, trackContext(context));
    } finally {
      resolving--;
    }
  };
}

/** `construct`, recording what each attempt of it reads. */
function trackConstruct(construct: Construct): Construct {
  const {previous, tokenize} = construct;
  if (typeof tokenize !== 'function') {
    return construct;
  }
  const hasResolver = Boolean(construct.resolveAll || construct.resolveTo);
  // Its resolvers are given the context its tokenizer is. micromark calls
  // `resolve` and `resolveTo` on the construct, and `resolveAll` apart from
  // it.
  const resolvers: Partial<Construct> = {};
  for (const key of ['resolve', 'resolveAll', 'resolveTo'] as const) {
    const resolver = construct[key];
    if (resolver) {
      if (key === 'resolveAll') {
        resolveAlls ||= new WeakMap();
        let wrapped = resolveAlls.get(resolver);
        if (!wrapped) {
          wrapped = trackResolver(resolver, undefined);
          resolveAlls.set(resolver, wrapped);
        }
        resolvers[key] = wrapped;
      } else {
        resolvers[key] = trackResolver(resolver, construct);
      }
    }
  }
  const tracked = inheriting(construct, {
    ...resolvers,
    // The check before an attempt reads the character before it, even where
    // it lets no attempt start.
    ...(previous && {
      previous(code) {
        const at = this.now().offset;
        record(at - 1, at);
        return previous.call(trackContext(this), code);
      },
    }),
    tokenize(effects, ok, nok) {
      const now = () => this.now().offset;
      // The tokenizer shares its effects with every attempt inside this one,
      // so `consume` records how far each attempt under way reads.
      trackedEffects ||= new WeakSet();
      if (!trackedEffects.has(effects)) {
        trackedEffects.add(effects);
        const {consume} = effects;
        effects.consume = code => {
          // Most of a document is read outside any attempt.
          if (attempts.length > 0) {
            readInAttempts(attempts, now());
          }
          consume(code);
        };
      }
      const start = now();
      const attempt = {max: start - 1, start};
      attempts.push(attempt);
      const end = (isOk: boolean) => {
        const span: [number, number] = [
          start - 1,
          Math.max(endAttempt(attempts, attempt) + 1, now()),
        ];
        record(span[0], span[1], start);
        if (isOk && hasResolver && resolved) {
          resolved.push(span);
        }
      };
      return tokenize.call(
        trackContext(this),
        effects,
        code => {
          end(true);
          return ok(code);
        },
        code => {
          end(false);
          return nok(code);
        },
      );
    },
  });
  originals ||= new WeakMap();
  originals.set(tracked, construct);
  return tracked;
}

/** `extension`, with each of its constructs tracked. */
function trackExtension(extension: MicromarkExtension): MicromarkExtension {
  const tracked: Record<string, unknown> = {};
  for (const hook in extension) {
    const byCode: unknown = Reflect.get(extension, hook);
    if (
      hook === 'disable' ||
      hook === 'attentionMarkers' ||
      !byCode ||
      typeof byCode !== 'object'
    ) {
      tracked[hook] = byCode;
      continue;
    }
    const constructs: Record<string, unknown> = {};
    for (const code in byCode) {
      const value: unknown = Reflect.get(byCode, code);
      constructs[code] = Array.isArray(value)
        ? value.map(trackConstruct)
        : value
          ? trackConstruct(value as Construct)
          : value;
    }
    tracked[hook] = constructs;
  }
  return tracked as MicromarkExtension;
}

/**
 * micromark's reading of `markdown` with `extensions`, and what the
 * constructs of the foreign syntax among them read; null where there is
 * none. `prepare` is `parseEvents`'.
 *
 * @internal
 */
export function parseRecordingForeignReads(
  markdown: string,
  extensions: MicromarkExtension[],
  prepare?: (parser: ParseContext) => void,
): ForeignReads | null {
  trackedSyntax ||= new WeakMap();
  let syntax = trackedSyntax.get(extensions);
  if (syntax === undefined) {
    syntax = extensions.some(isForeignSyntax)
      ? extensions.map(extension =>
          isForeignSyntax(extension) ? trackExtension(extension) : extension,
        )
      : null;
    trackedSyntax.set(extensions, syntax);
  }
  if (!syntax) {
    return null;
  }
  const outer = {attempts: attempts.splice(0), reads, resolved, resolving};
  const own: [number, number, number][] = [];
  const ownResolved: [number, number][] = [];
  reads = own;
  resolved = ownResolved;
  resolving = 0;
  try {
    const events = parseEvents(markdown, syntax, prepare);
    // Each span adds one at its start and takes one off after its end.
    const depth = new Int32Array(markdown.length + 1);
    for (const [start, end] of own) {
      depth[Math.max(0, start)]++;
      depth[Math.min(markdown.length, end + 1)]--;
    }
    const isRead = new Uint8Array(markdown.length);
    for (let i = 0, held = 0; i < markdown.length; i++) {
      held += depth[i];
      isRead[i] = held > 0 ? 1 : 0;
    }
    // The latest attempt start that read each offset: the spans by their
    // attempt's start, latest first, each marking only what no later one
    // marked; `next` skips what is marked, so that each offset is marked
    // once.
    const readBy = new Int32Array(markdown.length);
    const next = new Int32Array(markdown.length + 1);
    for (let i = 0; i <= markdown.length; i++) {
      next[i] = i;
    }
    const findUnmarked = (offset: number) => {
      let found = offset;
      while (next[found] !== found) {
        found = next[found];
      }
      while (next[offset] !== found) {
        const up = next[offset];
        next[offset] = found;
        offset = up;
      }
      return found;
    };
    for (const [start, end, owner] of own.sort((a, b) => b[2] - a[2])) {
      const last = Math.min(markdown.length - 1, end);
      for (
        let i = findUnmarked(Math.max(0, start));
        i <= last;
        i = findUnmarked(i)
      ) {
        readBy[i] = Math.max(0, owner) + 1;
        next[i] = i + 1;
      }
    }
    return {events, isRead, readBy, resolved: ownResolved};
  } finally {
    ({reads, resolved, resolving} = outer);
    attempts.length = 0;
    attempts.push(...outer.attempts);
  }
}
