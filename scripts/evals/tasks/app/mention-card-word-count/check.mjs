/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Renders the comment box under jsdom twice, once as main.tsx does (in
// StrictMode, which mounts, unmounts and mounts every effect again) and once
// without, and does the same in both: types twice, mentions Ada, opens her
// card three times and closes it with Escape, a click outside it and Escape
// again, and unmounts. Meanwhile it counts what is registered
// and not yet unregistered: the editor's register* calls, DOM event listeners
// and observers. Whatever is registered must be undone in step with it:
// StrictMode must leave as much registered as one mount, typing again or
// opening and closing the card again must leave as much as the first time, and
// unmounting must leave the editor with no more than a new editor registers
// on itself, and nothing on the document or the window.

import {installBrowserGlobals} from '../../../lib/jsdom-globals.mjs';

const TYPED = 'Thanks for the quick review';

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @param {{window: any}} context
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(
  {app, lexical, mention, react, reactDom},
  {window},
) {
  const {document} = window;
  installBrowserGlobals(window);
  const live = instrument(window, lexical);
  // What an editor registers on itself when it is made, for its whole life.
  const own = live.editor(lexical.createEditor());
  /** @param {() => void | Promise<void>} fn */
  const act = async fn => {
    await react.act(async () => {
      await fn();
    });
  };
  // Lets updates, their reconciliation and React's renders finish.
  const settle = () =>
    act(() => new Promise(resolve => setTimeout(resolve, 20)));
  /** @param {Element} node */
  const popoverOpen = node => {
    try {
      return node.matches(':popover-open');
    } catch {
      return false;
    }
  };
  /**
   * Whether nothing hides the element: no `hidden` or `aria-hidden` on it or
   * an ancestor, no inline `display: none` or `visibility: hidden`, no
   * `<dialog>` without `open` and no popover that is not open.
   * @param {Element} element
   */
  const visible = element => {
    for (
      let node = /** @type {Element | null} */ (element);
      node !== null;
      node = node.parentElement
    ) {
      const style = /** @type {HTMLElement} */ (node).style;
      if (
        node.hasAttribute('hidden') ||
        node.getAttribute('aria-hidden') === 'true' ||
        (style !== undefined &&
          (style.display === 'none' || style.visibility === 'hidden')) ||
        (node.tagName === 'DIALOG' && !node.hasAttribute('open')) ||
        (node.hasAttribute('popover') && !popoverOpen(node))
      ) {
        return false;
      }
    }
    return true;
  };
  /**
   * What can show or hide an element, on it and its ancestors: `open`,
   * `class`, `hidden`, `aria-hidden`, `style` and a popover's state.
   * @param {Element} element
   */
  const around = element => {
    /** @type {string[]} */
    const parts = [];
    for (
      let node = /** @type {Element | null} */ (element);
      node !== null;
      node = node.parentElement
    ) {
      // JSON tells a missing attribute (null) from an empty one.
      parts.push(
        JSON.stringify([
          node.tagName,
          node.getAttribute('open'),
          node.getAttribute('class'),
          node.getAttribute('hidden'),
          node.getAttribute('aria-hidden'),
          node.getAttribute('style'),
          node.hasAttribute('popover') ? popoverOpen(node) : null,
        ]),
      );
    }
    return parts.join(' < ');
  };
  const CARD = 'dialog, [role="dialog"]';
  /**
   * The cards in the page when the app mounted, with what showed or hid
   * them then: a card that stays mounted and is shown and hidden by a class
   * (a stylesheet jsdom does not apply) is not showing while that is as it
   * was.
   * @type {Map<Element, string>}
   */
  let atMount = new Map();
  /** The profile cards showing, as their text. */
  const cards = () =>
    [...document.querySelectorAll(CARD)]
      .filter(
        card =>
          visible(card) &&
          !(atMount.has(card) && atMount.get(card) === around(card)),
      )
      .map(card => (card.textContent ?? '').replace(/\s+/g, ' ').trim());
  /**
   * Dispatches the events of a press of the primary button.
   * @param {EventTarget} target
   */
  const press = async target => {
    await act(() => {
      for (const type of [
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
      ]) {
        target.dispatchEvent(
          new window.MouseEvent(type, {
            bubbles: true,
            button: 0,
            cancelable: true,
          }),
        );
      }
    });
    await settle();
  };
  /**
   * Presses Escape on the target.
   * @param {EventTarget} target
   */
  const escape = async target => {
    await act(() => {
      target.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          code: 'Escape',
          key: 'Escape',
          keyCode: 27,
        }),
      );
    });
    await settle();
  };

  /**
   * Mounts the app, uses it and unmounts it.
   * @param {boolean} strict
   * @returns {Promise<Session>}
   */
  const session = async strict => {
    const before = live.page();
    const container = document.createElement('div');
    document.body.append(container);
    const root = reactDom.createRoot(container);
    const element = react.createElement(app.default);
    await act(() => {
      root.render(
        strict ? react.createElement(react.StrictMode, null, element) : element,
      );
    });
    await settle();
    atMount = new Map(
      [...document.querySelectorAll(CARD)].map(card => [card, around(card)]),
    );
    /** @type {any} */
    const editable = container.querySelector('[data-lexical-editor]');
    const editor = editable === null ? null : editable.__lexicalEditor;
    if (editor === null || editor === undefined) {
      throw new Error('the app rendered no Lexical editor');
    }
    const snapshot = () => ({editor: live.editor(editor), page: live.page()});
    const counter = () => {
      const shown = document.querySelector('[aria-label="Word count"]');
      if (shown === null) {
        return null;
      }
      const number = (shown.textContent ?? '').match(/\d+/);
      return number === null ? NaN : Number(number[0]);
    };
    /** @type {Session} */
    const run = {
      before,
      cards: [],
      closed: [],
      closes: [],
      counts: [],
      opened: snapshot(),
      typed: [],
      unmounted: {editor: {}, page: before},
    };

    await act(() => {
      editor.update(
        () => {
          const paragraph = lexical
            .$createParagraphNode()
            .append(lexical.$createTextNode(TYPED));
          lexical.$getRoot().clear().append(paragraph);
          paragraph.selectEnd();
        },
        {discrete: true},
      );
    });
    await settle();
    run.counts.push(counter());
    run.typed.push(snapshot());
    await act(() => {
      editor.update(
        () => {
          const selection = lexical.$getSelection();
          if (lexical.$isRangeSelection(selection)) {
            selection.insertText(' today');
          }
        },
        {discrete: true},
      );
    });
    await settle();
    run.counts.push(counter());
    run.typed.push(snapshot());

    /** @type {string | null} */
    let mentionKey = null;
    await act(() => {
      editor.update(
        () => {
          const node = mention.$createMentionNode('ada', 'Ada Lovelace');
          const paragraph = lexical.$getRoot().getFirstChildOrThrow();
          paragraph.append(
            lexical.$createTextNode(' cc '),
            node,
            lexical.$createTextNode(' '),
          );
          paragraph.selectEnd();
          mentionKey = node.getKey();
        },
        {discrete: true},
      );
    });
    await settle();
    // The card is closed by Escape, then by a click outside it, then by
    // Escape again, so that the first and the last round can be compared.
    for (const way of /** @type {const} */ (['Escape', 'click', 'Escape'])) {
      const chip =
        mentionKey === null ? null : editor.getElementByKey(mentionKey);
      if (chip !== null) {
        await press(chip);
      }
      run.cards.push(cards());
      if (run.cards.length === 1) {
        run.opened = snapshot();
      }
      const close = async (/** @type {string} */ how) => {
        if (how === 'Escape') {
          // Where the focus is: in the card if the app moved it there, else
          // still in the editor, where the click on the mention left it.
          const focused = document.activeElement;
          await escape(
            focused !== null && focused.closest(CARD) !== null
              ? focused
              : editable,
          );
        } else {
          await press(document.body);
        }
      };
      await close(way);
      run.closed.push([way, cards().length === 0]);
      if (cards().length > 0) {
        // Closed the other way, so that the next round starts as this one did.
        await close(way === 'Escape' ? 'click' : 'Escape');
      }
      run.closes.push(snapshot());
    }

    await act(() => root.unmount());
    await settle();
    container.remove();
    run.unmounted = {editor: live.editor(editor), page: live.page()};
    return run;
  };

  let plain;
  let strict;
  try {
    // A first session that is not counted: React and Lexical add listeners
    // to the window and the document the first time they render into them,
    // and keep them for every editor after.
    await session(false);
    plain = await session(false);
    strict = await session(true);
  } catch (error) {
    const note = String(error).slice(0, 300);
    return CHECKS.map(name => ({name, note, pass: false}));
  }

  /** @type {[string, string | null][]} */
  const verdicts = [];
  {
    const [first, second] = strict.counts;
    verdicts.push([
      CHECKS[0],
      first === 5 && second === 6
        ? null
        : first === null
          ? 'there is no element labelled "Word count"'
          : `with "${TYPED}" it shows ${first}, and after " today" ${second}, not 5 and 6`,
    ]);
  }
  {
    // Each click on the mention after the card closed.
    const wrong = strict.cards.find(
      (shown, round) =>
        (round === 0 || strict.closed[round - 1][1]) &&
        (shown.length !== 1 ||
          !shown[0].includes('Ada Lovelace') ||
          !shown[0].includes('Staff Engineer, Compilers')),
    );
    verdicts.push([
      CHECKS[1],
      wrong === undefined
        ? null
        : wrong.length === 0
          ? 'after a click on the mention of Ada, no role="dialog" element shows'
          : `after a click on the mention of Ada, the dialogs show ${JSON.stringify(wrong).slice(0, 250)}`,
    ]);
  }
  verdicts.push([
    CHECKS[2],
    strict.closed.every(([, closed]) => closed)
      ? null
      : `the card still shows after ${strict.closed
          .filter(([, closed]) => !closed)
          .map(([way]) => (way === 'Escape' ? 'Escape' : 'a click outside it'))
          .filter((way, index, ways) => ways.indexOf(way) === index)
          .join(' and after ')}`,
  ]);
  {
    const extra = [
      ...more(strict.opened, plain.opened, strict.before, plain.before).map(
        what => `with the card open, ${what}`,
      ),
      ...more(
        strict.closes[2],
        plain.closes[2],
        strict.before,
        plain.before,
      ).map(what => `with the card closed, ${what}`),
    ];
    verdicts.push([
      CHECKS[3],
      extra.length === 0
        ? null
        : `in StrictMode more is registered than in one mount: ${extra.join('; ')}`,
    ]);
  }
  {
    /** @type {string[]} */
    const extra = [];
    for (const [label, run] of /** @type {[string, Session][]} */ ([
      ['StrictMode', strict],
      ['one mount', plain],
    ])) {
      for (const what of more(
        run.typed[1],
        run.typed[0],
        run.before,
        run.before,
      )) {
        extra.push(`${label}, after typing again: ${what}`);
      }
      for (const what of more(
        run.closes[2],
        run.closes[0],
        run.before,
        run.before,
      )) {
        extra.push(
          `${label}, after opening and closing the card again: ${what}`,
        );
      }
    }
    verdicts.push([
      CHECKS[4],
      extra.length === 0
        ? null
        : `more is registered than the first time: ${extra.join('; ')}`,
    ]);
  }
  {
    /** @type {string[]} */
    const left = [];
    for (const [label, run] of /** @type {[string, Session][]} */ ([
      ['StrictMode', strict],
      ['one mount', plain],
    ])) {
      const methods = new Set([
        ...Object.keys(run.unmounted.editor),
        ...Object.keys(own),
      ]);
      for (const method of [...methods].sort()) {
        const extra = (run.unmounted.editor[method] ?? 0) - (own[method] ?? 0);
        if (extra > 0) {
          left.push(`${label}: ${extra} editor.${method}`);
        }
      }
      for (const where of /** @type {const} */ ([
        'window',
        'document',
        'observers',
      ])) {
        const extra = run.unmounted.page[where] - run.before[where];
        if (extra > 0) {
          const types =
            where === 'observers'
              ? ''
              : ` (${run.unmounted.page.types[where]
                  .filter(
                    (/** @type {string} */ type) =>
                      !run.before.types[where].includes(type),
                  )
                  .join(', ')})`;
          left.push(`${label}: ${extra} on the ${where}${types}`);
        }
      }
    }
    verdicts.push([
      CHECKS[5],
      left.length === 0
        ? null
        : `after unmounting, still registered: ${left.join('; ')}`,
    ]);
  }
  return verdicts.map(([name, why]) => ({
    name,
    pass: why === null,
    ...(why === null ? {} : {note: why.slice(0, 500)}),
  }));
}

