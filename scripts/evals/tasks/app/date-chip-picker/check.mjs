/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Renders the app under jsdom, clicks the post's chip to open its date picker
// and picks new dates. After each, the chip's element in the editor must be
// what the node's own createDOM makes for the date it now has, the chip must
// read the new date, and it must be grey (the class date-chip-past, on its
// element or inside it) exactly while the date is past. The chip is past when
// the post opens; the first date picked is in the future, the second in the
// past again, then an undo goes back.

import {installBrowserGlobals} from '../../../lib/jsdom-globals.mjs';

const FUTURE = '2999-06-01';
const PAST = '2002-01-02';

/** Today, as `YYYY-MM-DD` in local time, as the app has it. */
function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * The usual ways to write a `YYYY-MM-DD` date: "Jun 1, 2999", "June 1st,
 * 2999", "1 June 2999", "2999-06-01", "6/1/2999", "01.06.2999".
 * @param {string} date
 * @returns {RegExp[]}
 */
function readsAs(date) {
  const [year, month, day] = date.split('-');
  const name = MONTHS[Number(month) - 1];
  const months = `(?:${name}|${name.slice(0, 3)})\\.?`;
  const d = `0?${Number(day)}(?:st|nd|rd|th)?`;
  const m = `0?${Number(month)}`;
  return [
    `${months}\\s+${d},?\\s+${year}`,
    `${d}\\s+(?:of\\s+)?${months},?\\s+${year}`,
    `${year}-${month}-${day}`,
    `${m}/${d}/${year}`,
    `${d}[./-]${m}[./-]${year}`,
  ].map(form => new RegExp(`(?<![\\w])${form}(?![\\w])`, 'i'));
}

