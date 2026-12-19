/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Runs a task's node check in a process of its own: the app's code, bundled
// with the Lexical packages it installed, under jsdom. Started by grade-app.mjs
// as `node check-runner.mjs <bundle> <check.mjs>` with an IPC channel, over
// which it sends its one result; what the app's code prints is not read.

import {JSDOM} from 'jsdom';
import {pathToFileURL} from 'node:url';

const [bundle, checkFile] = process.argv.slice(2);

// The result goes over IPC. The channel is taken before the app's code loads,
// so that code can neither send a result nor rewrite this one.
const send =
  process.send === undefined ? undefined : process.send.bind(process);
process.send = undefined;

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  pretendToBeVisual: true,
  url: 'http://localhost/',
});
const {window} = dom;
const globals = /** @type {Record<string, unknown>} */ (
  /** @type {unknown} */ (globalThis)
);
for (const name of [
  'window',
  'document',
  'navigator',
  'Node',
  'Text',
  'Element',
  'HTMLElement',
  'DocumentFragment',
  'MutationObserver',
  'DOMParser',
  'getSelection',
  'Range',
  'Selection',
  'KeyboardEvent',
  'InputEvent',
  'ClipboardEvent',
  'Event',
  'CustomEvent',
]) {
  if (name === 'navigator') {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: window.navigator,
    });
  } else if (name === 'getSelection') {
    globals.getSelection = window.getSelection.bind(window);
  } else {
    globals[name] = /** @type {Record<string, unknown>} */ (
      /** @type {unknown} */ (window)
    )[name];
  }
}

/** @type {{name: string, pass: boolean, note?: string}[]} */
let checks = [];
let error = null;
try {
  const modules = await import(pathToFileURL(bundle).href);
  const {default: check} = await import(pathToFileURL(checkFile).href);
  checks = await check(modules, {window});
} catch (thrown) {
  error =
    thrown instanceof Error
      ? `${thrown.name}: ${thrown.message}`.slice(0, 1500)
      : String(thrown).slice(0, 1500);
}
if (send === undefined) {
  process.stdout.write(`${JSON.stringify({checks, error})}\n`);
  process.exit(0);
} else {
  send({checks, error}, () => process.exit(0));
}