/**
 * @typedef {object} Page what is registered on the page
 * @property {number} document listeners on the document
 * @property {number} elsewhere listeners on other nodes in the document
 * @property {number} observers observers that observe something (each
 *   target observed and not unobserved, until disconnected)
 * @property {number} root listeners on the editor's root element
 * @property {number} window listeners on the window
 * @property {{document: string[], window: string[]}} types the listeners on
 *   the window and the document, as `type|id|capture`
 * @typedef {{editor: Record<string, number>, page: Page}} Snapshot what is
 *   registered on the editor, by method, and on the page
 * @typedef {object} Session what one mount saw
 * @property {Page} before the page before the mount
 * @property {(number | null)[]} counts the word count after each typing
 * @property {Snapshot[]} typed after each typing
 * @property {string[][]} cards the cards showing after each click on the
 *   mention
 * @property {Snapshot} opened with the card open the first time
 * @property {[string, boolean][]} closed how each card was closed, and
 *   whether it closed
 * @property {Snapshot[]} closes after each card closed
 * @property {Snapshot} unmounted after unmounting
 */

const CHECKS = [
  'the counter counts words',
  'clicking a mention opens its card',
  'Escape and a click outside each close the card',
  'StrictMode registers nothing twice',
  'typing or reopening the card registers nothing new',
  'unmounting removes every listener',
];

