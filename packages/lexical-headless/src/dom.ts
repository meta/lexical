/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  BrowserWindow,
  DetachedBrowser,
  DetachedWindowAPI,
  PropertySymbol,
} from 'happy-dom';

// The globals that happy-dom's BrowserWindow copies from its node:vm context
// (VMGlobalPropertyScript), except GLOBAL, global, root, AbortController and
// AbortSignal: in a context those are the window's own (undefined, or the
// classes happy-dom installs right afterwards), so they are left alone here.
const INTRINSICS = [
  'Array',
  'ArrayBuffer',
  'Boolean',
  'DataView',
  'Date',
  'Error',
  'EvalError',
  'Float32Array',
  'Float64Array',
  'Function',
  'Infinity',
  'Int16Array',
  'Int32Array',
  'Int8Array',
  'Intl',
  'JSON',
  'Map',
  'Math',
  'NaN',
  'Number',
  'Object',
  'Promise',
  'RangeError',
  'ReferenceError',
  'RegExp',
  'Reflect',
  'Set',
  'String',
  'Symbol',
  'SyntaxError',
  'TypeError',
  'URIError',
  'Uint16Array',
  'Uint32Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'WeakMap',
  'WeakSet',
  'decodeURI',
  'decodeURIComponent',
  'encodeURI',
  'encodeURIComponent',
  'escape',
  'eval',
  'isFinite',
  'isNaN',
  'parseFloat',
  'parseInt',
  'undefined',
  'unescape',
] as const;

let VMFreeWindow: undefined | typeof BrowserWindow;

/**
 * A happy-dom window that shares the host's built-ins instead of creating a
 * node:vm context, which Cloudflare Workers (workerd) does not implement.
 * happy-dom's own GlobalWindow does the same, but builds the windows of child
 * frames (such as an iframe with srcdoc) with a vm context. Defined lazily so
 * that importing this module has no side effects.
 */
function getVMFreeWindow(): typeof BrowserWindow {
  if (!VMFreeWindow) {
    VMFreeWindow = class extends BrowserWindow {
      protected override [PropertySymbol.setupVMContext](): void {
        const self = this as unknown as Record<string, unknown>;
        for (const name of INTRINSICS) {
          self[name] = globalThis[name];
        }
      }
    };
  }
  return VMFreeWindow;
}

interface HappyDOMWindow {
  window: typeof globalThis.window;
  browser: DetachedBrowser;
}

function createWindow(): HappyDOMWindow {
  const WindowClass = getVMFreeWindow();
  const browser = new DetachedBrowser(WindowClass, {
    settings: {enableJavaScriptEvaluation: false},
  });
  const frame = browser.defaultContext.pages[0].mainFrame;
  const window = new WindowClass(frame);
  frame.window = window;
  Object.assign(window, {happyDOM: new DetachedWindowAPI(frame)});
  // @ts-expect-error -- DOMWindow is not exactly Window
  return {browser, window};
}

const GLOBALS = [
  'window',
  'document',
  'MutationObserver',
  'DOMParser',
  'getComputedStyle',
] as const;

/**
 * Call the given synchronous function with a window object,
 * either from the browser or happy-dom in a non-browser
 * environment. It will also set window, document, MutationObserver,
 * DOMParser and getComputedStyle on globalThis while the callback is
 * running. This is useful primarily to parse and render HTML server-side.
 *
 * It is not safe to do anything asynchronous during this callback.
 *
 * @param f - A function that uses the window object
 * @returns The result of that function.
 */
export function withDOM<T>(f: (window: typeof globalThis.window) => T): T {
  if (globalThis.window) {
    return f(globalThis.window);
  }
  // A global that did not exist (as in Node.js or workerd) is deleted
  // afterwards instead of left behind as an own property set to undefined.
  const globals = globalThis as Record<string, unknown>;
  const prev = GLOBALS.map(
    name =>
      [
        Object.prototype.hasOwnProperty.call(globals, name),
        globals[name],
      ] as const,
  );
  const {browser, window: newWindow} = createWindow();
  globalThis.window = newWindow;
  globalThis.document = newWindow.document;
  globalThis.MutationObserver = newWindow.MutationObserver;
  globalThis.DOMParser = newWindow.DOMParser;
  globalThis.getComputedStyle = newWindow.getComputedStyle;
  try {
    return f(newWindow);
  } finally {
    GLOBALS.forEach((name, i) => {
      const [existed, value] = prev[i];
      if (existed) {
        globals[name] = value;
      } else {
        delete globals[name];
      }
    });
    void browser.close();
  }
}