/**
 * @param {Record<string, any>} modules what task.json exposes
 * @param {{window: any}} context
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(
  {app, chip, lexical, react, reactDom},
  {window},
) {
  const {document} = window;
  installBrowserGlobals(window);
  // A time zone west of UTC, where a date read as UTC midnight shows as the
  // day before: on every machine the same.
  process.env.TZ = 'America/New_York';
  /** @param {() => void | Promise<void>} fn */
  const act = async fn => {
    await react.act(async () => {
      await fn();
    });
  };
  // Lets updates, their reconciliation and React's renders finish.
  const settle = () =>
    act(() => new Promise(resolve => setTimeout(resolve, 20)));

  const container = document.createElement('div');
  document.body.append(container);
  const root = reactDom.createRoot(container);
  await act(() => {
    root.render(
      react.createElement(
        react.StrictMode,
        null,
        react.createElement(app.default),
      ),
    );
  });
  await settle();

  /** @type {any} */
  const editable = container.querySelector('[data-lexical-editor]');
  const editor = editable === null ? null : editable.__lexicalEditor;
  if (editor === null || editor === undefined) {
    throw new Error('the app rendered no Lexical editor');
  }
  /**
   * The chip's key, looked up on every read: an answer may replace the chip
   * with a new node when its date changes.
   */
  const chipKey = () =>
    editor.read(() => {
      /** @type {any[]} */
      const stack = [lexical.$getRoot()];
      while (stack.length > 0) {
        const node = stack.pop();
        if (chip.$isDateChipNode(node)) {
          return node.getKey();
        }
        if (lexical.$isElementNode(node)) {
          stack.push(...node.getChildren());
        }
      }
      return null;
    });
  if (chipKey() === null) {
    throw new Error('the post has no date chip');
  }
  /** The chip's element in the editor. */
  const chipElement = () => {
    const key = chipKey();
    return key === null ? null : editor.getElementByKey(key);
  };

  /** The chip's date, as the node has it. */
  const date = () =>
    editor.read(() => {
      const key = chipKey();
      const node = key === null ? null : lexical.$getNodeByKey(key);
      return chip.$isDateChipNode(node) ? node.getDate() : null;
    });
  /** What createDOM makes of the chip as it is now. */
  const fresh = () =>
    editor.read(() =>
      lexical.$getNodeByKey(chipKey()).createDOM(editor._config, editor),
    );
  /** Every element createDOM has made so far, for each date the chip had. */
  const made = [fresh()];
  /**
   * The attributes and classes an element has of those createDOM wrote for
   * any date the chip has had: other code may add its own (a selected state,
   * say), which do not count.
   * @param {Element} element
   */
  const look = element => {
    /** @type {Set<string>} */
    const names = new Set();
    /** @type {Set<string>} */
    const classes = new Set();
    for (const one of made) {
      for (const {name} of one.attributes) {
        if (name !== 'class') {
          names.add(name);
        }
      }
      one.classList.forEach((/** @type {string} */ name) => classes.add(name));
    }
    /** @type {string[]} */
    const parts = [];
    for (const name of [...names].sort()) {
      parts.push(`${name}=${JSON.stringify(element.getAttribute(name))}`);
    }
    const own = [...classes].filter(name => element.classList.contains(name));
    parts.push(`class="${own.sort().join(' ')}"`);
    return parts.join(' ');
  };
  /** Why the chip's element is not what createDOM makes now, or null. */
  const stale = () => {
    const element = chipElement();
    if (element === null) {
      return 'the chip has no element in the editor';
    }
    const now = fresh();
    made.push(now);
    const want = look(now);
    const got = look(element);
    return got === want
      ? null
      : `the chip's date is ${date()}, and createDOM makes ${want}, but the chip in the editor has ${got}`;
  };

  /**
   * Why the chip does not show its date, or null. Its element must be what
   * createDOM makes now, its text must show the date (in any usual form),
   * and something
   * in it must carry the class the app's stylesheet greys out
   * (`date-chip-past`) exactly while the date is past: on the element, as
   * createDOM writes it, or inside, for an answer that renders the grey in
   * the chip's React component.
   */
  const shows = () => {
    const why = stale();
    if (why !== null) {
      return why;
    }
    const element = chipElement();
    const now = date();
    if (element === null || now === null) {
      return 'the post has no date chip';
    }
    // Each text node apart: a label after the date ("Jun 1, 2999" then
    // "Date") must not run into it.
    /** @type {string[]} */
    const texts = [];
    const walker = document.createTreeWalker(
      element,
      window.NodeFilter.SHOW_TEXT,
    );
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      texts.push(node.textContent ?? '');
    }
    const text = texts.join(' ').replace(/\s+/g, ' ').trim();
    if (!readsAs(now).some(form => form.test(text))) {
      return `the chip's date is ${now}, but it reads ${JSON.stringify(text.slice(0, 80))}`;
    }
    const grey =
      element.classList.contains('date-chip-past') ||
      element.querySelector('.date-chip-past') !== null;
    const past = now < today();
    return grey === past
      ? null
      : `the chip's date is ${now}, ${past ? 'in the past' : 'in the future'}, but ${grey ? 'it' : 'nothing in it'} has the class date-chip-past`;
  };

  /** The inputs labelled "Date", showing or not. */
  const dateInputs = () =>
    [...document.querySelectorAll('input')].filter(
      (/** @type {any} */ input) => labelOf(input) === 'date',
    );
  /** The date input labelled "Date", if one is showing. */
  const dateInput = () => dateInputs().find(visible) ?? null;
  /**
   * Whether nothing hides the element: no `hidden` or `aria-hidden` on it or
   * an ancestor, no inline `display: none` or `visibility: hidden`, no
   * `<dialog>` without `open` and no popover that is not open. (A stylesheet
   * jsdom does not apply can hide it too: see `around`.)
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
  /** @param {Element} node */
  const popoverOpen = node => {
    try {
      return node.matches(':popover-open');
    } catch {
      return false;
    }
  };
  /**
   * What can show or hide an element, on it and its ancestors: `open`,
   * `class`, `hidden`, `aria-hidden`, `style` and a popover's state. An input that is in the
   * page before the chip is clicked (in a popover a stylesheet hides, say)
   * must change some of it when the chip is clicked.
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
  /** @param {any} input */
  const labelOf = input => {
    const aria = input.getAttribute('aria-label');
    if (aria !== null) {
      return aria.trim().toLowerCase();
    }
    const by = input.getAttribute('aria-labelledby');
    if (by !== null) {
      return by
        .split(/\s+/)
        .map((/** @type {string} */ id) => {
          const label = document.getElementById(id);
          return label === null ? '' : (label.textContent ?? '').trim();
        })
        .join(' ')
        .toLowerCase();
    }
    return [...(input.labels ?? [])]
      .map(label => (label.textContent ?? '').trim())
      .join(' ')
      .toLowerCase();
  };
  /** Clicks the chip the way a pointer does. */
  const clickChip = async () => {
    const element = chipElement();
    if (element === null) {
      return;
    }
    // The innermost element with text, so that a handler anywhere from there
    // up to the root sees the click.
    let target = element;
    for (const inner of element.querySelectorAll('*')) {
      if (inner.children.length === 0 && (inner.textContent ?? '').trim()) {
        target = inner;
        break;
      }
    }
    await act(() => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
        target.dispatchEvent(
          new window.MouseEvent(type, {
            bubbles: true,
            button: 0,
            cancelable: true,
          }),
        );
      }
      target.dispatchEvent(
        new window.MouseEvent('click', {
          bubbles: true,
          button: 0,
          cancelable: true,
        }),
      );
    });
    await settle();
  };
  /** Opens the picker if it is not open, and picks a date. */
  const pick = async (/** @type {string} */ value) => {
    if (dateInput() === null) {
      await clickChip();
    }
    const input = dateInput();
    if (input === null) {
      return 'clicking the chip shows no input labelled "Date"';
    }
    // React tracks an input's value through the setter on its prototype.
    const descriptor = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    );
    await act(() => {
      if (descriptor !== undefined && descriptor.set !== undefined) {
        descriptor.set.call(input, value);
      }
      input.dispatchEvent(new window.Event('input', {bubbles: true}));
      input.dispatchEvent(new window.Event('change', {bubbles: true}));
    });
    await settle();
    return null;
  };

  /** @type {[string, () => Promise<string | null>][]} */
  const steps = [
    [
      'clicking the chip opens a date picker',
      async () => {
        const before = new Map(
          dateInputs().map(input => [input, around(input)]),
        );
        await clickChip();
        // A new input, or one whose showing the click changed.
        const input =
          dateInputs().find(
            one =>
              visible(one) &&
              (!before.has(one) || before.get(one) !== around(one)),
          ) ?? null;
        if (input === null) {
          return [...before.keys()].some(visible)
            ? 'an input labelled "Date" shows before the chip is clicked, and clicking the chip changes nothing that shows or hides it'
            : 'clicking the chip shows no input labelled "Date"';
        }
        return input.type === 'date'
          ? null
          : `the input labelled "Date" is type="${input.type}", not a date input`;
      },
    ],
    [
      'picking a date changes the chip',
      async () => {
        const why = await pick(FUTURE);
        if (why !== null) {
          return why;
        }
        const now = date();
        return now === FUTURE
          ? null
          : `after picking ${FUTURE}, the chip's date is ${now}`;
      },
    ],
    [
      'the chip shows the date it has',
      async () => {
        let why = shows();
        if (why !== null) {
          return `after picking a future date: ${why}`;
        }
        why = await pick(PAST);
        if (why !== null) {
          return why;
        }
        if (date() !== PAST) {
          return `after picking ${PAST}, the chip's date is ${date()}`;
        }
        why = shows();
        return why === null ? null : `after picking a past date again: ${why}`;
      },
    ],
    [
      'undo brings the chip back',
      async () => {
        await act(() => {
          editor.dispatchCommand(lexical.UNDO_COMMAND, undefined);
        });
        await settle();
        const now = date();
        if (now === PAST) {
          return `after an undo, the chip's date is still ${PAST}`;
        }
        const why = shows();
        return why === null ? null : `after an undo: ${why}`;
      },
    ],
  ];

  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  for (const [name, step] of steps) {
    if (results.some(result => !result.pass)) {
      results.push({
        name,
        note: 'not run: an earlier check failed',
        pass: false,
      });
      continue;
    }
    try {
      const why = await step();
      results.push({
        name,
        pass: why === null,
        ...(why === null ? {} : {note: why}),
      });
    } catch (error) {
      results.push({name, note: String(error).slice(0, 300), pass: false});
    }
  }
  await act(() => root.unmount());
  return results;
}