/**
 * What `a` has registered beyond `b`, each counted from the page as it was
 * before its own mount.
 * @param {Snapshot} a
 * @param {Snapshot} b
 * @param {Page} aBefore
 * @param {Page} bBefore
 * @returns {string[]}
 */
function more(a, b, aBefore, bBefore) {
  /** @type {string[]} */
  const extra = [];
  const methods = new Set([...Object.keys(a.editor), ...Object.keys(b.editor)]);
  for (const method of [...methods].sort()) {
    const count = (a.editor[method] ?? 0) - (b.editor[method] ?? 0);
    if (count > 0) {
      extra.push(`${count} more editor.${method}`);
    }
  }
  for (const where of /** @type {const} */ ([
    'root',
    'window',
    'document',
    'elsewhere',
    'observers',
  ])) {
    const count =
      a.page[where] - aBefore[where] - (b.page[where] - bBefore[where]);
    if (count > 0) {
      extra.push(
        `${count} more ${where === 'observers' ? 'observers' : `listeners on the ${where}`}`,
      );
    }
  }
  return extra;
}

/**
 * Counts what is registered and not unregistered: each editor's register*
 * calls, by method; DOM event listeners, by where they are; and observers
 * that observe something.
 * @param {any} window
 * @param {any} lexical
 */
