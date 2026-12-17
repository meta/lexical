/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// For a node check that renders the app under jsdom (tasks/app/*/check.mjs):
// the browser globals the app's code reads at run time that check-runner.mjs
// does not set, and what jsdom lacks that Lexical calls.

/** The window's globals an app reads, beyond those check-runner.mjs sets. */
const WANTED =
  /^(?:HTML\w*|SVG\w*|\w*Event|getComputedStyle|requestAnimationFrame|cancelAnimationFrame|matchMedia|DOMRect|ShadowRoot|DataTransfer)$/;

/**
 * Node's own globals that must be jsdom's instead: jsdom's addEventListener
 * rejects the signal of Node's AbortController.
 */
const REPLACED = ['AbortController', 'AbortSignal'];

/**
 * Sets the globals, from jsdom's window: its classes and functions an app
 * reads (`getComputedStyle`, element classes, events, `AbortController`),
 * `DragEvent` and `ClipboardEvent`, which jsdom lacks and Lexical's paste
 * and drop handling tests for, an empty geometry for ranges and elements,
 * which Lexical reads to scroll the selection into view, and
 * `IS_REACT_ACT_ENVIRONMENT` for React's `act`.
 * @param {any} window jsdom's window
 * @returns {() => void} puts the globals back as they were
 */
export function installBrowserGlobals(window) {
  const globals = /** @type {Record<string, unknown>} */ (globalThis);
  /** @type {Map<string, PropertyDescriptor | undefined>} */
  const before = new Map();
  /**
   * @param {string} name
   * @param {unknown} value
   */
  const set = (name, value) => {
    if (!before.has(name)) {
      before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    }
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value,
      writable: true,
    });
  };
  if (typeof window.DragEvent !== 'function') {
    window.DragEvent = class DragEvent extends window.MouseEvent {};
  }
  if (typeof window.ClipboardEvent !== 'function') {
    window.ClipboardEvent = class ClipboardEvent extends window.Event {
      /**
       * @param {string} type
       * @param {any} [init]
       */
      constructor(type, init) {
        super(type, init);
        this.clipboardData =
          init !== undefined && init.clipboardData !== undefined
            ? init.clipboardData
            : null;
      }
    };
  }
  const empty = () => new window.DOMRect(0, 0, 0, 0);
  for (const proto of [window.Range.prototype, window.Element.prototype]) {
    if (typeof proto.getBoundingClientRect !== 'function') {
      proto.getBoundingClientRect = empty;
    }
    if (typeof proto.getClientRects !== 'function') {
      proto.getClientRects = () => [];
    }
  }
  for (const name of Object.getOwnPropertyNames(window)) {
    if (WANTED.test(name) && globals[name] === undefined) {
      const value = window[name];
      set(
        name,
        typeof value === 'function' && !/^[A-Z]/.test(name)
          ? value.bind(window)
          : value,
      );
    }
  }
  for (const name of REPLACED) {
    set(name, window[name]);
  }
  set('IS_REACT_ACT_ENVIRONMENT', true);
  return () => {
    for (const [name, descriptor] of before) {
      if (descriptor === undefined) {
        delete globals[name];
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
  };
}