function instrument(window, lexical) {
  /** @type {WeakMap<object, Map<string, number>>} */
  const editors = new WeakMap();
  const proto = Object.getPrototypeOf(lexical.createEditor());
  for (const name of Object.getOwnPropertyNames(proto)) {
    const original = proto[name];
    if (!name.startsWith('register') || typeof original !== 'function') {
      continue;
    }
    proto[name] = function (/** @type {unknown[]} */ ...args) {
      const dispose = original.apply(this, args);
      if (typeof dispose !== 'function') {
        return dispose;
      }
      let counts = editors.get(this);
      if (counts === undefined) {
        counts = new Map();
        editors.set(this, counts);
      }
      const own = counts;
      own.set(name, (own.get(name) ?? 0) + 1);
      let done = false;
      /** @this {unknown} */
      return function (/** @type {unknown[]} */ ...rest) {
        if (!done) {
          done = true;
          own.set(name, (own.get(name) ?? 0) - 1);
        }
        return dispose.apply(this, rest);
      };
    };
  }

  /** @type {Map<object, Set<string>>} */
  const listeners = new Map();
  /** @type {WeakMap<object, number>} */
  const ids = new WeakMap();
  let nextId = 0;
  /** @param {unknown} listener */
  const idOf = listener => {
    if (typeof listener !== 'object' && typeof listener !== 'function') {
      return -1;
    }
    const key = /** @type {object} */ (listener);
    if (!ids.has(key)) {
      ids.set(key, nextId++);
    }
    return /** @type {number} */ (ids.get(key));
  };
  /** @param {unknown} options */
  const captureOf = options =>
    typeof options === 'boolean'
      ? options
      : typeof options === 'object' && options !== null
        ? Boolean(/** @type {{capture?: boolean}} */ (options).capture)
        : false;
  const target = window.EventTarget.prototype;
  const add = target.addEventListener;
  const remove = target.removeEventListener;
  target.addEventListener = function (
    /** @type {string} */ type,
    /** @type {unknown} */ listener,
    /** @type {unknown} */ options,
  ) {
    add.call(this, type, listener, options);
    const once =
      typeof options === 'object' &&
      options !== null &&
      /** @type {{once?: boolean}} */ (options).once;
    if (listener === null || listener === undefined || once) {
      return;
    }
    const key = `${type}|${idOf(listener)}|${captureOf(options)}`;
    let set = listeners.get(this);
    if (set === undefined) {
      set = new Set();
      listeners.set(this, set);
    }
    set.add(key);
    const signal =
      typeof options === 'object' && options !== null
        ? /** @type {{signal?: any}} */ (options).signal
        : undefined;
    if (signal) {
      const own = set;
      add.call(signal, 'abort', () => own.delete(key), {once: true});
    }
  };
  target.removeEventListener = function (
    /** @type {string} */ type,
    /** @type {unknown} */ listener,
    /** @type {unknown} */ options,
  ) {
    remove.call(this, type, listener, options);
    const set = listeners.get(this);
    if (set !== undefined) {
      set.delete(`${type}|${idOf(listener)}|${captureOf(options)}`);
    }
  };

  /** What each observer observes. */
  /** @type {Map<object, Set<unknown>>} */
  const observing = new Map();
  for (const name of [
    'MutationObserver',
    'ResizeObserver',
    'IntersectionObserver',
  ]) {
    if (typeof window[name] !== 'function') {
      // jsdom has no ResizeObserver or IntersectionObserver.
      window[name] = class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      };
    }
    /** @type {Record<string, unknown>} */ (globalThis)[name] = window[name];
    const observer = window[name].prototype;
    const observe = observer.observe;
    const unobserve = observer.unobserve;
    const disconnect = observer.disconnect;
    observer.observe = function (/** @type {unknown[]} */ ...args) {
      const targets = observing.get(this) ?? new Set();
      targets.add(args[0]);
      observing.set(this, targets);
      return observe.apply(this, args);
    };
    if (typeof unobserve === 'function') {
      observer.unobserve = function (/** @type {unknown[]} */ ...args) {
        const targets = observing.get(this);
        if (targets !== undefined) {
          targets.delete(args[0]);
        }
        return unobserve.apply(this, args);
      };
    }
    observer.disconnect = function (/** @type {unknown[]} */ ...args) {
      observing.delete(this);
      return disconnect.apply(this, args);
    };
  }

  return {
    /** @param {any} editor */
    editor(editor) {
      return Object.fromEntries(editors.get(editor) ?? new Map());
    },
    /** @returns {Page} */
    page() {
      const counts = {
        document: 0,
        elsewhere: 0,
        observers: [...observing.values()].filter(targets => targets.size > 0)
          .length,
        root: 0,
        /** The listeners on the window and the document, as `type|id|capture`. */
        types: {
          document: [...(listeners.get(window.document) ?? [])],
          window: [...(listeners.get(window) ?? [])],
        },
        window: 0,
      };
      for (const [on, set] of listeners) {
        // A node no longer in the document is gone with its listeners.
        if (
          on !== window &&
          on !== window.document &&
          /** @type {any} */ (on).isConnected === false
        ) {
          continue;
        }
        if (on === window) {
          counts.window += set.size;
        } else if (on === window.document) {
          counts.document += set.size;
        } else if (
          /** @type {any} */ (on).__lexicalEditor !== undefined &&
          /** @type {any} */ (on).__lexicalEditor !== null
        ) {
          counts.root += set.size;
        } else {
          counts.elsewhere += set.size;
        }
      }
      return counts;
    },
  };
}
